"use client";

import type { MouseEvent } from "react";
import type { DomainAtlas, TimelineNode } from "@/lib/schemas/timeline.schema";
import { ArchivalImage } from "@/components/shared/ArchivalImage";
import { HorizontalScrollIndicator } from "@/components/shared/HorizontalScrollIndicator";
import { preloadNodeChildImages } from "@/components/shared/preloadImages";
import { useHorizontalDragScroll } from "@/components/shared/useHorizontalDragScroll";
import { useZoom } from "@/components/zoom-engine/ZoomContext";

const IMPORTANCE_DOT_CLASSES: Record<number, string> = {
  1: "w-4 h-4",
  2: "w-5 h-5",
  3: "w-6 h-6",
  4: "w-7 h-7",
  5: "w-8 h-8",
};

function getDotClass(importance: number): string {
  return IMPORTANCE_DOT_CLASSES[importance] ?? "w-6 h-6";
}

interface MacroNodeCardProps {
  node: TimelineNode;
  variant: "vertical" | "horizontal";
  onZoom: (slug: string, evt: MouseEvent<HTMLElement>) => void;
}

function MacroNodeCard({ node, variant, onZoom }: MacroNodeCardProps) {
  const isVertical = variant === "vertical";
  const description = node.subtitle ?? node.summary;

  return (
    <button
      type="button"
      onClick={(e) => onZoom(node.slug, e)}
      onMouseEnter={() => preloadNodeChildImages(node, 6)}
      onFocus={() => preloadNodeChildImages(node, 6)}
      className={`group/card text-left bg-paper border border-hairline hover:border-bronze shadow-sm hover:shadow-md transition-all duration-300 cursor-pointer active:scale-[0.99] ${
        isVertical
          ? "w-full p-3.5"
          : "w-[255px] xl:w-[270px] p-2.5 xl:p-3"
      }`}
    >
      <div
        className={`w-full overflow-hidden mb-2.5 border border-hairline/60 ${
          isVertical ? "aspect-[16/10]" : "h-24 xl:h-28"
        }`}
      >
        <ArchivalImage
          src={node.coverMedia?.url}
          alt={node.coverMedia?.alt ?? node.title}
          subtitle={node.period}
          palette={node.coverMedia?.palette}
        />
      </div>

      <div className="flex items-center justify-between gap-2 mb-1">
        <span className="font-mono text-[11px] font-semibold text-bronze">
          {node.period}
        </span>
        <span className="font-mono text-[10px] text-ink-light uppercase tracking-wider group-hover/card:text-bronze transition-colors">
          Du hành →
        </span>
      </div>

      <h3 className="font-serif text-lg sm:text-xl font-bold text-ink leading-tight group-hover/card:text-bronze transition-colors">
        {node.title}
      </h3>

      {description ? (
        <p className="text-xs text-ink-light mt-1 line-clamp-2 leading-relaxed">
          {description}
        </p>
      ) : null}
    </button>
  );
}

interface MacroAxisDotProps {
  node: TimelineNode;
  onZoom: (slug: string, evt: MouseEvent<HTMLElement>) => void;
  positionClass?: string;
}

function MacroAxisDot({
  node,
  onZoom,
  positionClass = "relative",
}: MacroAxisDotProps) {
  const dotSizeClass = getDotClass(node.importance);

  return (
    <button
      type="button"
      onClick={(e) => onZoom(node.slug, e)}
      onMouseEnter={() => preloadNodeChildImages(node, 6)}
      onFocus={() => preloadNodeChildImages(node, 6)}
      aria-label={`Du hành tới ${node.title}`}
      className={`${positionClass} z-10 flex items-center justify-center cursor-pointer active:scale-95`}
    >
      <span
        className={`${dotSizeClass} rounded-full bg-ink border-4 border-paper ring-4 ring-paper shadow-md group-hover:bg-bronze group-hover:scale-125 transition-all duration-300 flex items-center justify-center`}
      >
        <span className="w-1.5 h-1.5 rounded-full bg-paper" />
      </span>
    </button>
  );
}

/**
 * Tầng 1: Dòng thời gian vĩ mô thích ứng 3 ngưỡng màn hình:
 * - Mobile (< 640px): Trục chấm dọc lề trái.
 * - Tablet (640px – 1023px): Trục chấm dọc chính giữa so le Trái – Phải.
 * - Desktop (>= 1024px): Trục ngang chấm bi so le Trên – Dưới.
 */
export function MacroTimeline({ atlas }: { atlas: DomainAtlas }) {
  const { zoomInto } = useZoom();
  const scrollRef = useHorizontalDragScroll<HTMLDivElement>();
  const shouldCenter = atlas.nodes.length <= 3;
  const columnWidthClass =
    atlas.nodes.length >= 6
      ? "w-[275px] xl:w-[295px]"
      : "w-[300px] xl:w-[340px]";
  const totalNodes = atlas.nodes.length;

  return (
    <div className="min-h-full pt-20 pb-28 lg:pt-20 lg:pb-20 flex flex-col overflow-x-clip">
      <div className="my-auto w-full flex flex-col">
        {/* Khối tiêu đề & mô tả tách biệt hoàn toàn khỏi trục thời gian */}
        <header className="w-full max-w-7xl mx-auto px-4 sm:px-8 pt-2 pb-5 lg:pb-4 text-center mb-2 sm:mb-4 lg:mb-3 shrink-0">
          <div className="inline-block font-mono text-[10px] text-bronze uppercase tracking-[0.22em] mb-1.5">
            Tầng I · Trục Thời Gian Vĩ Mô
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl lg:text-[42px] xl:text-5xl font-bold text-ink tracking-tight leading-tight">
            {atlas.title}
          </h1>
          <p className="text-xs sm:text-sm text-ink-light max-w-lg mx-auto mt-2 leading-relaxed line-clamp-3 sm:line-clamp-none">
            {atlas.description}
          </p>
        </header>

        {/* 1. MOBILE (< 640px): Trục chấm dọc sát lề trái */}
        <div className="block sm:hidden w-full px-4">
          <div className="relative">
            {atlas.nodes.map((node, index) => {
              const isFirst = index === 0;
              const isLast = index === totalNodes - 1;

              return (
                <div
                  key={node.id}
                  className="relative pl-12 pb-6 last:pb-0 group"
                >
                  {/* Đoạn trục chấm dọc kết thúc đúng tâm chấm đầu & cuối */}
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

                  {/* Nhánh nối ngang từ chấm tụ sang mép trái thẻ */}
                  <div
                    aria-hidden="true"
                    className="absolute left-5 top-7 -translate-y-1/2 w-7 border-t border-dashed border-ink/30 pointer-events-none"
                  />

                  <MacroAxisDot
                    node={node}
                    onZoom={zoomInto}
                    positionClass="absolute left-5 top-7 -translate-x-1/2 -translate-y-1/2"
                  />

                  <MacroNodeCard
                    node={node}
                    variant="vertical"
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
            {atlas.nodes.map((node, index) => {
              const isFirst = index === 0;
              const isLast = index === totalNodes - 1;
              const isLeft = index % 2 === 0;
              const eraOrder = String(index + 1).padStart(2, "0");

              return (
                <div
                  key={node.id}
                  className="relative grid grid-cols-2 items-center gap-x-10 py-4 group"
                >
                  {/* Đoạn trục chấm dọc giữa nối đúng tâm các chấm */}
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

                  {/* Nhánh nối ngang từ tâm trục sang phía có thẻ */}
                  <div
                    aria-hidden="true"
                    className={`absolute top-1/2 -translate-y-1/2 w-5 border-t border-dashed border-ink/30 pointer-events-none ${
                      isLeft ? "right-1/2" : "left-1/2"
                    }`}
                  />

                  <MacroAxisDot
                    node={node}
                    onZoom={zoomInto}
                    positionClass="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2"
                  />

                  {/* Cột trái */}
                  <div className="min-w-0">
                    {isLeft ? (
                      <MacroNodeCard
                        node={node}
                        variant="vertical"
                        onZoom={zoomInto}
                      />
                    ) : (
                      <div className="text-right pr-2">
                        <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-bronze">
                          Thời kỳ {eraOrder}
                        </div>
                        <div className="font-mono text-xs text-ink-light mt-1 tracking-wider">
                          {node.period}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Cột phải */}
                  <div className="min-w-0">
                    {!isLeft ? (
                      <MacroNodeCard
                        node={node}
                        variant="vertical"
                        onZoom={zoomInto}
                      />
                    ) : (
                      <div className="text-left pl-2">
                        <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-bronze">
                          Thời kỳ {eraOrder}
                        </div>
                        <div className="font-mono text-xs text-ink-light mt-1 tracking-wider">
                          {node.period}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. DESKTOP (>= 1024px): Trục ngang so le Trên - Dưới */}
        <div
          ref={scrollRef}
          className="hidden lg:block w-full overflow-x-auto custom-scroll cursor-grab active:cursor-grabbing py-3"
        >
          <div
            className={`relative inline-flex items-center min-w-full justify-start ${
              shouldCenter ? "lg:justify-center" : ""
            } px-16 xl:px-20`}
          >
            {/* Trục ngang chấm bi */}
            <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-1 dotted-axis pointer-events-none" />

            {atlas.nodes.map((node, index) => {
              const isTop = index % 2 === 0;

              return (
                <div
                  key={node.id}
                  className={`relative flex flex-col items-center shrink-0 ${columnWidthClass} group select-none`}
                >
                  {/* Nửa trên trục */}
                  <div className="h-[205px] xl:h-[235px] flex flex-col justify-end items-center pb-2.5 xl:pb-3 w-full">
                    {isTop ? (
                      <>
                        <div className="transition-transform duration-300 group-hover:-translate-y-1">
                          <MacroNodeCard
                            node={node}
                            variant="horizontal"
                            onZoom={zoomInto}
                          />
                        </div>
                        <div className="w-1 h-6 xl:h-8 dotted-stem mt-1" />
                      </>
                    ) : (
                      <div className="pb-6 text-center px-4">
                        <span className="font-mono text-xs text-ink-light/70 tracking-widest">
                          {node.period}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Chấm tròn điểm tụ trên trục chính */}
                  <MacroAxisDot node={node} onZoom={zoomInto} />

                  {/* Nửa dưới trục */}
                  <div className="h-[205px] xl:h-[235px] flex flex-col justify-start items-center pt-2.5 xl:pt-3 w-full">
                    {!isTop ? (
                      <>
                        <div className="w-1 h-6 xl:h-8 dotted-stem mb-1" />
                        <div className="transition-transform duration-300 group-hover:translate-y-1">
                          <MacroNodeCard
                            node={node}
                            variant="horizontal"
                            onZoom={zoomInto}
                          />
                        </div>
                      </>
                    ) : (
                      <div className="pt-6 text-center px-4">
                        <span className="font-mono text-xs text-ink-light/70 tracking-widest">
                          {node.period}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <HorizontalScrollIndicator
          scrollRef={scrollRef}
          itemCount={atlas.nodes.length}
          className="hidden lg:flex"
        />
      </div>
    </div>
  );
}
