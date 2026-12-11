"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { consumeStudioSseStream } from "@/lib/ai/sse-client";
import type {
  SynthesizeMode,
  SynthesizeProgressSummary,
  SynthesizeStage,
} from "@/lib/ai/synthesizer";
import { isReservedDomain, toAsciiKebabSlug } from "@/lib/content/tree-utils";

interface GenerateAtlasModalProps {
  open: boolean;
  existingDomains: string[];
  onClose: () => void;
  onGenerated: (domain: string) => Promise<void> | void;
}

type ModalPhase = "form" | "streaming" | "done" | "error";
type ScalePreset = "adaptive" | "quick" | "standard" | "custom";

const STAGE_LABELS: Record<SynthesizeStage, string> = {
  outline: "Bước 1/3 · Phân kỳ & Sinh khung",
  artifacts: "Bước 2/3 · Biên soạn tư liệu chi tiết",
  media: "Bước 3/3 · Tìm ảnh Wikipedia & Wikimedia",
  validate: "Kiểm định Zod & Lưu tệp JSON",
  done: "Hoàn tất",
  error: "Đã dừng",
};

interface LogEntry {
  id: number;
  stage: SynthesizeStage;
  text: string;
}

/**
 * Hộp thoại tạo lĩnh vực mới bằng AI qua SSE Streaming ngay trong Local Studio.
 */
export function GenerateAtlasModal({
  open,
  existingDomains,
  onClose,
  onGenerated,
}: GenerateAtlasModalProps) {
  const [phase, setPhase] = useState<ModalPhase>("form");
  const [topic, setTopic] = useState("");
  const [domain, setDomain] = useState("");
  const [isSlugManual, setIsSlugManual] = useState(false);
  const [lang, setLang] = useState<"vi" | "en">("vi");
  const [preset, setPreset] = useState<ScalePreset>("adaptive");
  const [mode, setMode] = useState<SynthesizeMode>("adaptive");
  const [maxTotalMilestones, setMaxTotalMilestones] = useState(22);
  const [eras, setEras] = useState(4);
  const [milestones, setMilestones] = useState(3);
  const [artifacts, setArtifacts] = useState(6);
  const [overwrite, setOverwrite] = useState(false);

  const [percent, setPercent] = useState(0);
  const [currentStage, setCurrentStage] = useState<SynthesizeStage>("outline");
  const [stepProgress, setStepProgress] = useState<{
    current?: number;
    total?: number;
  }>({});
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [summary, setSummary] = useState<SynthesizeProgressSummary | null>(
    null,
  );

  const abortRef = useRef<AbortController | null>(null);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const logCounterRef = useRef(0);

  const isStreaming = phase === "streaming";
  const domainExists = domain.length > 0 && existingDomains.includes(domain);
  const reservedDomain = isReservedDomain(domain);
  const isDomainValid = /^[a-z0-9-]+$/.test(domain) && !reservedDomain;

  useEffect(() => {
    if (!logContainerRef.current) return;
    logContainerRef.current.scrollTop = logContainerRef.current.scrollHeight;
  }, [logs]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isStreaming) {
          e.preventDefault();
          return;
        }
        onClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, isStreaming, onClose]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const appendLog = (stage: SynthesizeStage, text: string) => {
    logCounterRef.current += 1;
    const id = logCounterRef.current;
    setLogs((prev) => [...prev, { id, stage, text }]);
  };

  const handleTopicChange = (nextTopic: string) => {
    setTopic(nextTopic);
    if (!isSlugManual) {
      setDomain(nextTopic.trim() ? toAsciiKebabSlug(nextTopic, "") : "");
    }
  };

  const handleDomainChange = (raw: string) => {
    setIsSlugManual(true);
    const cleaned = raw
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .replace(/-{2,}/g, "-");
    setDomain(cleaned);
  };

  const applyPreset = (nextPreset: ScalePreset) => {
    setPreset(nextPreset);
    if (nextPreset === "adaptive") {
      setMode("adaptive");
    } else if (nextPreset === "quick") {
      setMode("fixed");
      setEras(2);
      setMilestones(2);
      setArtifacts(4);
    } else if (nextPreset === "standard") {
      setMode("fixed");
      setEras(4);
      setMilestones(3);
      setArtifacts(6);
    } else {
      setMode("fixed");
    }
  };

  const handleCancelStream = () => {
    abortRef.current?.abort();
  };

  const handleStartGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim() || !isDomainValid) return;
    if (domainExists && !overwrite) return;

    const controller = new AbortController();
    abortRef.current = controller;

    setPhase("streaming");
    setPercent(2);
    setCurrentStage("outline");
    setStepProgress({});
    setLogs([]);
    setErrorMessage(null);
    setSummary(null);

    appendLog(
      "outline",
      `Khởi tạo pipeline AI (${mode}) cho "${topic.trim()}" (${domain})...`,
    );

    let finishedWithDone = false;

    try {
      await consumeStudioSseStream({
        url: "/api/studio/generate",
        signal: controller.signal,
        body: {
          domain,
          topic: topic.trim(),
          mode,
          maxTotalMilestones,
          lang,
          eras,
          milestones,
          artifacts,
          overwrite,
        },
        onEvent: async (event) => {
          setCurrentStage(event.stage);
          if (typeof event.percent === "number") {
            setPercent(event.percent);
          }
          setStepProgress({
            current: event.current,
            total: event.total,
          });
          appendLog(event.stage, event.message);

          if (event.stage === "error") {
            setErrorMessage(event.message);
            setPhase("error");
          } else if (event.stage === "done" && event.summary) {
            finishedWithDone = true;
            setSummary(event.summary);
            setPhase("done");
            await onGenerated(event.summary.domain);
          }
        },
      });

      if (!finishedWithDone) {
        setPhase((prev) => (prev === "streaming" ? "error" : prev));
      }
    } catch (err) {
      const isAbort =
        controller.signal.aborted ||
        (err instanceof Error && err.name === "AbortError");

      if (isAbort) {
        appendLog("error", "Đã hủy tiến trình theo yêu cầu người dùng.");
        setErrorMessage(
          "Tiến trình đã được hủy sạch sẽ. Không có tệp nào bị ghi đè.",
        );
        setPhase("error");
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : "Không thể hoàn tất quá trình sinh dữ liệu.";
        appendLog("error", msg);
        setErrorMessage(msg);
        setPhase("error");
      }
    } finally {
      abortRef.current = null;
    }
  };

  return (
    <div
      onClick={() => {
        if (!isStreaming) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/80 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-paper border border-hairline shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Header Modal */}
        <div className="px-6 py-4 border-b border-hairline flex items-center justify-between gap-3">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-bronze flex items-center gap-1.5">
              <Sparkles className="w-3 h-3" />
              <span>AI Atlas Synthesizer · SSE Streaming</span>
            </div>
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-ink mt-0.5">
              Tạo lĩnh vực mới bằng AI
            </h2>
          </div>

          <button
            type="button"
            disabled={isStreaming}
            onClick={onClose}
            aria-label="Đóng"
            title={
              isStreaming
                ? 'Hãy bấm "Hủy tiến trình" để dừng'
                : "Đóng hộp thoại"
            }
            className="w-8 h-8 rounded-full border border-hairline flex items-center justify-center hover:bg-bronze hover:text-paper transition-colors disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Nội dung theo từng trạng thái */}
        <div className="p-6 overflow-y-auto custom-scroll space-y-5">
          {phase === "form" ? (
            <form onSubmit={handleStartGenerate} className="space-y-5">
              <label className="block space-y-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-ink-light">
                  Chủ đề lĩnh vực *
                </span>
                <input
                  type="text"
                  required
                  value={topic}
                  onChange={(e) => handleTopicChange(e.target.value)}
                  placeholder="VD: Lịch sử Điện ảnh Nhật Bản, Lịch sử Vật lý Lượng tử..."
                  className="w-full bg-paper border border-hairline px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:border-bronze"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <label className="sm:col-span-2 block space-y-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-ink-light">
                    Mã đường dẫn (domain slug) *
                  </span>
                  <input
                    type="text"
                    required
                    value={domain}
                    onChange={(e) => handleDomainChange(e.target.value)}
                    placeholder="japanese-cinema"
                    className="w-full bg-paper border border-hairline px-3 py-2 text-sm font-mono text-ink focus:outline-none focus:border-bronze"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-ink-light">
                    Ngôn ngữ nội dung
                  </span>
                  <select
                    value={lang}
                    onChange={(e) => setLang(e.target.value as "vi" | "en")}
                    className="w-full bg-paper border border-hairline px-3 py-2 text-sm text-ink focus:outline-none focus:border-bronze"
                  >
                    <option value="vi">Tiếng Việt</option>
                    <option value="en">English</option>
                  </select>
                </label>
              </div>

              {reservedDomain ? (
                <div className="p-3 bg-red-50 border border-red-200 text-red-900 text-xs font-mono">
                  Mã đường dẫn &ldquo;{domain}&rdquo; trùng với route hệ thống.
                  Vui lòng đổi mã khác.
                </div>
              ) : domainExists ? (
                <div className="p-3.5 bg-amber-50 border border-amber-300 text-amber-950 text-xs space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <span>
                      Tệp{" "}
                      <code className="font-mono font-semibold">
                        src/content/{domain}.json
                      </code>{" "}
                      đã tồn tại. Để tránh ghi đè nhầm, hãy đổi mã đường dẫn hoặc
                      xác nhận bên dưới.
                    </span>
                  </div>
                  <label className="flex items-center gap-2 font-mono text-[11px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={overwrite}
                      onChange={(e) => setOverwrite(e.target.checked)}
                      className="accent-bronze"
                    />
                    <span>Cho phép ghi đè file cũ</span>
                  </label>
                </div>
              ) : null}

              {/* Preset phân kỳ / quy mô */}
              <div className="space-y-2.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-ink-light block">
                  Chế độ phân kỳ &amp; quy mô
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => applyPreset("adaptive")}
                    className={`p-3 border text-left transition-colors cursor-pointer sm:col-span-2 ${
                      preset === "adaptive"
                        ? "border-bronze bg-bronze/10"
                        : "border-hairline hover:border-ink/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-serif font-semibold text-sm text-ink">
                        Tự động phân kỳ (Khuyên dùng)
                      </span>
                      <span className="font-mono text-[9px] px-1.5 py-0.5 bg-bronze text-paper uppercase tracking-wider">
                        Adaptive
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-ink-light mt-1">
                      AI tự quyết định 3–8 thời kỳ, 2–6 cột mốc/kỳ (tùy độ dày
                      lịch sử) &amp; 4–7 tư liệu/mốc
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyPreset("quick")}
                    className={`p-3 border text-left transition-colors cursor-pointer ${
                      preset === "quick"
                        ? "border-bronze bg-bronze/10"
                        : "border-hairline hover:border-ink/40"
                    }`}
                  >
                    <div className="font-serif font-semibold text-sm text-ink">
                      Nháp nhanh
                    </div>
                    <div className="font-mono text-[10px] text-ink-light mt-0.5">
                      Cố định 2×2×4 (16 tư liệu)
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyPreset("standard")}
                    className={`p-3 border text-left transition-colors cursor-pointer ${
                      preset === "standard"
                        ? "border-bronze bg-bronze/10"
                        : "border-hairline hover:border-ink/40"
                    }`}
                  >
                    <div className="font-serif font-semibold text-sm text-ink">
                      Tiêu chuẩn cố định
                    </div>
                    <div className="font-mono text-[10px] text-ink-light mt-0.5">
                      Cố định 4×3×6 (72 tư liệu)
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => applyPreset("custom")}
                    className={`p-3 border text-left transition-colors cursor-pointer sm:col-span-2 ${
                      preset === "custom"
                        ? "border-bronze bg-bronze/10"
                        : "border-hairline hover:border-ink/40"
                    }`}
                  >
                    <div className="font-serif font-semibold text-sm text-ink">
                      Tùy chỉnh cố định (eras × milestones × artifacts)
                    </div>
                  </button>
                </div>

                {preset === "adaptive" ? (
                  <label className="flex items-center justify-between gap-4 pt-1 border-t border-hairline/70">
                    <span className="font-mono text-[11px] text-ink-light">
                      Trần tối đa tổng số cột mốc (maxTotalMilestones):
                    </span>
                    <input
                      type="number"
                      min={8}
                      max={36}
                      value={maxTotalMilestones}
                      onChange={(e) =>
                        setMaxTotalMilestones(
                          Math.min(36, Math.max(8, Number(e.target.value) || 22)),
                        )
                      }
                      className="w-20 bg-paper border border-hairline px-2.5 py-1 text-sm font-mono text-center focus:outline-none focus:border-bronze"
                    />
                  </label>
                ) : null}

                {preset === "custom" ? (
                  <div className="grid grid-cols-3 gap-3 pt-2">
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] text-ink-light">
                        Số thời kỳ (1-8)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={8}
                        value={eras}
                        onChange={(e) =>
                          setEras(
                            Math.min(8, Math.max(1, Number(e.target.value) || 1)),
                          )
                        }
                        className="w-full bg-paper border border-hairline px-2.5 py-1.5 text-sm font-mono focus:outline-none focus:border-bronze"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] text-ink-light">
                        Cột mốc/kỳ (1-6)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={6}
                        value={milestones}
                        onChange={(e) =>
                          setMilestones(
                            Math.min(6, Math.max(1, Number(e.target.value) || 1)),
                          )
                        }
                        className="w-full bg-paper border border-hairline px-2.5 py-1.5 text-sm font-mono focus:outline-none focus:border-bronze"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="font-mono text-[10px] text-ink-light">
                        Tư liệu/mốc (1-10)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={artifacts}
                        onChange={(e) =>
                          setArtifacts(
                            Math.min(
                              10,
                              Math.max(1, Number(e.target.value) || 1),
                            ),
                          )
                        }
                        className="w-full bg-paper border border-hairline px-2.5 py-1.5 text-sm font-mono focus:outline-none focus:border-bronze"
                      />
                    </label>
                  </div>
                ) : null}
              </div>

              <div className="pt-3 border-t border-hairline flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 border border-hairline hover:border-ink text-xs font-mono uppercase tracking-wider cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  disabled={
                    !topic.trim() ||
                    !isDomainValid ||
                    (domainExists && !overwrite)
                  }
                  className="px-5 py-2 bg-ink text-paper hover:bg-bronze text-xs font-mono uppercase tracking-wider flex items-center gap-2 transition-colors disabled:opacity-40 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Bắt đầu tổng hợp AI</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
              {/* Thanh tiến độ */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-mono">
                  <span className="text-ink font-semibold flex items-center gap-2">
                    {phase === "streaming" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-bronze" />
                    ) : phase === "done" ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-red-700" />
                    )}
                    <span>{STAGE_LABELS[currentStage]}</span>
                    {stepProgress.current !== undefined &&
                    stepProgress.total !== undefined ? (
                      <span className="text-ink-light">
                        ({stepProgress.current}/{stepProgress.total})
                      </span>
                    ) : null}
                  </span>
                  <span className="text-bronze font-semibold">{percent}%</span>
                </div>

                <div className="h-2 w-full bg-paper-dark border border-hairline overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      phase === "error" ? "bg-red-600" : "bg-bronze"
                    }`}
                    style={{ width: `${Math.max(2, Math.min(100, percent))}%` }}
                  />
                </div>
              </div>

              {/* Khung log cuộn tự động */}
              <div
                ref={logContainerRef}
                className="bg-ink text-paper/90 font-mono text-[11px] leading-relaxed p-4 h-56 overflow-y-auto custom-scroll border border-ink space-y-1"
              >
                {logs.map((entry) => (
                  <div key={entry.id} className="break-words">
                    <span className="text-bronze-light mr-2">
                      [{entry.stage}]
                    </span>
                    <span>{entry.text}</span>
                  </div>
                ))}
              </div>

              {phase === "error" && errorMessage ? (
                <div className="p-3 bg-red-50 border border-red-200 text-red-900 text-xs font-mono">
                  {errorMessage}
                </div>
              ) : null}

              {phase === "done" && summary ? (
                <div className="p-4 bg-emerald-50/80 border border-emerald-200 space-y-3">
                  <div className="font-serif text-lg font-bold text-ink">
                    {summary.title}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                    <div>
                      <div className="text-[10px] text-ink-light uppercase">
                        Thời kỳ
                      </div>
                      <div className="font-bold text-ink">
                        {summary.erasCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-ink-light uppercase">
                        Cột mốc
                      </div>
                      <div className="font-bold text-ink">
                        {summary.milestonesCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-ink-light uppercase">
                        Tư liệu
                      </div>
                      <div className="font-bold text-ink">
                        {summary.artifactsCount}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-ink-light uppercase">
                        Ảnh thật
                      </div>
                      <div className="font-bold text-bronze">
                        {summary.resolvedImages}/{summary.totalImages}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {/* Thanh nút hành động */}
              <div className="pt-3 border-t border-hairline flex flex-wrap items-center justify-end gap-3">
                {phase === "streaming" ? (
                  <button
                    type="button"
                    onClick={handleCancelStream}
                    className="px-4 py-2 border border-red-400 text-red-800 hover:bg-red-50 text-xs font-mono uppercase tracking-wider flex items-center gap-2 cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" />
                    <span>Hủy tiến trình</span>
                  </button>
                ) : phase === "error" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setPhase("form")}
                      className="px-4 py-2 border border-hairline hover:border-bronze text-xs font-mono uppercase tracking-wider cursor-pointer"
                    >
                      Chỉnh lại cấu hình
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 bg-ink text-paper hover:bg-bronze text-xs font-mono uppercase tracking-wider cursor-pointer"
                    >
                      Đóng
                    </button>
                  </>
                ) : phase === "done" && summary ? (
                  <>
                    <Link
                      href={`/${summary.domain}`}
                      target="_blank"
                      className="px-4 py-2 border border-bronze text-bronze hover:bg-bronze hover:text-paper text-xs font-mono uppercase tracking-wider flex items-center gap-1.5 transition-colors"
                    >
                      <span>Xem thử trên Timeline</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-5 py-2 bg-ink text-paper hover:bg-bronze text-xs font-mono uppercase tracking-wider cursor-pointer"
                    >
                      Biên tập ngay
                    </button>
                  </>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
