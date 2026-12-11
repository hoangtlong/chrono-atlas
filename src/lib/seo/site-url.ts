/**
 * Trả về URL gốc của ứng dụng theo thứ tự ưu tiên cho môi trường Vercel & local:
 * NEXT_PUBLIC_SITE_URL -> VERCEL_URL -> http://localhost:3000.
 */
export function resolveSiteUrl(): URL {
  const rawUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim()
    ? process.env.NEXT_PUBLIC_SITE_URL.trim()
    : process.env.VERCEL_URL?.trim()
      ? `https://${process.env.VERCEL_URL.trim()}`
      : "http://localhost:3000";

  try {
    return new URL(rawUrl);
  } catch {
    return new URL("http://localhost:3000");
  }
}

export function getSiteBaseUrl(): string {
  return resolveSiteUrl().toString().replace(/\/+$/, "");
}
