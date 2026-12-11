"use client";

import type { MouseEvent } from "react";
import type {
  TimelineBranchNode,
  TimelineNode,
} from "@/lib/schemas/timeline.schema";
import { ArchivalImage } from "@/components/shared/ArchivalImage";
import { toRoman } from "@/components/shared/format";
import { HorizontalScrollIndicator } from "@/components/shared/HorizontalScrollIndicator";
import { preloadNodeChildImages } from "@/components/shared/preloadImages";
import { useHorizontalDragScroll } from "@/components/shared/useHorizontalDragScroll";
import { useZoom } from "@/components/zoom-engine/ZoomContext";

const IMPORTANCE_BRANCH_DOT: Record<number, string> = {
  1: "w-3.5 h-3.5",
  2: "w-4 h-4",
  3: "w-4.5 h-4.5",
  4: "w-5 h-5",
  5: "w-6 h-6",
};

function getChildCtaLabel(child: TimelineNode): string {
  const childCount =
    child.nodeType === "moodboard"
      ? child.artifacts.length
      : child.children.length;

  return child.nodeType === "moodboard"
    ? `Mở bảng tư liệu (${childCount})`
    : `Khám phá sâu hơn (${childCount})`;
}

interface EditorialAxisDotProps {
  child: TimelineNode;
  onZoom: (slug: string, evt: MouseEvent<HTMLElement>) => void;
  positionClass?: string;
}

function EditorialAxisDot({
  child,
  onZoom,
  positionClass = "relative",
}: EditorialAxisDotProps) {
  const dotClass = IMPORTANCE_BRANCH_DOT[child.importance] ?? "w-5 h-5";

  return (
    <button
      type="button"
      onClick={(e) => onZoom(child.slug, e)}
      onMouseEnter={() => preloadNodeChildImages(child, 6)}
      onFocus={() => preloadNodeChildImages(child, 6)}
      aria-label={`Mở ${child.title}`}
      className={`${positionClass} z-10 ${dotClass} rounded-full bg-bronze border-4 border-paper ring-4 ring-paper shadow group-hover:scale-125 transition-transform cursor-pointer active:scale-95`}
    />
  );
}

interface EditorialVerticalCardProps {
  child: TimelineNode;
  figureCode: string;
  onZoom: (slug: string, evt: MouseEvent<HTMLElement>) => void;
}

function EditorialVerticalCard({
  child,
  figureCode,
  onZoom,
}: EditorialVerticalCardProps) {
  const ctaLabel = getChildCtaLabel(child);

  return (
    <button
      type="button"
      onClick={(e) => onZoom(child.slug, e)}
      onMouseEnter={() => preloadNodeChildImages(child, 6)}
      onFocus={() => preloadNodeChildImages(child, 6)}
      className="group/card w-full text-left bg-paper border border-hairline hover:border-bronze p-3.5 shadow-sm hover:shadow-md transition-all duration-300 cursor-pointer active:scale-[0.99]"
    >
      <div className="w-full aspect-[16/10] overflow-hidden mb-3 border border-ink/15 bg-paper-dark relative">
        <ArchivalImage
          src={child.coverMedia?.url}
          alt={child.coverMedia?.alt ?? child.title}
          subtitle={child.period}
          palette={child.coverMedia?.palette}
        />
        <div className="absolute top-2 left-2 bg-paper/90 backdrop-blur-sm px-2 py-0.5 font-mono text-[9px] text-ink border border-hairline">
          {figureCode}
        </div>
        {child.meta.catalogCode ? (
          <div className="absolute top-2 right-2 bg-ink/75 backdrop-blur-sm px-1.5 py-0.5 font-mono text-[8px] text-paper tracking-wider">
            {child.meta.catalogCode}
          </div>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <span className="font-mono text-[11px] font-semibold text-bronze">
          {child.period}
        </span>
        {child.role ? (
          <span className="font-mono text-[9px] uppercase tracking-widest text-ink-light">
            {child.role}
          </span>
        ) : null}
      </div>

      <h3 className="font-serif text-lg sm:text-xl font-bold text-ink leading-snug group-hover/card:text-bronze transition-colors">
        {child.title}
      </h3>

      <p className="text-xs text-ink-light mt-1.5 leading-relaxed line-clamp-3">
        {child.subtitle ?? child.summary}
      </p>

      <div className="inline-flex items-center gap-1 mt-3 font-mono text-[10px] text-bronze font-medium border-b border-bronze/40 pb-0.5 uppercase tracking-wider">
        <span>{ctaLabel}</span>
        <span>→</span>
      </div>
    </button>
  );
}

interface EditorialTimelineProps {
  node: TimelineBranchNode;
  levelDepth: number;
}

/**
 * Tầng 2+: Dòng thời gian chi tiết theo biên tập bảo tàng thích ứng 3 ngưỡng:
 * - Mobile (< 640px): Trục chấm dọc lề trái.
 * - Tablet (640px – 1023px): Trục chấm dọc chính giữa so le Trái – Phải.
 * - Desktop (>= 1024px): Dải trục ngang kèm khung ảnh dọc và mã lưu trữ.
 */
export function EditorialTimeline({
  node,
  levelDepth,
}: EditorialTimelineProps) {
  const { zoomInto } = useZoom();
  const scrollRef = useHorizontalDragScroll<HTMLDivElement>();
  const shouldCenter = node.children.length <= 3;
  const gapClass =
    node.children.length >= 5 ? "gap-6 xl:gap-8" : "gap-8 xl:gap-12";
  const totalChildren = node.children.length;

  return (
    <div className="min-h-full pt-20 pb-28 lg:pt-20 lg:pb-20 flex flex-col overflow-x-clip">
      <div className="my-auto w-full flex flex-col">
        {/* Header biên tập thời kỳ tách biệt khỏi trục thời gian */}
        <header className="w-full max-w-6xl mx-auto px-4 sm:px-8 pt-2 pb-4 flex flex-col md:flex-row md:items-end justify-between gap-3 sm:gap-4 border-b border-hairline/80 mb-6 lg:mb-5 shrink-0">
          <div>
            <div className="flex flex-wrap items-center gap-2.5 mb-1.5">
              <span className="font-mono text-[11px] px-2 py-0.5 bg-ink text-paper">
                {node.period}
              </span>
              <span className="font-mono text-[10px] text-ink-light uppercase tracking-widest">
                Tầng {toRoman(levelDepth)} · Cột mốc &amp; Tư liệu
              </span>
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl lg:text-4xl font-bold text-ink leading-tight">
              {node.title}
            </h1>
          </div>
          <p
            title={node.summary}
            className="text-xs sm:text-sm text-ink-light max-w-md leading-relaxed line-clamp-3"
          >
            {node.summary}
          </p>
        </header>

        {/* 1. MOBILE (< 640px): Trục chấm dọc sát lề trái */}
        <div className="block sm:hidden w-full px-4">
          <div className="relative">
            {node.children.map((child, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === totalChildren - 1;
              const figureCode = `FIG. ${String(idx + 1).padStart(2, "0")}`;

              return (
                <div
                  key={child.id}
                  className="relative pl-12 pb-6 last:pb-0 group"
                >
                  {!isFirst ? (
                    <div
                      aria-hidden="true"
                      className="absolute left-5 -translate-x-1/2 top-0 h-7 w-1 dotted-stem pointer-events-none"
                    />
                  ) : null}
                  {!isLast ? (
                    <div
                      aria-hidden="true"
                      className="absolute left-5 -translate-x-1/2 top-7 bottom-0 w-1 dotted-stem pointer-events-none"
                    />
                  ) : null}

                  <div
                    aria-hidden="true"
                    className="absolute left-5 top-7 -translate-y-1/2 w-7 border-t border-dashed border-ink/30 pointer-events-none"
                  />

                  <EditorialAxisDot
                    child={child}
                    onZoom={zoomInto}
                    positionClass="absolute left-5 top-7 -translate-x-1/2 -translate-y-1/2"
                  />

                  <EditorialVerticalCard
                    child={child}
                    figureCode={figureCode}
                    onZoom={zoomInto}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* 2. TABLET (640px - 1023px): Trục dọc giữa so le Trái - Phải */}
        <div className="hidden sm:block lg:hidden w-full max-w-4xl mx-auto px-6">
          <div className="relative">
            {node.children.map((child, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === totalChildren - 1;
              const isLeft = idx % 2 === 0;
              const figureCode = `FIG. ${String(idx + 1).padStart(2, "0")}`;

              return (
                <div
                  key={child.id}
                  className="relative grid grid-cols-2 items-center gap-x-10 py-4 group"
                >
                  {!isFirst ? (
                    <div
                      aria-hidden="true"
                      className="absolute left-1/2 -translate-x-1/2 top-0 bottom-1/2 w-1 dotted-stem pointer-events-none"
                    />
                  ) : null}
                  {!isLast ? (
                    <div
                      aria-hidden="true"
                      className="absolute left-1/2 -translate-x-1/2 top-1/2 bottom-0 w-1 dotted-stem pointer-events-none"
                    />
                  ) : null}

                  <div
                    aria-hidden="true"
                    className={`absolute top-1/2 -translate-y-1/2 w-5 border-t border-dashed border-ink/30 pointer-events-none ${
                      isLeft ? "right-1/2" : "left-1/2"
                    }`}
                  />

                  <EditorialAxisDot
                    child={child}
                    onZoom={zoomInto}
                    positionClass="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                  />

                  {/* Cột trái */}
                  <div className="min-w-0">
                    {isLeft ? (
                      <EditorialVerticalCard
                        child={child}
                        figureCode={figureCode}
                        onZoom={zoomInto}
                      />
                    ) : (
                      <div className="text-right pr-2 space-y-1">
                        <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-bronze">
                          {figureCode}
                          {child.meta.catalogCode
                            ? ` · ${child.meta.catalogCode}`
                            : ""}
                        </div>
                        <div className="font-mono text-xs text-ink font-medium">
                          {child.period}
                        </div>
                        {child.role ? (
                          <div className="font-mono text-[10px] uppercase tracking-wider text-ink-light">
                            {child.role}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* Cột phải */}
                  <div className="min-w-0">
                    {!isLeft ? (
                      <EditorialVerticalCard
                        child={child}
                        figureCode={figureCode}
                        onZoom={zoomInto}
                      />
                    ) : (
                      <div className="text-left pl-2 space-y-1">
                        <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-bronze">
                          {figureCode}
                          {child.meta.catalogCode
                            ? ` · ${child.meta.catalogCode}`
                            : ""}
                        </div>
                        <div className="font-mono text-xs text-ink font-medium">
                          {child.period}
                        </div>
                        {child.role ? (
                          <div className="font-mono text-[10px] uppercase tracking-wider text-ink-light">
                            {child.role}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. DESKTOP (>= 1024px): Trục ngang các cột mốc con */}
        <div
          ref={scrollRef}
          className="hidden lg:block w-full overflow-x-auto custom-scroll cursor-grab active:cursor-grabbing py-3"
        >
          <div
            className={`relative inline-flex items-start min-w-full justify-start ${
              shouldCenter ? "lg:justify-center" : ""
            } ${gapClass} px-14 xl:px-16`}
          >
            <div className="absolute left-0 right-0 top-[287px] xl:top-[317px] h-[1px] bg-ink/25 pointer-events-none" />

            {node.children.map((child, idx) => {
              const figureCode = `FIG. ${String(idx + 1).padStart(2, "0")}`;
              const ctaLabel = getChildCtaLabel(child);

              return (
                <div
                  key={child.id}
                  className="relative flex flex-col items-center shrink-0 w-[290px] xl:w-[320px] group select-none"
                >
                  {/* Khung ảnh dọc + niên đại */}
                  <button
                    type="button"
                    onClick={(e) => zoomInto(child.slug, e)}
                    onMouseEnter={() => preloadNodeChildImages(child, 6)}
                    onFocus={() => preloadNodeChildImages(child, 6)}
                    className="w-[210px] xl:w-[230px] flex flex-col items-center text-center group-hover:-translate-y-1.5 transition-transform duration-300 cursor-pointer active:scale-[0.99]"
                  >
                    <div className="w-full h-[215px] xl:h-[245px] overflow-hidden border border-ink/15 shadow-sm group-hover:shadow-xl group-hover:border-bronze transition-all bg-paper-dark relative">
                      <ArchivalImage
                        src={child.coverMedia?.url}
                        alt={child.coverMedia?.alt ?? child.title}
                        subtitle={child.period}
                        palette={child.coverMedia?.palette}
                      />
                      <div className="absolute top-2 left-2 bg-paper/90 backdrop-blur-sm px-2 py-0.5 font-mono text-[9px] text-ink border border-hairline">
                        {figureCode}
                      </div>
                      {child.meta.catalogCode ? (
                        <div className="absolute top-2 right-2 bg-ink/75 backdrop-blur-sm px-1.5 py-0.5 font-mono text-[8px] text-paper tracking-wider">
                          {child.meta.catalogCode}
                        </div>
                      ) : null}
                    </div>
                    <span className="font-mono text-xs font-semibold text-bronze mt-3">
                      {child.period}
                    </span>
                  </button>

                  <div className="w-1 h-7 dotted-stem my-1" />

                  {/* Nút tròn điểm tụ trên trục */}
                  <EditorialAxisDot child={child} onZoom={zoomInto} />

                  {/* Thông tin tóm tắt & CTA */}
                  <button
                    type="button"
                    onClick={(e) => zoomInto(child.slug, e)}
                    onMouseEnter={() => preloadNodeChildImages(child, 6)}
                    onFocus={() => preloadNodeChildImages(child, 6)}
                    className="mt-4 text-center px-3 max-w-[260px] cursor-pointer active:scale-[0.99]"
                  >
                    {child.role ? (
                      <div className="font-mono text-[10px] uppercase tracking-widest text-ink-light mb-1">
                        {child.role}
                      </div>
                    ) : null}
                    <h3 className="font-serif text-xl font-bold text-ink group-hover:text-bronze transition-colors">
                      {child.title}
                    </h3>
                    <p className="text-xs text-ink-light mt-2 leading-relaxed line-clamp-3">
                      {child.subtitle ?? child.summary}
                    </p>
                    <div className="inline-flex items-center gap-1 mt-3 font-mono text-[10px] text-bronze font-medium border-b border-bronze/40 pb-0.5 uppercase tracking-wider">
                      <span>{ctaLabel}</span>
                      <span>→</span>
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        <HorizontalScrollIndicator
          scrollRef={scrollRef}
          itemCount={node.children.length}
          className="hidden lg:flex"
        />
      </div>
    </div>
  );
}
