"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import type { SearchIndexItem } from "@/lib/content/search-index";
import { CommandSearchModal } from "./CommandSearchModal";

interface CommandSearchContextValue {
  items: SearchIndexItem[];
  isOpen: boolean;
  openSearch: () => void;
  closeSearch: () => void;
  toggleSearch: () => void;
}

const CommandSearchContext = createContext<CommandSearchContextValue | null>(
  null,
);

export function CommandSearchProvider({
  items,
  children,
}: {
  items: SearchIndexItem[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [isOpen, setIsOpen] = useState(false);

  const isStudioRoute = Boolean(pathname?.startsWith("/studio"));

  const openSearch = useCallback(() => {
    if (isStudioRoute) return;
    setIsOpen(true);
  }, [isStudioRoute]);

  const closeSearch = useCallback(() => {
    setIsOpen(false);
  }, []);

  const toggleSearch = useCallback(() => {
    if (isStudioRoute) return;
    setIsOpen((prev) => !prev);
  }, [isStudioRoute]);

  useEffect(() => {
    if (isStudioRoute) {
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isStudioRoute]);

  const effectiveOpen = isOpen && !isStudioRoute;

  const value = useMemo<CommandSearchContextValue>(
    () => ({
      items,
      isOpen: effectiveOpen,
      openSearch,
      closeSearch,
      toggleSearch,
    }),
    [closeSearch, effectiveOpen, items, openSearch, toggleSearch],
  );

  return (
    <CommandSearchContext.Provider value={value}>
      {children}
      {effectiveOpen ? (
        <CommandSearchModal items={items} onClose={closeSearch} />
      ) : null}
    </CommandSearchContext.Provider>
  );
}

export function useCommandSearch() {
  const ctx = useContext(CommandSearchContext);
  if (!ctx) {
    throw new Error(
      "useCommandSearch phải được dùng bên trong CommandSearchProvider.",
    );
  }
  return ctx;
}
