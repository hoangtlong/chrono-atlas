import type { EditorialArticle } from "@/lib/schemas/timeline.schema";

/**
 * Chuyển đổi số nguyên dương sang chữ số La Mã (dùng cho chỉ báo tầng I, II, III...).
 */
export function toRoman(num: number): string {
  const romans: Array<[number, string]> = [
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let n = num;
  let result = "";
  for (const [val, sym] of romans) {
    while (n >= val) {
      result += sym;
      n -= val;
    }
  }
  return result || String(num);
}

/**
 * Đếm tổng số từ và ước lượng số phút đọc (~200 từ/phút) cho bài viết khảo cứu Tầng 3.
 */
export function getArticleReadingMetrics(article: EditorialArticle): {
  wordCount: number;
  minutes: number;
} {
  const parts = [
    article.lead,
    article.pullQuote?.text ?? "",
    article.pullQuote?.attribution ?? "",
    ...article.sections.flatMap((s) => [s.heading, s.content]),
  ];
  const wordCount = parts
    .join(" ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  return {
    wordCount,
    minutes: Math.max(1, Math.round(wordCount / 200)),
  };
}
