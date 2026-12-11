"use client";

import type { RefObject } from "react";
import { ArrowUp, BookOpen } from "lucide-react";
import type { EditorialArticle as EditorialArticleData } from "@/lib/schemas/timeline.schema";
import { CopyLinkButton } from "@/components/shared/CopyLinkButton";
import { getArticleReadingMetrics } from "@/components/shared/format";

interface EditorialArticleProps {
  articleRef: RefObject<HTMLElement | null>;
  article: EditorialArticleData;
  title: string;
  period: string;
  role?: string;
  catalogCode?: string;
  onBackToTop: () => void;
}

function renderPullQuote(
  pullQuote: NonNullable<EditorialArticleData["pullQuote"]>,
) {
  return (
    <blockquote className="my-10 border-l-2 border-bronze pl-5 sm:pl-6 py-1.5">
      <p className="font-serif italic text-xl sm:text-[22px] text-ink leading-relaxed">
        &ldquo;{pullQuote.text}&rdquo;
      </p>
      {pullQuote.attribution ? (
        <footer className="mt-2.5 font-mono text-[11px] uppercase tracking-widest text-ink-light">
          — {pullQuote.attribution}
        </footer>
      ) : null}
    </blockquote>
  );
}

/**
 * Bài viết khảo cứu chuyên sâu (catalogue bảo tàng) hiển thị bên dưới lưới Moodboard Tầng 3.
 */
export function EditorialArticle({
  articleRef,
  article,
  title,
  period,
  role,
  catalogCode,
  onBackToTop,
}: EditorialArticleProps) {
  const { wordCount, minutes } = getArticleReadingMetrics(article);
  const showToc = article.sections.length >= 3;
  const quoteAfterFirstSection =
    Boolean(article.pullQuote) && article.sections.length >= 2;

  return (
    <section
      ref={articleRef}
      className="scroll-mt-24 border-t border-hairline bg-paper text-ink"
    >
      <article className="max-w-2xl mx-auto px-5 sm:px-8 pt-14 pb-24">
        {/* Ký hiệu chương & Tiêu đề bài khảo cứu */}
        <header className="text-center space-y-3 pb-10 border-b border-hairline">
          <div className="inline-flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.22em] text-bronze">
            <span>§</span>
            <span>{catalogCode ?? "ARCHIVAL MONOGRAPH"}</span>
            <span>·</span>
            <span>
              {minutes} phút đọc ({wordCount} từ)
            </span>
          </div>

          <h2 className="font-serif text-3xl sm:text-4xl font-bold text-ink tracking-tight leading-tight">
            {title}
          </h2>

          <p className="font-mono text-xs text-ink-light">
            {period}
            {role ? ` — ${role}` : ""}
          </p>

          <div className="pt-2 flex justify-center">
            <CopyLinkButton label="Sao chép liên kết bài viết" />
          </div>
        </header>

        {/* Mục lục neo nhanh khi có từ 3 mục trở lên */}
        {showToc ? (
          <nav
            aria-label="Mục lục bài viết"
            className="my-8 bg-paper-dark/50 border border-hairline px-5 py-4"
          >
            <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-bronze mb-2.5">
              <BookOpen className="w-3.5 h-3.5" />
              <span>Nội dung chuyên khảo</span>
            </div>
            <ol className="space-y-1.5">
              {article.sections.map((section, idx) => (
                <li key={idx}>
                  <button
                    type="button"
                    onClick={() =>
                      document
                        .getElementById(`article-section-${idx}`)
                        ?.scrollIntoView({ behavior: "smooth", block: "start" })
                    }
                    className="text-left text-xs sm:text-sm text-ink-light hover:text-bronze transition-colors flex items-baseline gap-2.5 cursor-pointer"
                  >
                    <span className="font-mono text-[11px] text-bronze shrink-0">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <span className="font-serif font-medium text-ink hover:text-bronze">
                      {section.heading}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </nav>
        ) : null}

        {/* Đoạn dẫn nhập (Lead / Sapô) với drop-cap bảo toàn dấu tiếng Việt */}
        <p className="mt-9 mb-10 font-serif text-lg sm:text-[19px] text-ink leading-[1.8] first-letter:float-left first-letter:font-serif first-letter:text-5xl first-letter:font-bold first-letter:leading-[1.12] first-letter:pt-1 first-letter:pr-3 first-letter:pb-0.5 first-letter:text-bronze">
          {article.lead}
        </p>

        {/* Pull quote đặt sau Lead nếu chỉ có 1 mục */}
        {article.pullQuote && !quoteAfterFirstSection
          ? renderPullQuote(article.pullQuote)
          : null}

        {/* Các mục phân tích chuyên sâu */}
        <div className="space-y-10">
          {article.sections.map((section, idx) => {
            const paragraphs = section.content
              .split(/\n{2,}/)
              .map((p) => p.trim())
              .filter(Boolean);

            return (
              <div key={idx}>
                <div
                  id={`article-section-${idx}`}
                  className="scroll-mt-24 pt-2"
                >
                  <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-bronze mb-1.5">
                    Phần {String(idx + 1).padStart(2, "0")}
                  </div>
                  <h3 className="font-serif text-2xl font-bold text-ink leading-snug mb-4">
                    {section.heading}
                  </h3>
                  <div className="space-y-5 text-[16px] sm:text-[17px] leading-[1.8] sm:leading-[1.85] text-ink/90">
                    {paragraphs.map((paragraph, pIdx) => (
                      <p key={pIdx} className="whitespace-pre-line">
                        {paragraph}
                      </p>
                    ))}
                  </div>
                </div>

                {idx === 0 && article.pullQuote && quoteAfterFirstSection
                  ? renderPullQuote(article.pullQuote)
                  : null}
              </div>
            );
          })}
        </div>

        {/* Chân bài: nút quay lại bảng tư liệu Moodboard */}
        <footer className="mt-16 pt-8 border-t border-hairline flex flex-col sm:flex-row items-center justify-between gap-4">
          <span className="font-mono text-[10px] uppercase tracking-widest text-ink-light">
            Hết chuyên khảo · {catalogCode ?? title}
          </span>
          <button
            type="button"
            onClick={onBackToTop}
            className="px-4 py-2 border border-ink/25 hover:border-bronze hover:text-bronze bg-paper text-xs font-mono uppercase tracking-wider inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <ArrowUp className="w-3.5 h-3.5" />
            <span>Trở lại bảng tư liệu</span>
          </button>
        </footer>
      </article>
    </section>
  );
}
