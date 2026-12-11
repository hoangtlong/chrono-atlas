"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Compass,
  CornerDownLeft,
  Frame,
  Layers,
  Milestone,
  Search,
  X,
} from "lucide-react";
import type {
  SearchIndexItem,
  SearchIndexItemType,
} from "@/lib/content/search-index";
import { normalizeVietnameseSearch } from "@/lib/content/tree-utils";

interface CommandSearchModalProps {
  items: SearchIndexItem[];
  onClose: () => void;
}

const GROUP_ORDER: SearchIndexItemType[] = [
  "domain",
  "era",
  "milestone",
  "artifact",
];

const GROUP_META: Record<
  SearchIndexItemType,
  { label: string; icon: typeof Compass }
> = {
  domain: { label: "Lĩnh vực", icon: Compass },
  era: { label: "Thời kỳ", icon: Layers },
  milestone: { label: "Cột mốc", icon: Milestone },
  artifact: { label: "Tư liệu & Hiện vật", icon: Frame },
};

interface PreparedSearchItem {
  item: SearchIndexItem;
  searchText: string;
  normalizedTitle: string;
}

export function CommandSearchModal({
  items,
  onClose,
}: CommandSearchModalProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const preparedItems = useMemo<PreparedSearchItem[]>(
    () =>
      items.map((item) => {
        const normalizedTitle = normalizeVietnameseSearch(item.title);
        const searchText = normalizeVietnameseSearch(
          [item.title, item.subtitle ?? "", item.period, item.domainTitle].join(
            " ",
          ),
        );
        return { item, searchText, normalizedTitle };
      }),
    [items],
  );

  const filteredGroups = useMemo(() => {
    const normalizedQuery = normalizeVietnameseSearch(query);
    const tokens = normalizedQuery.split(/\s+/).filter(Boolean);

    const matched: SearchIndexItem[] = [];

    if (tokens.length === 0) {
      // Gợi ý nhanh khi chưa nhập từ khóa: ưu tiên các lĩnh vực và thời kỳ tiêu biểu
      const domains = items.filter((i) => i.type === "domain").slice(0, 6);
      const eras = items.filter((i) => i.type === "era").slice(0, 6);
      const milestones = items
        .filter((i) => i.type === "milestone")
        .slice(0, 6);
      matched.push(...domains, ...eras, ...milestones);
    } else {
      const scored = preparedItems
        .filter(({ searchText }) =>
          tokens.every((token) => searchText.includes(token)),
        )
        .map(({ item, normalizedTitle }) => {
          const exactStart = normalizedTitle.startsWith(normalizedQuery) ? 0 : 1;
          const titleHit = normalizedTitle.includes(normalizedQuery) ? 0 : 1;
          const typeWeight = GROUP_ORDER.indexOf(item.type);
          return {
            item,
            score: exactStart * 100 + titleHit * 20 + typeWeight,
          };
        })
        .sort((a, b) => a.score - b.score)
        .slice(0, 36);

      for (const entry of scored) {
        matched.push(entry.item);
      }
    }

    const grouped = GROUP_ORDER.map((type) => ({
      type,
      items: matched.filter((m) => m.type === type),
    })).filter((g) => g.items.length > 0);

    const flatList = grouped.flatMap((g) => g.items);

    return { grouped, flatList };
  }, [items, preparedItems, query]);

  const safeActiveIndex =
    filteredGroups.flatList.length === 0
      ? 0
      : Math.min(activeIndex, filteredGroups.flatList.length - 1);

  const handleSelect = useCallback(
    (item: SearchIndexItem) => {
      onClose();
      router.push(item.path);
    },
    [onClose, router],
  );

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const el = itemRefs.current[safeActiveIndex];
    el?.scrollIntoView({ block: "nearest" });
  }, [safeActiveIndex]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
        return;
      }

      const total = filteredGroups.flatList.length;
      if (total === 0) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((prev) => (prev + 1) % total);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((prev) => (prev - 1 + total) % total);
      } else if (e.key === "Enter") {
        const chosen = filteredGroups.flatList[safeActiveIndex];
        if (chosen) {
          e.preventDefault();
          handleSelect(chosen);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [filteredGroups.flatList, handleSelect, onClose, safeActiveIndex]);

  let runningIndex = -1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tìm kiếm toàn cục Chrono Atlas"
      className="fixed inset-0 z-[70] flex items-start justify-center pt-12 sm:pt-20 px-4 pb-6"
    >
      <div
        onClick={onClose}
        className="absolute inset-0 bg-ink/65 backdrop-blur-xs"
      />

      <div className="relative w-full max-w-2xl bg-paper border border-hairline shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        {/* Thanh nhập tìm kiếm */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-hairline bg-paper-canvas">
          <Search className="w-4 h-4 text-bronze shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Tìm lĩnh vực, thời kỳ, cột mốc hoặc tư liệu (hỗ trợ tiếng Việt không dấu)..."
            className="flex-1 min-w-0 bg-transparent text-sm text-ink placeholder:text-ink-light/70 focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              aria-label="Xóa từ khóa"
              className="p-1 text-ink-light hover:text-ink cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="px-2 py-0.5 border border-hairline bg-paper text-[10px] font-mono text-ink-light hover:text-ink hover:border-ink/40 cursor-pointer"
          >
            ESC
          </button>
        </div>

        {/* Danh sách kết quả theo nhóm */}
        <div className="overflow-y-auto custom-scroll p-2 sm:p-3 space-y-4">
          {filteredGroups.flatList.length === 0 ? (
            <div className="py-12 text-center space-y-1.5">
              <p className="font-serif text-base text-ink">
                Không tìm thấy kết quả phù hợp cho &ldquo;{query}&rdquo;
              </p>
              <p className="font-mono text-[11px] text-ink-light">
                Thử từ khóa ngắn hơn hoặc tìm bằng tiếng Việt không dấu.
              </p>
            </div>
          ) : (
            filteredGroups.grouped.map((group) => {
              const meta = GROUP_META[group.type];
              const GroupIcon = meta.icon;

              return (
                <section key={group.type} className="space-y-1">
                  <div className="px-2.5 py-1 flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-bronze">
                    <GroupIcon className="w-3 h-3" />
                    <span>{meta.label}</span>
                  </div>

                  <div className="space-y-1">
                    {group.items.map((item) => {
                      runningIndex += 1;
                      const currentIdx = runningIndex;
                      const isActive = currentIdx === safeActiveIndex;

                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            itemRefs.current[currentIdx] = el;
                          }}
                          type="button"
                          onMouseEnter={() => setActiveIndex(currentIdx)}
                          onClick={() => handleSelect(item)}
                          className={`w-full text-left px-2.5 py-2 border transition-colors flex items-center gap-3 cursor-pointer ${
                            isActive
                              ? "bg-paper-dark/80 border-bronze"
                              : "bg-transparent border-transparent hover:bg-paper-dark/40"
                          }`}
                        >
                          {/* Thumbnail nhỏ gọn */}
                          <div className="w-10 h-10 shrink-0 bg-paper-mat border border-hairline overflow-hidden flex items-center justify-center">
                            {item.thumbnailUrl ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.thumbnailUrl}
                                alt={item.title}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <GroupIcon className="w-4 h-4 text-bronze/70" />
                            )}
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-serif font-semibold text-sm text-ink truncate">
                                {item.title}
                              </span>
                              <span className="font-mono text-[10px] text-bronze shrink-0">
                                {item.period}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 mt-0.5">
                              <span className="text-xs text-ink-light truncate">
                                {item.subtitle ?? item.domainTitle}
                              </span>
                              <span className="font-mono text-[9px] uppercase tracking-wider text-ink-light/80 shrink-0">
                                {item.domainTitle}
                              </span>
                            </div>
                          </div>

                          {isActive ? (
                            <CornerDownLeft className="w-3.5 h-3.5 text-bronze shrink-0 hidden sm:block" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>

        {/* Chân hộp thoại hướng dẫn phím tắt */}
        <footer className="px-4 py-2 border-t border-hairline bg-paper-dark/45 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-ink-light">
          <div className="flex items-center gap-3">
            <span>↑ ↓ Chọn</span>
            <span>Enter Mở</span>
            <span>ESC Đóng</span>
          </div>
          <span>
            {query.trim()
              ? `${filteredGroups.flatList.length} kết quả`
              : `${items.length} mục đã lập chỉ mục`}
          </span>
        </footer>
      </div>
    </div>
  );
}
