"use client";

import { useEffect, useRef, type TouchEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { Artifact } from "@/lib/schemas/timeline.schema";
import { ArchivalImage } from "@/components/shared/ArchivalImage";

interface ArtifactLightboxProps {
  artifacts: Artifact[];
  activeIndex: number | null;
  catalogCode?: string;
  onClose: () => void;
  onStep: (delta: number) => void;
}

/**
 * Hộp thoại Lightbox xem chi tiết tư liệu:
 * hiển thị ảnh cỡ lớn bên trái, toàn bộ mảng attributes động và câu chuyện kỹ thuật bên phải,
 * hỗ trợ phím tắt ← / → chuyển tác phẩm và ESC để đóng.
 */
export function ArtifactLightbox({
  artifacts,
  activeIndex,
  catalogCode,
  onClose,
  onStep,
}: ArtifactLightboxProps) {
  const isOpen = activeIndex !== null && Boolean(artifacts[activeIndex]);
  const artifact = activeIndex !== null ? artifacts[activeIndex] : null;
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (artifacts.length <= 1 || e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || artifacts.length <= 1 || e.changedTouches.length === 0) return;

    const touch = e.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;

    // Yêu cầu vuốt ngang rõ rệt để tránh xung đột khi người dùng cuộn dọc
    if (Math.abs(deltaX) >= 48 && Math.abs(deltaX) > Math.abs(deltaY) * 1.25) {
      onStep(deltaX < 0 ? 1 : -1);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowRight") {
        onStep(1);
      } else if (e.key === "ArrowLeft") {
        onStep(-1);
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [isOpen, onClose, onStep]);

  return (
    <AnimatePresence>
      {isOpen && artifact && activeIndex !== null ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={artifact.title}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8"
        >
          {/* Backdrop tối mờ */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
            className="absolute inset-0 bg-ink/85 backdrop-blur-sm"
          />

          {/* Nội dung hộp thoại */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
            className="relative bg-paper border border-hairline shadow-2xl max-w-5xl w-full max-h-[88vh] overflow-hidden flex flex-col md:flex-row"
          >
            {/* Nút đóng */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-paper/90 hover:bg-bronze hover:text-paper border border-hairline flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Cột trái: Ảnh cỡ lớn + Nút Prev/Next + Vuốt cảm ứng */}
            <div
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              className="w-full md:w-3/5 bg-paper-mat flex items-center justify-center p-5 sm:p-8 min-h-[260px] md:min-h-[500px] relative border-b md:border-b-0 md:border-r border-hairline touch-pan-y select-none"
            >
              {artifacts.length > 1 ? (
                <button
                  type="button"
                  onClick={() => onStep(-1)}
                  aria-label="Tác phẩm trước"
                  className="absolute left-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 md:w-9 md:h-9 rounded-full bg-paper/90 hover:bg-ink hover:text-paper border border-hairline flex items-center justify-center transition-all shadow-sm cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              ) : null}

              <div className="w-full h-full flex items-center justify-center">
                <ArchivalImage
                  src={artifact.media.url}
                  alt={artifact.title}
                  subtitle={
                    artifact.subtitle
                      ? `${artifact.subtitle} (${artifact.period})`
                      : artifact.period
                  }
                  palette={artifact.media.palette}
                  loading="eager"
                  containerClassName="relative w-full h-[38vh] md:h-[72vh] overflow-hidden bg-paper-dark/60 flex items-center justify-center"
                  className="max-h-full max-w-full w-auto h-auto object-contain shadow-md"
                />
              </div>

              {artifacts.length > 1 ? (
                <button
                  type="button"
                  onClick={() => onStep(1)}
                  aria-label="Tác phẩm tiếp theo"
                  className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-10 h-10 md:w-9 md:h-9 rounded-full bg-paper/90 hover:bg-ink hover:text-paper border border-hairline flex items-center justify-center transition-all shadow-sm cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              ) : null}
            </div>

            {/* Cột phải: Ghi chú giám tuyển & Thuộc tính động */}
            <div className="w-full md:w-2/5 p-6 sm:p-8 overflow-y-auto custom-scroll min-h-0 max-h-[45vh] md:max-h-[88vh] flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="font-mono text-xs px-2 py-0.5 bg-bronze/15 text-bronze font-semibold">
                    {artifact.period}
                  </span>
                  <span className="font-mono text-[10px] text-ink-light uppercase tracking-widest">
                    {String(activeIndex + 1).padStart(2, "0")} /{" "}
                    {String(artifacts.length).padStart(2, "0")}
                  </span>
                </div>

                <h2 className="font-serif text-2xl sm:text-3xl font-bold text-ink leading-tight mb-1">
                  {artifact.title}
                </h2>
                {artifact.subtitle ? (
                  <p className="font-serif italic text-base text-ink-light mb-6">
                    {artifact.subtitle}
                  </p>
                ) : (
                  <div className="mb-6" />
                )}

                {artifact.attributes.length > 0 ? (
                  <dl className="space-y-2.5 py-4 border-y border-hairline text-xs mb-6">
                    {artifact.attributes.map((attr, idx) => (
                      <div
                        key={`${attr.label}-${idx}`}
                        className="flex justify-between gap-4"
                      >
                        <dt className="font-mono text-ink-light uppercase text-[10px] shrink-0">
                          {attr.label}
                        </dt>
                        <dd className="text-right font-medium text-ink">
                          {attr.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                ) : null}

                <div>
                  <h3 className="font-mono text-[10px] uppercase tracking-widest text-bronze mb-2">
                    Câu chuyện &amp; Kỹ thuật nổi bật
                  </h3>
                  <p className="text-sm text-ink/85 leading-relaxed whitespace-pre-line">
                    {artifact.summary}
                  </p>
                </div>
              </div>

              <div className="mt-8 pt-4 border-t border-hairline flex items-center justify-between gap-2 text-[10px] font-mono text-ink-light">
                <span>{catalogCode ?? "ARCHIVAL PLATE"}</span>
                <span className="hidden sm:inline">← → CHUYỂN TƯ LIỆU · ESC ĐÓNG</span>
                <span className="sm:hidden">VUỐT ← → CHUYỂN TƯ LIỆU</span>
              </div>
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
