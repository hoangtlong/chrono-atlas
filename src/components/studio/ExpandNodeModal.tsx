"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Sparkles,
  Square,
  X,
} from "lucide-react";
import { consumeStudioSseStream } from "@/lib/ai/sse-client";
import type {
  ExpandDonePayload,
  ExpandTargetType,
  SynthesizeStage,
} from "@/lib/ai/synthesizer";
import type { DomainAtlas } from "@/lib/schemas/timeline.schema";

interface ExpandNodeModalProps {
  open: boolean;
  atlas: DomainAtlas;
  targetType: ExpandTargetType;
  targetNodeId?: string;
  targetTitle?: string;
  onClose: () => void;
  onExpanded: (payload: ExpandDonePayload) => void;
}

type ModalPhase = "form" | "streaming" | "done" | "error";

interface LogEntry {
  id: number;
  stage: SynthesizeStage;
  text: string;
}

const TARGET_CONFIG: Record<
  ExpandTargetType,
  {
    heading: string;
    noun: string;
    min: number;
    max: number;
    defaultCount: number;
    hintPlaceholder: string;
  }
> = {
  domain: {
    heading: "AI bổ sung Thời kỳ mới",
    noun: "thời kỳ",
    min: 1,
    max: 3,
    defaultCount: 1,
    hintPlaceholder:
      "VD: Bổ sung giai đoạn kiến trúc thời Edo hoặc Kiến trúc chuyển hóa luận...",
  },
  timeline: {
    heading: "AI bổ sung Cột mốc mới",
    noun: "cột mốc",
    min: 1,
    max: 3,
    defaultCount: 2,
    hintPlaceholder:
      "VD: Thêm các công trình tiêu biểu ở Kyoto hoặc tác phẩm bước ngoặt...",
  },
  moodboard: {
    heading: "AI bổ sung Hiện vật mới",
    noun: "hiện vật",
    min: 2,
    max: 4,
    defaultCount: 3,
    hintPlaceholder:
      "VD: Bổ sung góc nhìn nội thất, kết cấu gỗ hoặc chi tiết chạm khắc...",
  },
  article: {
    heading: "AI soạn bài khảo cứu (Tầng 3)",
    noun: "mục nội dung",
    min: 1,
    max: 1,
    defaultCount: 1,
    hintPlaceholder:
      "VD: Nhấn mạnh kỹ thuật ghép mộng gỗ, bối cảnh lịch sử hoặc phân tích sâu các tác phẩm trong Moodboard...",
  },
};

/**
 * Hộp thoại Mở rộng nhánh theo yêu cầu (Expand on Demand) qua SSE Streaming,
 * nối thẳng dữ liệu mới (ai-draft) vào state Studio để rà soát trước khi lưu.
 */
export function ExpandNodeModal({
  open,
  atlas,
  targetType,
  targetNodeId,
  targetTitle,
  onClose,
  onExpanded,
}: ExpandNodeModalProps) {
  const cfg = TARGET_CONFIG[targetType];

  const [phase, setPhase] = useState<ModalPhase>("form");
  const [count, setCount] = useState(cfg.defaultCount);
  const [hint, setHint] = useState("");
  const [lang, setLang] = useState<"vi" | "en">("vi");

  const [percent, setPercent] = useState(0);
  const [currentStage, setCurrentStage] = useState<SynthesizeStage>("outline");
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resultPayload, setResultPayload] = useState<ExpandDonePayload | null>(
    null,
  );

  const abortRef = useRef<AbortController | null>(null);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const logCounterRef = useRef(0);

  const isStreaming = phase === "streaming";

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

  const handleStartExpand = async (e: React.FormEvent) => {
    e.preventDefault();

    const controller = new AbortController();
    abortRef.current = controller;

    setPhase("streaming");
    setPercent(5);
    setCurrentStage(targetType === "moodboard" ? "artifacts" : "outline");
    setLogs([]);
    setErrorMessage(null);
    setResultPayload(null);

    appendLog(
      "outline",
      `Bắt đầu bổ sung ${count} ${cfg.noun} cho "${targetTitle ?? atlas.title}"...`,
    );

    let finishedWithDone = false;

    try {
      await consumeStudioSseStream({
        url: "/api/studio/expand",
        signal: controller.signal,
        body: {
          domain: atlas.domain,
          targetType,
          targetNodeId,
          count,
          hint: hint.trim() || undefined,
          lang,
          currentAtlas: atlas,
        },
        onEvent: (event) => {
          setCurrentStage(event.stage);
          if (typeof event.percent === "number") {
            setPercent(event.percent);
          }
          appendLog(event.stage, event.message);

          if (event.stage === "error") {
            setErrorMessage(event.message);
            setPhase("error");
          } else if (event.stage === "done" && event.expandResult) {
            finishedWithDone = true;
            setResultPayload(event.expandResult);
            setPhase("done");
            onExpanded(event.expandResult);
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
        appendLog("error", "Đã hủy tiến trình mở rộng.");
        setErrorMessage("Đã hủy sạch sẽ. Dữ liệu đang biên tập giữ nguyên.");
        setPhase("error");
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : "Không thể mở rộng nhánh dữ liệu.";
        appendLog("error", msg);
        setErrorMessage(msg);
        setPhase("error");
      }
    } finally {
      abortRef.current = null;
    }
  };

  const addedItemsCount =
    resultPayload?.targetType === "moodboard"
      ? (resultPayload.newArtifacts?.length ?? 0)
      : resultPayload?.targetType === "article"
        ? (resultPayload.newArticle?.sections.length ?? 0)
        : (resultPayload?.newNodes?.length ?? 0);

  return (
    <div
      onClick={() => {
        if (!isStreaming) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/80 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-paper border border-hairline shadow-2xl max-w-xl w-full max-h-[88vh] flex flex-col overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-hairline flex items-center justify-between gap-3">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-bronze flex items-center gap-1.5">
              <Sparkles className="w-3 h-3" />
              <span>Expand on Demand · Anti-Duplicate AI</span>
            </div>
            <h2 className="font-serif text-xl font-bold text-ink mt-0.5">
              {cfg.heading}
            </h2>
            {targetTitle ? (
              <div className="font-mono text-[11px] text-ink-light mt-0.5">
                Đích: {targetTitle}
              </div>
            ) : null}
          </div>

          <button
            type="button"
            disabled={isStreaming}
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full border border-hairline flex items-center justify-center hover:bg-bronze hover:text-paper transition-colors disabled:opacity-30 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto custom-scroll space-y-5">
          {phase === "form" ? (
            <form onSubmit={handleStartExpand} className="space-y-4">
              <div
                className={`grid grid-cols-1 gap-4 ${
                  targetType === "article" ? "" : "sm:grid-cols-2"
                }`}
              >
                {targetType !== "article" ? (
                  <label className="block space-y-1.5">
                    <span className="font-mono text-[10px] uppercase tracking-wider text-ink-light">
                      Số lượng {cfg.noun} thêm ({cfg.min}–{cfg.max})
                    </span>
                    <select
                      value={count}
                      onChange={(e) => setCount(Number(e.target.value))}
                      className="w-full bg-paper border border-hairline px-3 py-2 text-sm font-mono text-ink focus:outline-none focus:border-bronze"
                    >
                      {Array.from(
                        { length: cfg.max - cfg.min + 1 },
                        (_, i) => cfg.min + i,
                      ).map((val) => (
                        <option key={val} value={val}>
                          +{val} {cfg.noun}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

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

              <label className="block space-y-1.5">
                <span className="font-mono text-[10px] uppercase tracking-wider text-ink-light">
                  Gợi ý trọng tâm (tùy chọn)
                </span>
                <textarea
                  rows={3}
                  value={hint}
                  onChange={(e) => setHint(e.target.value)}
                  placeholder={cfg.hintPlaceholder}
                  className="w-full bg-paper border border-hairline px-3 py-2 text-sm leading-relaxed text-ink focus:outline-none focus:border-bronze"
                />
              </label>

              <p className="text-[11px] font-mono text-ink-light bg-paper-dark/60 border border-hairline p-3 leading-relaxed">
                Dữ liệu sinh thêm sẽ mang trạng thái{" "}
                <strong className="text-ink">ai-draft</strong>, tự động tránh
                trùng tên/niên đại/ảnh đã có và được đưa vào trình biên tập để
                bạn rà soát trước khi bấm Lưu JSON.
              </p>

              <div className="pt-3 border-t border-hairline flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 border border-hairline hover:border-ink text-xs font-mono uppercase tracking-wider cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-ink text-paper hover:bg-bronze text-xs font-mono uppercase tracking-wider flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Sinh bổ sung bằng AI</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-4">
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
                    <span>{currentStage.toUpperCase()}</span>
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

              <div
                ref={logContainerRef}
                className="bg-ink text-paper/90 font-mono text-[11px] leading-relaxed p-4 h-48 overflow-y-auto custom-scroll border border-ink space-y-1"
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

              {phase === "done" && resultPayload ? (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs font-mono">
                  {resultPayload.targetType === "article" ? (
                    <>
                      Đã soạn xong bài khảo cứu gồm{" "}
                      <strong>{addedItemsCount}</strong> mục nội dung. Hãy rà
                      soát và bấm <strong>Lưu thay đổi*</strong>!
                    </>
                  ) : (
                    <>
                      Đã nối thêm <strong>+{addedItemsCount}</strong> {cfg.noun}{" "}
                      vào trình biên tập (ảnh thật:{" "}
                      {resultPayload.resolvedImages}/
                      {resultPayload.totalImages}). Nhớ bấm{" "}
                      <strong>Lưu thay đổi*</strong> sau khi rà soát xong!
                    </>
                  )}
                </div>
              ) : null}

              <div className="pt-3 border-t border-hairline flex items-center justify-end gap-3">
                {phase === "streaming" ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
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
                      Thử lại
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="px-4 py-2 bg-ink text-paper hover:bg-bronze text-xs font-mono uppercase tracking-wider cursor-pointer"
                    >
                      Đóng
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-5 py-2 bg-ink text-paper hover:bg-bronze text-xs font-mono uppercase tracking-wider cursor-pointer"
                  >
                    Xem &amp; Sắp xếp ngay
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
