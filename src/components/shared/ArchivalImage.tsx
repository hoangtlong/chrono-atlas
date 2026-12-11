"use client";

import { useState } from "react";
import { ImageIcon } from "lucide-react";

interface ArchivalImageProps {
  src?: string;
  alt: string;
  subtitle?: string;
  palette?: string[];
  className?: string;
  containerClassName?: string;
  loading?: "lazy" | "eager";
}

/**
 * Thành phần hiển thị ảnh lưu trữ dùng thẻ <img> chuẩn kèm referrerPolicy="no-referrer"
 * và fallback nghệ thuật từ mảng màu palette khi URL rỗng hoặc tải lỗi.
 */
export function ArchivalImage({
  src,
  alt,
  subtitle,
  palette = ["#9A7B4F", "#6E6A63"],
  className = "w-full h-full object-cover",
  containerClassName = "relative w-full h-full overflow-hidden bg-paper-dark flex items-center justify-center",
  loading = "lazy",
}: ArchivalImageProps) {
  const trimmedSrc = src?.trim() ?? "";
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const hasValidSrc = trimmedSrc.length > 0 && failedSrc !== trimmedSrc;
  const c1 = palette[0] || "#9A7B4F";
  const c2 = palette[1] || "#6E6A63";

  return (
    <div className={containerClassName}>
      {hasValidSrc ? (
        // eslint-disable-next-line @next/next/no-img-element -- Dùng <img> chuẩn với referrerPolicy="no-referrer" để tránh chặn hotlink từ Wikimedia và hỗ trợ nguồn ảnh mở rộng.
        <img
          src={trimmedSrc}
          alt={alt}
          loading={loading}
          referrerPolicy="no-referrer"
          className={className}
          onError={() => setFailedSrc(trimmedSrc)}
        />
      ) : (
        <div
          style={{
            background: `linear-gradient(135deg, ${c1}26 0%, ${c2}33 100%)`,
          }}
          className="absolute inset-0 flex flex-col items-center justify-center p-3 text-center"
        >
          <div
            className="w-8 h-8 rounded-full border border-ink/20 flex items-center justify-center mb-2 shrink-0"
            style={{ backgroundColor: `${c1}22` }}
          >
            <ImageIcon className="w-4 h-4" style={{ color: c1 }} />
          </div>
          <span className="font-serif font-semibold text-xs text-ink leading-snug line-clamp-2">
            {alt}
          </span>
          {subtitle ? (
            <span className="font-mono text-[9px] text-ink-light mt-0.5 line-clamp-1">
              {subtitle}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}
