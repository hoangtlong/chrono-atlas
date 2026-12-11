"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, Search, X } from "lucide-react";
import type { MediaCandidate } from "@/lib/ai/media-resolver";

interface MediaPickerModalProps {
  open: boolean;
  initialQuery: string;
  onClose: () => void;
  onSelect: (candidate: MediaCandidate, queryUsed: string) => void;
}

/**
 * Hộp thoại tìm kiếm và chọn lại ảnh thật từ Wikimedia Commons / The Met Museum.
 */
export function MediaPickerModal({
  open,
  initialQuery,
  onClose,
  onSelect,
}: MediaPickerModalProps) {
  const [query, setQuery] = useState(initialQuery);
  const [loading, setLoading] = useState(Boolean(initialQuery.trim()));
  const [candidates, setCandidates] = useState<MediaCandidate[]>([]);
  const [error, setError] = useState<string | null>(null);

  const runSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/studio/media?q=${encodeURIComponent(trimmed)}`,
      );
      const data = (await res.json()) as {
        candidates?: MediaCandidate[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Tìm kiếm thất bại.");
      }
      setCandidates(data.candidates ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Lỗi kết nối.");
      setCandidates([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || !initialQuery.trim()) return;

    let cancelled = false;
    fetch(`/api/studio/media?q=${encodeURIComponent(initialQuery.trim())}`)
      .then(async (res) => {
        const data = (await res.json()) as {
          candidates?: MediaCandidate[];
          error?: string;
        };
        if (!res.ok) {
          throw new Error(data.error ?? "Tìm kiếm thất bại.");
        }
        if (!cancelled) {
          setCandidates(data.candidates ?? []);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Lỗi kết nối.");
          setCandidates([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, initialQuery]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/75 backdrop-blur-sm">
      <div className="bg-paper border border-hairline shadow-2xl max-w-4xl w-full max-h-[85vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-hairline flex items-center justify-between gap-3">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-widest text-bronze">
              Public Domain Media Search
            </div>
            <h3 className="font-serif text-xl font-bold text-ink">
              Tìm ảnh từ Wikimedia Commons &amp; The Met
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-full border border-hairline flex items-center justify-center hover:bg-bronze hover:text-paper transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query);
          }}
          className="px-5 py-3 border-b border-hairline bg-paper-dark/40 flex gap-2"
        >
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Nhập từ khóa tiếng Anh (vd: Horyuji pagoda Nara Japan)..."
            className="flex-1 bg-paper border border-hairline px-3 py-2 text-sm text-ink focus:outline-none focus:border-bronze"
          />
          <button
            type="submit"
            disabled={loading}
            className="px-4 py-2 bg-ink text-paper hover:bg-bronze text-xs font-mono uppercase tracking-wider flex items-center gap-2 transition-colors disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>Tìm ảnh</span>
          </button>
        </form>

        <div className="p-5 overflow-y-auto custom-scroll flex-1">
          {error ? (
            <div className="p-3 bg-red-50 border border-red-200 text-red-800 text-xs font-mono">
              {error}
            </div>
          ) : null}

          {loading ? (
            <div className="py-16 flex flex-col items-center justify-center text-ink-light gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-bronze" />
              <span className="font-mono text-xs">
                Đang truy vấn Wikimedia Commons &amp; The Met...
              </span>
            </div>
          ) : candidates.length === 0 ? (
            <div className="py-16 text-center text-sm text-ink-light">
              Chưa có kết quả phù hợp (&gt;= 400px). Hãy thử từ khóa tiếng Anh cụ
              thể hơn.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {candidates.map((cand, idx) => (
                <button
                  key={`${cand.url}-${idx}`}
                  type="button"
                  onClick={() => onSelect(cand, query)}
                  className="group text-left bg-paper border border-hairline hover:border-bronze transition-all overflow-hidden flex flex-col cursor-pointer"
                >
                  <div className="h-44 w-full bg-paper-dark overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element -- Preview ảnh ứng viên ngoài với referrerPolicy="no-referrer" */}
                    <img
                      src={cand.thumbUrl}
                      alt={cand.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  </div>
                  <div className="p-3 space-y-1.5">
                    <div className="font-serif text-sm font-semibold text-ink line-clamp-1">
                      {cand.title}
                    </div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-ink-light">
                      <span>
                        {cand.width}×{cand.height} · AR {cand.aspectRatio}
                      </span>
                      <span className="text-bronze">{cand.source}</span>
                    </div>
                    <div className="font-mono text-[9px] text-ink-light/80 truncate">
                      {cand.license}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
