"use client";

import { useCallback, useEffect, useState, type RefObject } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface HorizontalScrollIndicatorProps {
  scrollRef: RefObject<HTMLDivElement | null>;
  itemCount: number;
  className?: string;
}

/**
 * Hiển thị chỉ báo cuộn ngang trực quan và nút trượt nhẹ khi nội dung trục thời gian vượt màn hình.
 */
export function HorizontalScrollIndicator({
  scrollRef,
  itemCount,
  className = "flex",
}: HorizontalScrollIndicatorProps) {
  const [edges, setEdges] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (!el || el.clientWidth === 0) {
      setEdges({ left: false, right: false });
      return;
    }
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 8) {
      setEdges({ left: false, right: false });
      return;
    }
    setEdges({
      left: el.scrollLeft > 8,
      right: el.scrollLeft < maxScroll - 8,
    });
  }, [scrollRef]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const rafId = requestAnimationFrame(measure);
    el.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        measure();
      });
      observer.observe(el);
      if (el.firstElementChild) {
        observer.observe(el.firstElementChild);
      }
    }

    return () => {
      cancelAnimationFrame(rafId);
      el.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [itemCount, measure, scrollRef]);

  const scrollByStep = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(240, Math.round(el.clientWidth * 0.65));
    el.scrollBy({ left: direction * step, behavior: "smooth" });
  };

  if (!edges.left && !edges.right) {
    return null;
  }

  return (
    <div
      className={`w-full max-w-7xl mx-auto px-4 sm:px-8 mt-2 items-center justify-center gap-3 ${className}`}
    >
      <button
        type="button"
        onClick={() => scrollByStep(-1)}
        disabled={!edges.left}
        aria-label="Cuộn sang trái"
        className="w-7 h-7 rounded-full border border-hairline bg-paper flex items-center justify-center text-ink-light hover:border-bronze hover:text-bronze disabled:opacity-30 transition-colors cursor-pointer"
      >
        <ChevronLeft className="w-3.5 h-3.5" />
      </button>

      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-light/85">
        <span className="md:hidden">Vuốt ngang xem thêm</span>
        <span className="hidden md:inline">Kéo hoặc cuộn ngang để xem thêm</span>
      </span>

      <button
        type="button"
        onClick={() => scrollByStep(1)}
        disabled={!edges.right}
        aria-label="Cuộn sang phải"
        className="w-7 h-7 rounded-full border border-hairline bg-paper flex items-center justify-center text-ink-light hover:border-bronze hover:text-bronze disabled:opacity-30 transition-colors cursor-pointer"
      >
        <ChevronRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
