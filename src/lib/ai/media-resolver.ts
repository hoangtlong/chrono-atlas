import type {
  Artifact,
  DomainAtlas,
  Media,
  TimelineNode,
} from "@/lib/schemas/timeline.schema";

const WIKIPEDIA_ENDPOINT = "https://en.wikipedia.org/w/api.php";
const WIKIMEDIA_ENDPOINT = "https://commons.wikimedia.org/w/api.php";
const MET_SEARCH_ENDPOINT =
  "https://collectionapi.metmuseum.org/public/collection/v1/search";
const MET_OBJECT_ENDPOINT =
  "https://collectionapi.metmuseum.org/public/collection/v1/objects";

const USER_AGENT =
  "ChronoAtlas/1.0 (https://chrono-atlas.local; archival-research-client)";
const REQUEST_TIMEOUT_MS = 8000;
const REQUEST_DELAY_MS = 260;
const MIN_IMAGE_WIDTH = 400;

export type MediaSourceTag = "wikipedia" | "wikimedia" | "met" | "none";

export interface MediaCandidate {
  url: string;
  thumbUrl: string;
  width: number;
  height: number;
  aspectRatio: number;
  title: string;
  source: string;
  sourceTag: Exclude<MediaSourceTag, "none">;
  license: string;
  wikipediaPageTitle?: string;
}

export interface MediaSearchOutcome {
  candidates: MediaCandidate[];
  sourceTag: MediaSourceTag;
  topWikipediaTitle?: string;
  usedSimplifiedQuery?: string;
  diagnostics: string[];
}

const searchCache = new Map<string, MediaSearchOutcome>();
let lastRequestTimestamp = 0;

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException("Tiến trình tìm ảnh đã bị hủy.", "AbortError");
  }
}

function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  throwIfAborted(signal);

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Tiến trình tìm ảnh đã bị hủy.", "AbortError"));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function politeFetch(
  url: string,
  sourceLabel: string,
  diagnostics: string[],
  signal?: AbortSignal,
): Promise<Response | null> {
  throwIfAborted(signal);

  const elapsed = Date.now() - lastRequestTimestamp;
  if (elapsed < REQUEST_DELAY_MS) {
    await abortableSleep(REQUEST_DELAY_MS - elapsed, signal);
  }
  lastRequestTimestamp = Date.now();

  const timeoutSignal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const combinedSignal = signal
    ? AbortSignal.any([signal, timeoutSignal])
    : timeoutSignal;

  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: combinedSignal,
    });

    if (!res.ok) {
      diagnostics.push(`${sourceLabel} HTTP ${res.status} (${res.statusText})`);
      return null;
    }

    return res;
  } catch (err) {
    if (signal?.aborted) {
      throw err;
    }
    const msg = err instanceof Error ? err.message : String(err);
    diagnostics.push(`${sourceLabel} request error: ${msg}`);
    return null;
  }
}

function stripHtml(raw?: string): string {
  if (!raw) return "";
  return raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function isSvgOrUnusableAsset(urlOrTitle: string): boolean {
  const lower = urlOrTitle.split("?")[0]?.toLowerCase() ?? "";
  if (
    lower.endsWith(".svg") ||
    lower.endsWith(".pdf") ||
    lower.endsWith(".djvu") ||
    lower.endsWith(".ogg") ||
    lower.endsWith(".ogv") ||
    lower.endsWith(".webm")
  ) {
    return true;
  }

  return (
    lower.includes("blank_map") ||
    lower.includes("location_map") ||
    lower.includes("locator_map") ||
    lower.includes("flag_of_") ||
    lower.includes("coat_of_arms") ||
    lower.includes("commons-logo") ||
    lower.includes("ambox_") ||
    lower.includes("question_book") ||
    lower.includes("wiki_letter") ||
    lower.includes("crystal_clear")
  );
}

/**
 * Chuẩn hóa tên tệp Wikimedia từ URL để khử trùng cùng một bức ảnh ở các kích thước thumb khác nhau.
 */
function extractCanonicalAssetKey(url: string): string {
  const withoutQuery = url.split("?")[0] ?? url;
  const thumbMatch = withoutQuery.match(/\/thumb\/[^/]+\/[^/]+\/([^/]+)\/\d+px-/);
  if (thumbMatch?.[1]) {
    return decodeURIComponent(thumbMatch[1]).toLowerCase();
  }
  const parts = withoutQuery.split("/");
  const last = parts[parts.length - 1] ?? withoutQuery;
  return decodeURIComponent(last).replace(/^\d+px-/, "").toLowerCase();
}

const GENERIC_FILLER_WORDS = new Set([
  "architecture",
  "architectural",
  "wood",
  "wooden",
  "timber",
  "painting",
  "style",
  "temple",
  "history",
  "historical",
  "traditional",
  "ancient",
  "art",
  "building",
  "period",
  "era",
  "museum",
  "artwork",
  "the",
  "of",
  "and",
  "in",
]);

function simplifyMediaQuery(query: string): string | null {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  if (tokens.length <= 1) return null;

  const filtered = tokens.filter(
    (token) =>
      !GENERIC_FILLER_WORDS.has(token.toLowerCase().replace(/[^a-z0-9]/g, "")),
  );

  if (
    filtered.length >= 1 &&
    filtered.join(" ").toLowerCase() !== query.trim().toLowerCase()
  ) {
    return filtered.slice(0, 3).join(" ");
  }

  if (tokens.length > 3) return tokens.slice(0, 3).join(" ");
  if (tokens.length > 2) return tokens.slice(0, 2).join(" ");
  return null;
}

interface WikipediaPageImage {
  source?: string;
  width?: number;
  height?: number;
}

interface WikipediaPage {
  pageid?: number;
  index?: number;
  title?: string;
  thumbnail?: WikipediaPageImage;
  original?: WikipediaPageImage;
}

interface WikipediaResponse {
  query?: {
    pages?: Record<string, WikipediaPage>;
  };
}

/**
 * Nguồn #1: English Wikipedia PageImages API (top 3 bài viết khớp nhất).
 */
async function searchWikipediaPageImages(
  query: string,
  maxArticles: number,
  diagnostics: string[],
  signal?: AbortSignal,
): Promise<{ candidates: MediaCandidate[]; topTitle?: string }> {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: query,
    gsrlimit: String(Math.min(Math.max(maxArticles, 3), 5)),
    prop: "pageimages|info",
    piprop: "thumbnail|original",
    pithumbsize: "1200",
    pilicense: "any",
    format: "json",
    origin: "*",
  });

  const res = await politeFetch(
    `${WIKIPEDIA_ENDPOINT}?${params.toString()}`,
    "Wikipedia",
    diagnostics,
    signal,
  );
  if (!res) return { candidates: [] };

  const data = (await res.json()) as WikipediaResponse;
  const pages = Object.values(data.query?.pages ?? {}).sort(
    (a, b) => (a.index ?? 999) - (b.index ?? 999),
  );

  const topTitle = pages[0]?.title;
  const candidates: MediaCandidate[] = [];

  for (const page of pages.slice(0, maxArticles)) {
    const thumb = page.thumbnail;
    const orig = page.original;
    const url = thumb?.source || orig?.source;
    if (!url) continue;

    if (
      isSvgOrUnusableAsset(url) ||
      (orig?.source && isSvgOrUnusableAsset(orig.source))
    ) {
      continue;
    }

    const width = thumb?.width ?? orig?.width ?? 0;
    const height = thumb?.height ?? orig?.height ?? 0;
    const origWidth = orig?.width ?? width;

    if (origWidth < MIN_IMAGE_WIDTH || width < MIN_IMAGE_WIDTH || height <= 0) {
      continue;
    }

    const aspectRatio = Number((width / height).toFixed(2));
    if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) continue;

    candidates.push({
      url,
      thumbUrl: thumb?.source || url,
      width,
      height,
      aspectRatio,
      title: page.title || query,
      source: "English Wikipedia",
      sourceTag: "wikipedia",
      license: "Wikipedia / Wikimedia Public Media",
      wikipediaPageTitle: page.title,
    });
  }

  return { candidates, topTitle };
}

interface WikimediaImageInfo {
  url?: string;
  thumburl?: string;
  width?: number;
  height?: number;
  thumbwidth?: number;
  thumbheight?: number;
  mime?: string;
  extmetadata?: {
    LicenseShortName?: { value?: string };
    ObjectName?: { value?: string };
  };
}

interface WikimediaPage {
  index?: number;
  title?: string;
  imageinfo?: WikimediaImageInfo[];
}

interface WikimediaResponse {
  query?: {
    pages?: Record<string, WikimediaPage>;
  };
}

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

function parseWikimediaImagePages(
  pages: WikimediaPage[],
  fallbackTitle: string,
  sourceName: string,
  sourceTag: "wikipedia" | "wikimedia",
): MediaCandidate[] {
  const candidates: MediaCandidate[] = [];

  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;

    const mime = info.mime ?? "";
    if (!ALLOWED_MIME_TYPES.has(mime)) continue;

    const origWidth = info.width ?? 0;
    const origHeight = info.height ?? 0;
    const thumbWidth = info.thumbwidth ?? origWidth;
    const thumbHeight = info.thumbheight ?? origHeight;

    if (origWidth < MIN_IMAGE_WIDTH || thumbWidth < MIN_IMAGE_WIDTH) {
      continue;
    }
    if (thumbHeight <= 0) continue;

    const resolvedUrl = info.thumburl || info.url;
    if (!resolvedUrl) continue;
    if (
      isSvgOrUnusableAsset(resolvedUrl) ||
      isSvgOrUnusableAsset(page.title ?? "")
    ) {
      continue;
    }

    const aspectRatio = Number((thumbWidth / thumbHeight).toFixed(2));
    if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) continue;

    const cleanTitle =
      stripHtml(info.extmetadata?.ObjectName?.value) ||
      (page.title ?? "").replace(/^File:/, "");
    const license =
      stripHtml(info.extmetadata?.LicenseShortName?.value) || "Public Domain";

    candidates.push({
      url: resolvedUrl,
      thumbUrl: info.thumburl || resolvedUrl,
      width: thumbWidth,
      height: thumbHeight,
      aspectRatio,
      title: cleanTitle || fallbackTitle,
      source: sourceName,
      sourceTag,
      license,
    });
  }

  return candidates;
}

/**
 * Nguồn #2: Wikimedia Commons API (namespace File: 6), hỗ trợ phân trang gsroffset.
 */
async function searchWikimediaCommons(
  query: string,
  limit: number,
  diagnostics: string[],
  offset = 0,
  signal?: AbortSignal,
): Promise<MediaCandidate[]> {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrnamespace: "6",
    gsrsearch: `${query} filetype:bitmap`,
    gsrlimit: String(Math.min(Math.max(limit, 12), 20)),
    gsroffset: String(offset),
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: "1200",
    format: "json",
    origin: "*",
  });

  const res = await politeFetch(
    `${WIKIMEDIA_ENDPOINT}?${params.toString()}`,
    "Wikimedia Commons",
    diagnostics,
    signal,
  );
  if (!res) return [];

  const data = (await res.json()) as WikimediaResponse;
  const pages = Object.values(data.query?.pages ?? {}).sort(
    (a, b) => (a.index ?? 999) - (b.index ?? 999),
  );

  return parseWikimediaImagePages(
    pages,
    query,
    "Wikimedia Commons",
    "wikimedia",
  );
}

/**
 * Lấy toàn bộ ảnh nhúng trực tiếp trong một bài viết English Wikipedia (prop=images)
 * để cấp thêm nhiều góc ảnh thực tế của cùng công trình/chủ đề khi cần khử trùng.
 */
async function fetchWikipediaArticleImages(
  articleTitle: string,
  diagnostics: string[],
  signal?: AbortSignal,
): Promise<MediaCandidate[]> {
  const params = new URLSearchParams({
    action: "query",
    titles: articleTitle,
    generator: "images",
    gimlimit: "20",
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: "1200",
    format: "json",
    origin: "*",
  });

  const res = await politeFetch(
    `${WIKIPEDIA_ENDPOINT}?${params.toString()}`,
    "Wikipedia Article Images",
    diagnostics,
    signal,
  );
  if (!res) return [];

  const data = (await res.json()) as WikimediaResponse;
  const pages = Object.values(data.query?.pages ?? {});
  return parseWikimediaImagePages(
    pages,
    articleTitle,
    "English Wikipedia (Article Gallery)",
    "wikipedia",
  );
}

interface MetSearchResponse {
  objectIDs?: number[] | null;
}

interface MetObjectResponse {
  title?: string;
  isPublicDomain?: boolean;
  primaryImage?: string;
  primaryImageSmall?: string;
}

/**
 * Nguồn #3: The Metropolitan Museum of Art Open Access API.
 */
async function searchMetMuseum(
  query: string,
  limit: number,
  diagnostics: string[],
  signal?: AbortSignal,
): Promise<MediaCandidate[]> {
  const searchUrl = `${MET_SEARCH_ENDPOINT}?hasImages=true&isPublicDomain=true&q=${encodeURIComponent(query)}`;
  const res = await politeFetch(searchUrl, "Met Museum", diagnostics, signal);
  if (!res) return [];

  const data = (await res.json()) as MetSearchResponse;
  const ids = (data.objectIDs ?? []).slice(0, limit);
  const candidates: MediaCandidate[] = [];

  for (const id of ids) {
    const objRes = await politeFetch(
      `${MET_OBJECT_ENDPOINT}/${id}`,
      "Met Museum Object",
      diagnostics,
      signal,
    );
    if (!objRes) continue;

    const obj = (await objRes.json()) as MetObjectResponse;
    if (!obj.isPublicDomain) continue;

    const imgUrl = obj.primaryImageSmall || obj.primaryImage;
    if (!imgUrl) continue;

    candidates.push({
      url: imgUrl,
      thumbUrl: obj.primaryImageSmall || imgUrl,
      width: 1000,
      height: 800,
      aspectRatio: 1.25,
      title: obj.title || query,
      source: "The Metropolitan Museum of Art",
      sourceTag: "met",
      license: "CC0 1.0 Public Domain",
    });
  }

  return candidates;
}

function deduplicateCandidates(list: MediaCandidate[]): MediaCandidate[] {
  const seenUrls = new Set<string>();
  const seenAssets = new Set<string>();
  const unique: MediaCandidate[] = [];

  for (const item of list) {
    const assetKey = extractCanonicalAssetKey(item.url);
    if (seenUrls.has(item.url) || seenAssets.has(assetKey)) {
      continue;
    }
    seenUrls.add(item.url);
    seenAssets.add(assetKey);
    unique.push(item);
  }

  return unique;
}

async function gatherMultiSourceCandidates(
  query: string,
  limit: number,
  diagnostics: string[],
  signal?: AbortSignal,
): Promise<{
  candidates: MediaCandidate[];
  sourceTag: MediaSourceTag;
  topWikipediaTitle?: string;
}> {
  // Gom Wikipedia PageImage (top 1 bài khớp nhất cho ảnh bìa) + Wikimedia Commons (12 ảnh chi tiết khớp truy vấn)
  // Tránh đưa bài Wikipedia #2/#3 lên trước vì dễ lệch sang công trình khác (vd: Yumedono -> Nippon Budokan).
  const wikiResult = await searchWikipediaPageImages(
    query,
    3,
    diagnostics,
    signal,
  );
  const commonsResult = await searchWikimediaCommons(
    query,
    Math.max(12, limit),
    diagnostics,
    0,
    signal,
  );

  const primaryWiki = wikiResult.candidates.slice(0, 1);
  const secondaryWiki = wikiResult.candidates.slice(1);

  let combined = deduplicateCandidates([
    ...primaryWiki,
    ...commonsResult,
    ...secondaryWiki,
  ]);

  if (combined.length < 3) {
    const metResult = await searchMetMuseum(
      query,
      Math.min(limit, 4),
      diagnostics,
      signal,
    );
    combined = deduplicateCandidates([...combined, ...metResult]);
  }

  const sliced = combined.slice(0, limit);
  const primarySource: MediaSourceTag = sliced[0]?.sourceTag ?? "none";

  return {
    candidates: sliced,
    sourceTag: primarySource,
    topWikipediaTitle: wikiResult.topTitle,
  };
}

/**
 * Tìm đa nguồn ứng viên (Wikipedia PageImages + Wikimedia Commons + The Met),
 * giữ ảnh Wikipedia ở đầu danh sách và khử trùng URL/tên tệp.
 */
export async function searchMediaWithDiagnostics(
  query: string,
  limit = 12,
  signal?: AbortSignal,
): Promise<MediaSearchOutcome> {
  throwIfAborted(signal);
  const normalized = query.trim();
  if (!normalized) {
    return { candidates: [], sourceTag: "none", diagnostics: ["Empty query"] };
  }

  const cacheKey = `${normalized.toLowerCase()}::${limit}`;
  const cached = searchCache.get(cacheKey);
  if (cached) return cached;

  const diagnostics: string[] = [];
  const primary = await gatherMultiSourceCandidates(
    normalized,
    limit,
    diagnostics,
    signal,
  );

  if (primary.candidates.length > 0) {
    const outcome: MediaSearchOutcome = {
      candidates: primary.candidates,
      sourceTag: primary.sourceTag,
      topWikipediaTitle: primary.topWikipediaTitle,
      diagnostics,
    };
    searchCache.set(cacheKey, outcome);
    return outcome;
  }

  // Fallback rút gọn truy vấn nếu chưa có kết quả
  const simplified = simplifyMediaQuery(normalized);
  if (simplified) {
    diagnostics.push(`Retry with simplified query: "${simplified}"`);
    const retry = await gatherMultiSourceCandidates(
      simplified,
      limit,
      diagnostics,
      signal,
    );
    const outcome: MediaSearchOutcome = {
      candidates: retry.candidates,
      sourceTag: retry.sourceTag,
      topWikipediaTitle: retry.topWikipediaTitle,
      usedSimplifiedQuery: simplified,
      diagnostics,
    };
    searchCache.set(cacheKey, outcome);
    return outcome;
  }

  const emptyOutcome: MediaSearchOutcome = {
    candidates: [],
    sourceTag: "none",
    diagnostics,
  };
  searchCache.set(cacheKey, emptyOutcome);
  return emptyOutcome;
}

/**
 * Tìm danh sách ứng viên ảnh thật Public Domain (dùng cho Local Studio & kiểm thử).
 */
export async function searchMediaCandidates(
  query: string,
  limit = 12,
): Promise<MediaCandidate[]> {
  const outcome = await searchMediaWithDiagnostics(query, limit);
  return outcome.candidates;
}

/**
 * Lấy ảnh phù hợp nhất cho một câu truy vấn, trả về null nếu không tìm thấy.
 */
export async function resolveMediaForQuery(
  query: string,
): Promise<MediaCandidate | null> {
  const outcome = await searchMediaWithDiagnostics(query, 8);
  return outcome.candidates[0] ?? null;
}

export interface MediaResolveStats {
  totalQueries: number;
  resolvedCount: number;
  fallbackCount: number;
  dedupedAlternatesCount: number;
  bySource: Record<MediaSourceTag, number>;
}

function pickFirstUnusedCandidate(
  candidates: MediaCandidate[],
  usedUrls: Set<string>,
  usedAssets: Set<string>,
): MediaCandidate | null {
  for (const cand of candidates) {
    const assetKey = extractCanonicalAssetKey(cand.url);
    if (!usedUrls.has(cand.url) && !usedAssets.has(assetKey)) {
      return cand;
    }
  }
  return null;
}

function markCandidateUsed(
  cand: MediaCandidate,
  usedUrls: Set<string>,
  usedAssets: Set<string>,
) {
  usedUrls.add(cand.url);
  usedAssets.add(extractCanonicalAssetKey(cand.url));
}

/**
 * Chọn ảnh chưa từng xuất hiện trong usedUrls cho một query.
 * Nếu toàn bộ ứng viên ban đầu đã dùng hết, tự động mở rộng sang ảnh trong bài Wikipedia (prop=images),
 * trang kế tiếp của Wikimedia Commons, hoặc từ khóa rút gọn.
 */
export interface ResolveAtlasMediaOptions {
  signal?: AbortSignal;
  initialUsedUrls?: Iterable<string>;
  initialUsedAssets?: Iterable<string>;
  onLog?: (msg: string) => void;
  onProgress?: (info: {
    current: number;
    total: number;
    message: string;
  }) => void;
}

interface ResolveRuntimeContext {
  usedUrls: Set<string>;
  usedAssets: Set<string>;
  stats: MediaResolveStats;
  plannedTotal: number;
  signal?: AbortSignal;
  onLog?: (msg: string) => void;
  onProgress?: (info: {
    current: number;
    total: number;
    message: string;
  }) => void;
}

function countPendingMediaQueries(nodes: TimelineNode[]): number {
  let count = 0;
  for (const node of nodes) {
    if (node.coverMedia?.imageSearchQuery?.trim()) count += 1;
    if (node.nodeType === "timeline") {
      count += countPendingMediaQueries(node.children);
      if (node.artifacts) {
        for (const art of node.artifacts) {
          if (art.media.imageSearchQuery?.trim()) count += 1;
        }
      }
    } else {
      for (const art of node.artifacts) {
        if (art.media.imageSearchQuery?.trim()) count += 1;
      }
    }
  }
  return count;
}

async function resolveUniqueCandidateForQuery(
  query: string,
  ctx: ResolveRuntimeContext,
): Promise<{
  candidate: MediaCandidate | null;
  usedAlternate: boolean;
  logLine: string;
}> {
  throwIfAborted(ctx.signal);

  const outcome = await searchMediaWithDiagnostics(query, 12, ctx.signal);
  // Ưu tiên chọn ảnh khớp trực tiếp (Wikipedia bài #1 hoặc Wikimedia Commons); chỉ lùi về bài #2/#3 sau cùng
  const preferredPool = outcome.candidates.filter(
    (c, idx) => idx === 0 || c.sourceTag === "wikimedia" || c.sourceTag === "met",
  );
  let picked = pickFirstUnusedCandidate(
    preferredPool,
    ctx.usedUrls,
    ctx.usedAssets,
  );
  let usedAlternate = false;

  // Mở rộng cấp 1: Lấy toàn bộ ảnh bên trong bài viết Wikipedia khớp nhất (prop=images)
  if (!picked && outcome.topWikipediaTitle) {
    const extraDiags: string[] = [];
    const galleryImages = await fetchWikipediaArticleImages(
      outcome.topWikipediaTitle,
      extraDiags,
      ctx.signal,
    );
    picked = pickFirstUnusedCandidate(galleryImages, ctx.usedUrls, ctx.usedAssets);
    if (picked) usedAlternate = true;
  }

  // Mở rộng cấp 2: Thử các bài Wikipedia liên quan (#2, #3) nếu Wikimedia và Gallery bài #1 đã hết
  if (!picked) {
    picked = pickFirstUnusedCandidate(
      outcome.candidates,
      ctx.usedUrls,
      ctx.usedAssets,
    );
    if (picked) usedAlternate = true;
  }

  // Mở rộng cấp 2b: Lấy trang kế tiếp trên Wikimedia Commons (offset=12)
  if (!picked) {
    const extraDiags: string[] = [];
    const page2Commons = await searchWikimediaCommons(
      query,
      12,
      extraDiags,
      12,
      ctx.signal,
    );
    picked = pickFirstUnusedCandidate(page2Commons, ctx.usedUrls, ctx.usedAssets);
    if (picked) usedAlternate = true;
  }

  // Mở rộng cấp 3: Thử truy vấn rút gọn nếu chưa trùng với query gốc
  if (!picked) {
    const simplified = simplifyMediaQuery(query);
    if (simplified) {
      const simplifiedOutcome = await searchMediaWithDiagnostics(
        simplified,
        12,
        ctx.signal,
      );
      picked = pickFirstUnusedCandidate(
        simplifiedOutcome.candidates,
        ctx.usedUrls,
        ctx.usedAssets,
      );
      if (picked) usedAlternate = true;
    }
  }

  if (picked) {
    if (outcome.candidates[0] && picked.url !== outcome.candidates[0].url) {
      usedAlternate = true;
    }
    markCandidateUsed(picked, ctx.usedUrls, ctx.usedAssets);
    if (usedAlternate) ctx.stats.dedupedAlternatesCount += 1;

    const altTag = usedAlternate ? " [dedup-alt]" : "";
    const logLine = `[Media: ${picked.sourceTag}${altTag}] "${query}" -> ${picked.width}x${picked.height} | ${picked.title}`;
    ctx.onLog?.(`  ${logLine}`);
    return { candidate: picked, usedAlternate, logLine };
  }

  const diagNote =
    outcome.diagnostics.length > 0
      ? ` | diag: ${outcome.diagnostics.join("; ")}`
      : "";
  const logLine = `[Media: none] "${query}" -> không còn ảnh mới chưa trùng (>=400px)${diagNote}`;
  ctx.onLog?.(`  ${logLine}`);
  return { candidate: null, usedAlternate: false, logLine };
}

async function resolveMediaObject(
  media: Media,
  ctx: ResolveRuntimeContext,
): Promise<{ media: Media; license?: string; source?: string }> {
  const query = media.imageSearchQuery?.trim();
  if (!query) {
    return { media };
  }

  ctx.stats.totalQueries += 1;
  const { candidate, logLine } = await resolveUniqueCandidateForQuery(query, ctx);

  if (!candidate) {
    ctx.stats.fallbackCount += 1;
    ctx.stats.bySource.none += 1;
    ctx.onProgress?.({
      current: ctx.stats.totalQueries,
      total: ctx.plannedTotal,
      message: logLine,
    });
    return {
      media: {
        ...media,
        url: "",
      },
    };
  }

  ctx.stats.resolvedCount += 1;
  ctx.stats.bySource[candidate.sourceTag] += 1;
  ctx.onProgress?.({
    current: ctx.stats.totalQueries,
    total: ctx.plannedTotal,
    message: logLine,
  });

  return {
    media: {
      ...media,
      url: candidate.url,
      aspectRatio: candidate.aspectRatio,
    },
    source: candidate.source,
    license: candidate.license,
  };
}

async function resolveArtifacts(
  artifacts: Artifact[],
  ctx: ResolveRuntimeContext,
): Promise<{ artifacts: Artifact[]; sources: Set<string> }> {
  const sources = new Set<string>();
  const resolved: Artifact[] = [];

  for (const artifact of artifacts) {
    const res = await resolveMediaObject(artifact.media, ctx);
    if (res.source) sources.add(res.source);
    resolved.push({
      ...artifact,
      media: res.media,
    });
  }

  return { artifacts: resolved, sources };
}

async function resolveNodeTree(
  nodes: TimelineNode[],
  ctx: ResolveRuntimeContext,
): Promise<TimelineNode[]> {
  const out: TimelineNode[] = [];

  for (const node of nodes) {
    throwIfAborted(ctx.signal);
    let coverMedia = node.coverMedia;
    const extraSources = new Set<string>();
    let detectedLicense = node.meta.license;

    if (coverMedia) {
      const res = await resolveMediaObject(coverMedia, ctx);
      coverMedia = res.media;
      if (res.source) extraSources.add(res.source);
      if (res.license && !detectedLicense) detectedLicense = res.license;
    }

    if (node.nodeType === "timeline") {
      const children = await resolveNodeTree(node.children, ctx);
      const artifactRes = node.artifacts
        ? await resolveArtifacts(node.artifacts, ctx)
        : undefined;
      artifactRes?.sources.forEach((s) => extraSources.add(s));

      const sourceSuffix =
        extraSources.size > 0 ? Array.from(extraSources).join(", ") : null;

      out.push({
        ...node,
        coverMedia,
        children,
        artifacts: artifactRes?.artifacts,
        meta: {
          ...node.meta,
          source: sourceSuffix
            ? `${node.meta.source} / ${sourceSuffix}`
            : node.meta.source,
          license: detectedLicense,
        },
      });
    } else {
      const artifactRes = await resolveArtifacts(node.artifacts, ctx);
      artifactRes.sources.forEach((s) => extraSources.add(s));

      const sourceSuffix =
        extraSources.size > 0 ? Array.from(extraSources).join(", ") : null;

      out.push({
        ...node,
        coverMedia,
        artifacts: artifactRes.artifacts,
        meta: {
          ...node.meta,
          source: sourceSuffix
            ? `${node.meta.source} / ${sourceSuffix}`
            : node.meta.source,
          license: detectedLicense,
        },
      });
    }
  }

  return out;
}

/**
 * Thu thập toàn bộ URL và tên tệp chuẩn hóa hiện có trong một DomainAtlas (hoặc JSON thô từ Studio)
 * để khởi tạo tập chống trùng trước khi tìm ảnh cho nhánh/tư liệu mới.
 */
export function collectExistingAtlasMedia(atlasLike: unknown): {
  usedUrls: Set<string>;
  usedAssets: Set<string>;
} {
  const usedUrls = new Set<string>();
  const usedAssets = new Set<string>();

  const recordUrl = (url: unknown) => {
    if (typeof url === "string") {
      const trimmed = url.trim();
      if (trimmed.length > 0) {
        usedUrls.add(trimmed);
        usedAssets.add(extractCanonicalAssetKey(trimmed));
      }
    }
  };

  const walkNodes = (nodes: unknown) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      const n = node as Record<string, unknown>;
      if (n.coverMedia && typeof n.coverMedia === "object") {
        recordUrl((n.coverMedia as Record<string, unknown>).url);
      }
      if (Array.isArray(n.artifacts)) {
        for (const art of n.artifacts) {
          if (art && typeof art === "object") {
            const media = (art as Record<string, unknown>).media;
            if (media && typeof media === "object") {
              recordUrl((media as Record<string, unknown>).url);
            }
          }
        }
      }
      if (Array.isArray(n.children)) {
        walkNodes(n.children);
      }
    }
  };

  if (atlasLike && typeof atlasLike === "object") {
    walkNodes((atlasLike as Record<string, unknown>).nodes);
  }

  return { usedUrls, usedAssets };
}

function createRuntimeContext(
  plannedTotal: number,
  opts: ResolveAtlasMediaOptions,
): ResolveRuntimeContext {
  const usedUrls = new Set<string>(opts.initialUsedUrls ?? []);
  const usedAssets = new Set<string>(opts.initialUsedAssets ?? []);

  for (const url of usedUrls) {
    usedAssets.add(extractCanonicalAssetKey(url));
  }

  return {
    usedUrls,
    usedAssets,
    plannedTotal,
    signal: opts.signal,
    onLog: opts.onLog,
    onProgress: opts.onProgress,
    stats: {
      totalQueries: 0,
      resolvedCount: 0,
      fallbackCount: 0,
      dedupedAlternatesCount: 0,
      bySource: {
        wikipedia: 0,
        wikimedia: 0,
        met: 0,
        none: 0,
      },
    },
  };
}

/**
 * Điền ảnh thật cho một danh sách TimelineNode mới (dùng cho Expand Thời kỳ / Cột mốc).
 */
export async function resolveNodesMedia(
  nodes: TimelineNode[],
  optionsOrOnLog?: ResolveAtlasMediaOptions | ((msg: string) => void),
): Promise<{
  nodes: TimelineNode[];
  stats: MediaResolveStats;
}> {
  const opts: ResolveAtlasMediaOptions =
    typeof optionsOrOnLog === "function"
      ? { onLog: optionsOrOnLog }
      : (optionsOrOnLog ?? {});

  throwIfAborted(opts.signal);
  const ctx = createRuntimeContext(countPendingMediaQueries(nodes), opts);
  const resolvedNodes = await resolveNodeTree(nodes, ctx);

  return {
    nodes: resolvedNodes,
    stats: ctx.stats,
  };
}

/**
 * Điền ảnh thật cho danh sách Artifact mới (dùng cho Expand Hiện vật).
 */
export async function resolveArtifactsMedia(
  artifacts: Artifact[],
  optionsOrOnLog?: ResolveAtlasMediaOptions | ((msg: string) => void),
): Promise<{
  artifacts: Artifact[];
  stats: MediaResolveStats;
}> {
  const opts: ResolveAtlasMediaOptions =
    typeof optionsOrOnLog === "function"
      ? { onLog: optionsOrOnLog }
      : (optionsOrOnLog ?? {});

  throwIfAborted(opts.signal);
  const planned = artifacts.filter((a) =>
    Boolean(a.media.imageSearchQuery?.trim()),
  ).length;
  const ctx = createRuntimeContext(planned, opts);
  const { artifacts: resolved } = await resolveArtifacts(artifacts, ctx);

  return {
    artifacts: resolved,
    stats: ctx.stats,
  };
}

/**
 * Điền URL ảnh thật và aspectRatio thật cho toàn bộ DomainAtlas từ imageSearchQuery,
 * có bộ lọc chống trùng URL toàn cục (usedUrls) trên toàn cây dữ liệu.
 */
export async function resolveAtlasMedia(
  atlas: DomainAtlas,
  optionsOrOnLog?: ResolveAtlasMediaOptions | ((msg: string) => void),
): Promise<{
  atlas: DomainAtlas;
  stats: MediaResolveStats;
}> {
  const opts: ResolveAtlasMediaOptions =
    typeof optionsOrOnLog === "function"
      ? { onLog: optionsOrOnLog }
      : (optionsOrOnLog ?? {});

  throwIfAborted(opts.signal);

  const ctx = createRuntimeContext(
    countPendingMediaQueries(atlas.nodes),
    opts,
  );
  const resolvedNodes = await resolveNodeTree(atlas.nodes, ctx);

  return {
    atlas: {
      ...atlas,
      nodes: resolvedNodes,
    },
    stats: ctx.stats,
  };
}
