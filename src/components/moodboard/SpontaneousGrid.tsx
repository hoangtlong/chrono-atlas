"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDown } from "lucide-react";
import type {
  Artifact,
  MoodboardLeafNode,
  TimelineNode,
} from "@/lib/schemas/timeline.schema";
import { ArchivalImage } from "@/components/shared/ArchivalImage";
import { getArticleReadingMetrics } from "@/components/shared/format";
import { useZoom } from "@/components/zoom-engine/ZoomContext";
import { ArtifactLightbox } from "./ArtifactLightbox";
import { EditorialArticle } from "./EditorialArticle";
import { assignArtifactsToMosaic } from "./mosaic-layouts";

interface ArtifactQuerySyncProps {
  artifacts: Artifact[];
  onOpenArtifact: (index: number) => void;
}

/**
 * Đồng bộ query param ?artifact=<id> vào ArtifactLightbox bên trong <Suspense>
 * để tương thích với prerender của Next.js 16 (cacheComponents: true).
 */
function ArtifactQuerySync({
  artifacts,
  onOpenArtifact,
}: ArtifactQuerySyncProps) {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const artifactId = searchParams.get("artifact");

  useEffect(() => {
    if (!artifactId) return;
    const matchIndex = artifacts.findIndex((item) => item.id === artifactId);
    if (matchIndex === -1) return;

    const frameId = requestAnimationFrame(() => {
      onOpenArtifact(matchIndex);
      if (pathname) {
        router.replace(pathname, { scroll: false });
      }
    });

    return () => cancelAnimationFrame(frameId);
  }, [artifactId, artifacts, onOpenArtifact, pathname, router]);

  return null;
}

interface SpontaneousGridProps {
  node: MoodboardLeafNode;
  parentNode?: TimelineNode | null;
}

/**
 * Tầng cuối: Thư viện Moodboard khảm 6 cột bất đối xứng ở màn hình đầu tiên,
 * giữ khoảng trắng bảo tàng rộng rãi, và hiển thị bài viết khảo cứu chi tiết bên dưới nếu có.
 */
export function SpontaneousGrid({ node, parentNode }: SpontaneousGridProps) {
  const { setLightboxOpen } = useZoom();
  const [activeArtifactIndex, setActiveArtifactIndex] = useState<number | null>(
    null,
  );
  const topAnchorRef = useRef<HTMLDivElement | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);

  const tiles = useMemo(
    () => assignArtifactsToMosaic(node.artifacts, node.layoutPreset),
    [node.artifacts, node.layoutPreset],
  );

  const readingMetrics = useMemo(
    () => (node.article ? getArticleReadingMetrics(node.article) : null),
    [node.article],
  );

  useEffect(() => {
    setLightboxOpen(activeArtifactIndex !== null);
    return () => setLightboxOpen(false);
  }, [activeArtifactIndex, setLightboxOpen]);

  const handleClose = useCallback(() => {
    setActiveArtifactIndex(null);
  }, []);

  const handleStep = useCallback(
    (delta: number) => {
      setActiveArtifactIndex((curr) => {
        if (curr === null || node.artifacts.length === 0) return null;
        const total = node.artifacts.length;
        return (curr + delta + total) % total;
      });
    },
    [node.artifacts.length],
  );

  const handleScrollToArticle = useCallback(() => {
    articleRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const handleScrollToTop = useCallback(() => {
    topAnchorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const catalogLabel = [node.meta.catalogCode, parentNode?.title]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <Suspense fallback={null}>
        <ArtifactQuerySync
          artifacts={node.artifacts}
          onOpenArtifact={setActiveArtifactIndex}
        />
      </Suspense>

      <div className="min-h-full bg-paper-canvas">
        {/* Điểm neo đỉnh bên trong VanishingPortal (tránh dùng window.scrollTo) */}
        <div ref={topAnchorRef} aria-hidden="true" />

        {/* Màn hình đầu tiên: giữ nguyên bố cục Moodboard bảo tàng */}
        <div className="min-h-screen pt-20 pb-16 px-5 sm:px-10 lg:px-14 flex flex-col justify-between relative">
          {/* Góc trên trái: Neo tiêu đề tối giản kiểu tờ cảm hứng kiến trúc */}
          <div className="max-w-xs z-10 mb-8 lg:mb-0">
            {catalogLabel ? (
              <div className="font-mono text-[10px] tracking-[0.2em] text-bronze uppercase mb-1">
                {catalogLabel}
              </div>
            ) : null}
            <h1 className="font-serif text-2xl sm:text-3xl font-bold text-ink tracking-tight uppercase leading-none">
              {node.title}
            </h1>
            <div className="font-mono text-[11px] text-ink-light mt-1.5">
              {node.period}
              {node.role ? ` — ${node.role}` : ""}
            </div>
          </div>

          {/* Trung tâm: Cụm khảm bất đối xứng lơ lửng giữa khoảng trắng rộng */}
          <div className="flex-1 flex items-center justify-center py-6 sm:py-10">
            <div className="moodboard-grid">
              {tiles.map(({ artifact, originalIndex, slot, isHero }) => {
                const [colStart, colSpan, rowStart, rowSpan] = slot;
                const clampedAspect = Math.min(
                  1.85,
                  Math.max(0.65, artifact.media.aspectRatio || 1),
                );
                const tileStyle = {
                  gridColumn: `${colStart} / span ${colSpan}`,
                  gridRow: `${rowStart} / span ${rowSpan}`,
                  "--artifact-aspect": clampedAspect.toFixed(3),
                } as CSSProperties;

                return (
                  <button
                    key={artifact.id}
                    type="button"
                    onClick={() => setActiveArtifactIndex(originalIndex)}
                    style={tileStyle}
                    className={`moodboard-tile ${
                      isHero ? "tile-hero-mobile" : ""
                    } group text-left`}
                  >
                    <ArchivalImage
                      src={artifact.media.url}
                      alt={artifact.title}
                      subtitle={artifact.period}
                      palette={artifact.media.palette}
                    />

                    {/* Dải chú thích tối giản chỉ hiện khi hover / focus */}
                    <div className="moodboard-caption absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/85 via-ink/55 to-transparent px-3 pt-6 pb-2.5 pointer-events-none">
                      <div className="font-serif text-xs sm:text-sm text-paper font-medium leading-tight truncate">
                        {artifact.title}
                      </div>
                      <div className="font-mono text-[9px] text-paper/75 mt-0.5">
                        {artifact.period}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Góc dưới trái: Chú thích lưu trữ + Nút đọc bài khảo cứu */}
          <div className="max-w-lg z-10 mt-6 lg:mt-0 pb-6 md:pb-8 space-y-3">
            <div className="w-8 h-[1px] bg-bronze/60 mb-2.5" />
            <p
              title={node.summary}
              className="text-[11px] sm:text-xs text-ink-light leading-relaxed line-clamp-4"
            >
              <span className="font-mono font-semibold text-ink uppercase tracking-wider mr-1.5">
                Ghi chú tư liệu:
              </span>
              {node.summary}
            </p>

            {node.article && readingMetrics ? (
              <button
                type="button"
                onClick={handleScrollToArticle}
                className="inline-flex items-center gap-2 px-3 py-1.5 sm:px-0 sm:py-0 sm:pb-0.5 bg-paper sm:bg-transparent border sm:border-0 sm:border-b border-bronze/50 hover:border-ink font-mono text-[11px] text-bronze hover:text-ink transition-colors cursor-pointer"
              >
                <span>
                  Đọc bài khảo cứu chi tiết (~{readingMetrics.minutes} phút đọc)
                </span>
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Bài viết khảo cứu chuyên sâu bên dưới Moodboard */}
        {node.article ? (
          <EditorialArticle
            articleRef={articleRef}
            article={node.article}
            title={node.title}
            period={node.period}
            role={node.role}
            catalogCode={node.meta.catalogCode}
            onBackToTop={handleScrollToTop}
          />
        ) : null}
      </div>

      <ArtifactLightbox
        artifacts={node.artifacts}
        activeIndex={activeArtifactIndex}
        catalogCode={node.meta.catalogCode}
        onClose={handleClose}
        onStep={handleStep}
      />
    </>
  );
}
