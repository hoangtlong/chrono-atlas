"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Link2 } from "lucide-react";

interface CopyLinkButtonProps {
  compact?: boolean;
  label?: string;
  className?: string;
}

export function CopyLinkButton({
  compact = false,
  label = "Sao chép liên kết",
  className = "",
}: CopyLinkButtonProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const handleCopy = useCallback(async () => {
    if (typeof window === "undefined") return;
    const url = window.location.href;

    let succeeded = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        succeeded = true;
      }
    } catch {
      succeeded = false;
    }

    if (!succeeded) {
      try {
        const textarea = document.createElement("textarea");
        textarea.value = url;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        succeeded = document.execCommand("copy");
        document.body.removeChild(textarea);
      } catch {
        succeeded = false;
      }
    }

    if (succeeded) {
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setCopied(false);
      }, 2000);
    }
  }, []);

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={copied ? "Đã sao chép liên kết" : label}
      aria-label={copied ? "Đã sao chép liên kết" : label}
      className={`inline-flex items-center gap-1.5 rounded-full border transition-colors cursor-pointer shrink-0 font-mono ${
        copied
          ? "border-bronze bg-bronze/15 text-bronze"
          : "border-hairline hover:border-bronze hover:text-bronze bg-paper text-ink-light"
      } ${
        compact ? "px-2.5 py-1 text-[11px]" : "px-3 py-1.5 text-xs"
      } ${className}`}
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-bronze" />
      ) : (
        <Link2 className="w-3.5 h-3.5" />
      )}
      <span className={compact ? "hidden md:inline" : ""}>
        {copied ? "Đã sao chép" : label}
      </span>
    </button>
  );
}
