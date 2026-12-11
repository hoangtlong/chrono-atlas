"use client";

import { Fragment, useEffect } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { useCommandSearch } from "@/components/search/CommandSearchContext";
import { SearchTriggerButton } from "@/components/search/SearchTriggerButton";
import { CopyLinkButton } from "@/components/shared/CopyLinkButton";
import { toRoman } from "@/components/shared/format";
import { useZoom } from "./ZoomContext";

/**
 * Thanh điều hướng tối giản cố định phía trên (Logo + Breadcrumb + nút Thu nhỏ),
 * cùng thanh chỉ báo độ sâu ở góc dưới phải và lắng nghe phím ESC.
 */
export function BreadcrumbBar() {
  const {
    atlas,
    resolvedChain,
    activeNode,
    depth,
    isLightboxOpen,
    zoomToDepth,
    zoomOut,
  } = useZoom();
  const { isOpen: isSearchOpen } = useCommandSearch();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isLightboxOpen || isSearchOpen) return;
      if (e.key === "Escape" && depth > 1) {
        zoomOut();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [depth, isLightboxOpen, isSearchOpen, zoomOut]);

  const totalIndicatorLevels = Math.max(3, depth);
  const initialLetter = atlas.title.trim().charAt(0).toUpperCase() || "C";

  const hintMessage =
    activeNode?.nodeType === "moodboard"
      ? "Nhấp vào tác phẩm để xem hồ sơ chi tiết • ESC để quay lại"
      : "Cuộn hoặc kéo ngang • Nhấp vào mốc để du hành sâu hơn • ESC để quay lại";

  return (
    <>
      <header className="fixed top-0 left-0 right-0 z-40 bg-paper/85 backdrop-blur-md border-b border-hairline/80">
        <div className="max-w-7xl mx-auto px-3 sm:px-8 h-14 flex items-center justify-between gap-2 sm:gap-3">
          {/* Logo về cổng lĩnh vực & Breadcrumb */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <Link
              href="/"
              className="flex items-center gap-2.5 group shrink-0 text-left"
              title="Về cổng lĩnh vực Chrono Atlas"
            >
              <span className="w-6 h-6 rounded-full border border-ink/80 flex items-center justify-center font-serif italic font-semibold text-xs group-hover:bg-bronze group-hover:border-bronze group-hover:text-paper transition-colors">
                {initialLetter}
              </span>
              <span className="hidden md:inline font-serif font-semibold text-xs tracking-widest uppercase text-ink group-hover:text-bronze transition-colors max-w-[160px] truncate">
                {atlas.title}
              </span>
            </Link>

            <span className="text-hairline hidden sm:inline shrink-0">/</span>

            <nav
              aria-label="Breadcrumb"
              className="flex items-center gap-1.5 text-xs overflow-x-auto custom-scroll whitespace-nowrap py-1 min-w-0"
            >
              <button
                type="button"
                onClick={(e) => zoomToDepth(1, e)}
                className={`transition-colors shrink-0 ${
                  depth === 1
                    ? "text-ink font-semibold"
                    : "text-ink-light hover:text-bronze"
                }`}
              >
                Tổng quan
              </button>

              {resolvedChain.map((node, index) => {
                const nodeDepth = index + 2;
                const isLast = index === resolvedChain.length - 1;
                return (
                  <Fragment key={node.id}>
                    <span className="text-hairline shrink-0">›</span>
                    {isLast ? (
                      <span
                        title={node.title}
                        className="text-bronze font-semibold max-w-[125px] sm:max-w-[220px] truncate"
                      >
                        {node.title}
                      </span>
                    ) : (
                      <button
                        type="button"
                        title={node.title}
                        onClick={(e) => zoomToDepth(nodeDepth, e)}
                        className="text-ink-light hover:text-bronze transition-colors max-w-[95px] sm:max-w-[170px] truncate"
                      >
                        {node.title}
                      </button>
                    )}
                  </Fragment>
                );
              })}
            </nav>
          </div>

          {/* Tìm kiếm, Sao chép liên kết & Nút Thu nhỏ */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <SearchTriggerButton compact />
            <CopyLinkButton compact />
            {depth > 1 ? (
              <button
                type="button"
                onClick={zoomOut}
                className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1 rounded-full border border-ink/20 hover:border-bronze hover:text-bronze bg-paper text-[11px] font-mono transition-all cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="hidden xs:inline sm:inline">Thu nhỏ</span>
                <kbd className="hidden lg:inline-block ml-1 px-1.5 py-0.5 text-[9px] bg-paper-dark border border-hairline rounded text-ink-light">
                  ESC
                </kbd>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Hướng dẫn thao tác góc dưới trái */}
      <div className="fixed bottom-4 left-4 sm:left-8 z-40 pointer-events-none hidden md:block">
        <p className="font-mono text-[10px] tracking-wider text-ink-light/80 uppercase">
          {hintMessage}
        </p>
      </div>

      {/* Chỉ báo độ sâu các tầng góc dưới phải */}
      <div className="fixed bottom-4 right-4 sm:right-8 z-40">
        <div className="bg-paper/90 backdrop-blur-md px-3.5 py-1.5 rounded-full border border-hairline shadow-sm flex items-center gap-2.5 text-[10px] font-mono">
          {Array.from({ length: totalIndicatorLevels }, (_, idx) => {
            const levelNum = idx + 1;
            const isActive = depth === levelNum;
            const isReachable = levelNum < depth;
            const label = toRoman(levelNum);

            return (
              <Fragment key={levelNum}>
                {idx > 0 ? <span className="text-hairline">·</span> : null}
                {isReachable ? (
                  <button
                    type="button"
                    onClick={(e) => zoomToDepth(levelNum, e)}
                    className="flex items-center gap-1.5 transition-colors hover:text-bronze text-ink-light cursor-pointer"
                  >
                    <span className="w-2 h-2 rounded-full bg-hairline" />
                    <span>{label}</span>
                  </button>
                ) : (
                  <span
                    className={`flex items-center gap-1.5 transition-colors ${
                      isActive
                        ? "text-ink font-semibold opacity-100"
                        : "opacity-35 text-ink-light"
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isActive
                          ? "bg-bronze ring-4 ring-bronze/20"
                          : "bg-hairline"
                      }`}
                    />
                    <span>{label}</span>
                  </span>
                )}
              </Fragment>
            );
          })}
        </div>
      </div>
    </>
  );
}
