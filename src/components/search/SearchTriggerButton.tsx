"use client";

import { Search } from "lucide-react";
import { useCommandSearch } from "./CommandSearchContext";

interface SearchTriggerButtonProps {
  compact?: boolean;
}

export function SearchTriggerButton({
  compact = false,
}: SearchTriggerButtonProps) {
  const { openSearch } = useCommandSearch();

  return (
    <button
      type="button"
      onClick={openSearch}
      aria-label="Tìm kiếm nhanh (Ctrl+K)"
      title="Tìm kiếm nhanh (Ctrl+K / Cmd+K)"
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-hairline hover:border-bronze hover:text-bronze bg-paper text-xs font-mono text-ink-light transition-colors cursor-pointer shrink-0"
    >
      <Search className="w-3.5 h-3.5 text-bronze" />
      {!compact ? <span className="hidden sm:inline">Tìm kiếm</span> : null}
      <kbd className="hidden md:inline-block px-1.5 py-0.5 text-[9px] bg-paper-dark border border-hairline rounded text-ink-light">
        Ctrl K
      </kbd>
    </button>
  );
}
