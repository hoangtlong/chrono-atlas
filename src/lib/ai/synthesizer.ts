import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { toAsciiKebabSlug } from "@/lib/content/tree-utils";
import {
  ArtifactSchema,
  DomainAtlasSchema,
  EditorialArticleSchema,
  MosaicLayoutPresetSchema,
  TimelineNodeSchema,
  type Artifact,
  type DomainAtlas,
  type EditorialArticle,
  type Media,
  type MoodboardLeafNode,
  type TimelineBranchNode,
  type TimelineNode,
} from "@/lib/schemas/timeline.schema";
import {
  collectExistingAtlasMedia,
  resolveArtifactsMedia,
  resolveAtlasMedia,
  resolveNodesMedia,
  type MediaResolveStats,
} from "./media-resolver";

export { toAsciiKebabSlug };

const DEFAULT_FALLBACK_MODELS = [
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite",
] as const;
const RETRY_DELAYS_MS = [2000, 5000, 10000, 20000] as const;
const BEAT2_DELAY_MS = 1500;
const DEFAULT_PALETTE = ["#9A7B4F", "#6E6A63"];
const DEFAULT_MAX_TOTAL_MILESTONES = 22;

const AiMediaSchema = z.object({
  alt: z.string(),
  aspectRatio: z.number(),
  visualWeight: z.number(),
  palette: z.array(z.string()),
  imageSearchQuery: z.string(),
});

const AiMilestoneSkeletonSchema = z.object({
  slug: z.string(),
  title: z.string(),
  subtitle: z.string(),
  role: z.string(),
  period: z.string(),
  summary: z.string(),
  importance: z.number(),
  layoutPreset: MosaicLayoutPresetSchema,
  catalogCode: z.string(),
  coverMedia: AiMediaSchema,
  tags: z.array(z.string()),
});

const AiEraSkeletonSchema = z.object({
  slug: z.string(),
  title: z.string(),
  subtitle: z.string(),
  period: z.string(),
  summary: z.string(),
  importance: z.number(),
  coverMedia: AiMediaSchema,
  tags: z.array(z.string()),
  milestones: z.array(AiMilestoneSkeletonSchema),
});

const AiSkeletonSchema = z.object({
  title: z.string(),
  subtitle: z.string(),
  description: z.string(),
  tags: z.array(z.string()),
  eras: z.array(AiEraSkeletonSchema),
});

const AiExpandErasSchema = z.object({
  eras: z.array(AiEraSkeletonSchema),
});

const AiExpandMilestonesSchema = z.object({
  milestones: z.array(AiMilestoneSkeletonSchema),
});

const AiArtifactItemSchema = z.object({
  title: z.string(),
  subtitle: z.string(),
  period: z.string(),
  summary: z.string(),
  media: AiMediaSchema,
  attributes: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
    }),
  ),
});

const AiEditorialArticleSchema = z.object({
  lead: z.string(),
  pullQuote: z
    .object({
      text: z.string(),
      attribution: z.string(),
    })
    .optional(),
  sections: z.array(
    z.object({
      heading: z.string(),
      content: z.string(),
    }),
  ),
});

const AiMilestoneArtifactsSchema = z.object({
  artifacts: z.array(AiArtifactItemSchema),
});

const AiMilestoneArtifactsWithArticleSchema = z.object({
  artifacts: z.array(AiArtifactItemSchema),
  article: AiEditorialArticleSchema.optional(),
});

export type SynthesizeMode = "adaptive" | "fixed";
export type ExpandTargetType = "domain" | "timeline" | "moodboard" | "article";

export type SynthesizeStage =
  | "outline"
  | "artifacts"
  | "media"
  | "validate"
  | "done"
  | "error";

export interface SynthesizeProgressSummary {
  domain: string;
  title: string;
  erasCount: number;
  milestonesCount: number;
  artifactsCount: number;
  resolvedImages: number;
  totalImages: number;
}

export interface ExpandDonePayload {
  targetType: ExpandTargetType;
  targetNodeId?: string;
  newNodes?: TimelineNode[];
  newArtifacts?: Artifact[];
  newArticle?: EditorialArticle;
  resolvedImages: number;
  totalImages: number;
}

export interface SynthesizeProgressEvent {
  stage: SynthesizeStage;
  message: string;
  current?: number;
  total?: number;
  percent?: number;
  summary?: SynthesizeProgressSummary;
  expandResult?: ExpandDonePayload;
}

export interface SynthesizeOptions {
  domain: string;
  topic: string;
  mode?: SynthesizeMode;
  maxTotalMilestones?: number;
  lang?: string;
  model?: string;
  fallbackModels?: string[];
  erasCount?: number;
  milestonesPerEra?: number;
  artifactsPerMilestone?: number;
  apiKey?: string;
  signal?: AbortSignal;
  onProgress?: (event: SynthesizeProgressEvent) => void;
}

export interface SynthesizeResult {
  atlas: DomainAtlas;
  mediaStats: MediaResolveStats;
}

export interface ExpandOptions {
  domain: string;
  currentAtlas: unknown;
  targetType: ExpandTargetType;
  targetNodeId?: string;
  count?: number;
  hint?: string;
  lang?: string;
  model?: string;
  fallbackModels?: string[];
  apiKey?: string;
  signal?: AbortSignal;
  onProgress?: (event: SynthesizeProgressEvent) => void;
}

export interface ExpandResult {
  targetType: ExpandTargetType;
  targetNodeId?: string;
  newNodes?: TimelineNode[];
  newArtifacts?: Artifact[];
  newArticle?: EditorialArticle;
  mediaStats: MediaResolveStats;
}

function getDefaultModel(explicit?: string): string {
  return explicit || process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
}

function buildModelsList(primaryModel: string, fallbackModels?: string[]) {
  const fallbackList = fallbackModels ?? [...DEFAULT_FALLBACK_MODELS];
  return Array.from(new Set([primaryModel, ...fallbackList].filter(Boolean)));
}

function getOutputLangNote(lang: string): string {
  return lang === "vi"
    ? "Tiếng Việt học thuật giàu hình ảnh, văn phong giám tuyển bảo tàng chuẩn mực"
    : lang;
}

const STRIPPED_SCHEMA_KEYS = new Set([
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "pattern",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "format",
  "uniqueItems",
  "$schema",
  "additionalProperties",
  "description",
]);

function sanitizeJsonSchemaNode(node: unknown, parentKey?: string): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => sanitizeJsonSchemaNode(item));
  }
  if (!node || typeof node !== "object") {
    return node;
  }

  const result: Record<string, unknown> = {};
  const isPropertiesMap = parentKey === "properties";

  for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
    // Bên trong "properties", key chính là tên trường dữ liệu (vd: "description") nên phải giữ nguyên
    if (!isPropertiesMap && STRIPPED_SCHEMA_KEYS.has(key)) {
      continue;
    }
    result[key] = sanitizeJsonSchemaNode(value, key);
  }
  return result;
}

/**
 * Chuyển Zod schema sang JSON Schema tối giản cho Gemini Structured Output,
 * loại bỏ toàn bộ từ khóa ràng buộc gây nổ trạng thái (too many states for serving).
 */
function toGeminiSafeJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const rawSchema = z.toJSONSchema(schema) as Record<string, unknown>;
  return sanitizeJsonSchemaNode(rawSchema) as Record<string, unknown>;
}

function clampInt1To5(value: unknown, fallback = 3): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(5, Math.max(1, Math.round(value)));
}

function makeUniqueValue(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let counter = 2;
  while (used.has(`${base}-${counter}`)) {
    counter += 1;
  }
  const unique = `${base}-${counter}`;
  used.add(unique);
  return unique;
}

function sanitizePalette(raw?: string[]): string[] {
  const valid = (raw ?? [])
    .map((c) => c.trim())
    .filter((c) => /^#[0-9A-Fa-f]{6}$/.test(c));
  if (valid.length >= 2) return valid.slice(0, 2);
  if (valid.length === 1) return [valid[0], DEFAULT_PALETTE[1]];
  return [...DEFAULT_PALETTE];
}

function sanitizeTags(raw: string[], fallbackTag = "chrono-atlas"): string[] {
  const cleaned = raw
    .map((t) => toAsciiKebabSlug(t, ""))
    .filter((t) => t.length > 0)
    .slice(0, 5);
  return cleaned.length > 0 ? cleaned : [fallbackTag];
}

function toDraftMedia(
  raw: z.infer<typeof AiMediaSchema>,
  fallbackTitle = "Archival plate",
): Media {
  return {
    url: "",
    alt: raw.alt.trim() || fallbackTitle,
    aspectRatio:
      Number.isFinite(raw.aspectRatio) && raw.aspectRatio > 0
        ? Number(raw.aspectRatio.toFixed(2))
        : 1.33,
    visualWeight: clampInt1To5(raw.visualWeight, 3),
    palette: sanitizePalette(raw.palette),
    imageSearchQuery: raw.imageSearchQuery.trim() || fallbackTitle,
  };
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) {
    throw new DOMException("Tiến trình tổng hợp AI đã bị hủy.", "AbortError");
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
      reject(new DOMException("Tiến trình tổng hợp AI đã bị hủy.", "AbortError"));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function classifyGeminiError(err: unknown): {
  retryable: boolean;
  shouldFallbackImmediately: boolean;
  label: string;
} {
  const anyErr = err as { status?: number; code?: string | number; message?: string };
  const status = typeof anyErr?.status === "number" ? anyErr.status : undefined;
  const message =
    err instanceof Error ? err.message : String(err ?? "Unknown error");
  const lower = message.toLowerCase();

  if (
    status === 404 ||
    lower.includes("404") ||
    lower.includes("not_found") ||
    lower.includes("is not found")
  ) {
    return {
      retryable: false,
      shouldFallbackImmediately: true,
      label: "404 NOT_FOUND",
    };
  }

  if (
    status === 503 ||
    lower.includes("503") ||
    lower.includes("unavailable") ||
    lower.includes("high demand") ||
    lower.includes("overloaded")
  ) {
    return {
      retryable: true,
      shouldFallbackImmediately: false,
      label: "503 UNAVAILABLE",
    };
  }

  if (
    status === 429 ||
    lower.includes("429") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate limit") ||
    lower.includes("quota")
  ) {
    return {
      retryable: true,
      shouldFallbackImmediately: false,
      label: "429 RATE_LIMIT",
    };
  }

  if (
    lower.includes("fetch failed") ||
    lower.includes("econnreset") ||
    lower.includes("etimedout") ||
    lower.includes("enotfound") ||
    lower.includes("socket hang up") ||
    lower.includes("network") ||
    lower.includes("timeout")
  ) {
    return {
      retryable: true,
      shouldFallbackImmediately: false,
      label: "NETWORK_ERROR",
    };
  }

  return {
    retryable: false,
    shouldFallbackImmediately: false,
    label: status ? `HTTP ${status}` : "API_ERROR",
  };
}

async function callGenerateWithRetryAndFallback<T>(
  ai: GoogleGenAI,
  modelsToTry: string[],
  prompt: string,
  zodSchema: z.ZodType<T>,
  emitInfo: (message: string) => void,
  signal?: AbortSignal,
): Promise<T> {
  const jsonSchema = toGeminiSafeJsonSchema(zodSchema);
  let lastError: unknown;

  for (let modelIdx = 0; modelIdx < modelsToTry.length; modelIdx++) {
    const currentModel = modelsToTry[modelIdx];
    const hasNextModel = modelIdx < modelsToTry.length - 1;

    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      throwIfAborted(signal);

      try {
        const response = await ai.models.generateContent({
          model: currentModel,
          contents: prompt,
          config: {
            responseMimeType: "application/json",
            responseJsonSchema: jsonSchema,
            temperature: 0.7,
            maxOutputTokens: 8192,
            abortSignal: signal,
          },
        });

        const text = response.text;
        if (!text) {
          throw new Error("Gemini API trả về nội dung rỗng.");
        }

        const parsedJson = JSON.parse(text) as unknown;
        return zodSchema.parse(parsedJson);
      } catch (err) {
        if (signal?.aborted) {
          throw err;
        }
        lastError = err;
        const info = classifyGeminiError(err);

        if (info.retryable && attempt < RETRY_DELAYS_MS.length) {
          const waitMs = RETRY_DELAYS_MS[attempt];
          const retryNum = attempt + 1;
          emitInfo(
            `[Retry ${retryNum}/${RETRY_DELAYS_MS.length}] Model "${currentModel}" gặp ${info.label}. Đang chờ ${waitMs / 1000}s để thử lại...`,
          );
          await abortableSleep(waitMs, signal);
          continue;
        }

        if ((info.retryable || info.shouldFallbackImmediately) && hasNextModel) {
          const nextModel = modelsToTry[modelIdx + 1];
          emitInfo(
            `[Fallback] Model "${currentModel}" không khả dụng (${info.label}). Chuyển sang model dự phòng "${nextModel}"...`,
          );
          break;
        }

        throw err;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error("Không thể gọi Gemini API với tất cả các model.");
}

/**
 * Cắt gọn an toàn nếu AI ở chế độ adaptive lỡ sinh vượt quá trần maxTotalMilestones,
 * ưu tiên giữ lại các cột mốc có importance cao nhất và giữ tối thiểu 2 mốc mỗi thời kỳ.
 */
function trimMilestonesToMax<
  T extends { milestones: Array<{ importance: number }> },
>(eras: T[], maxTotalMilestones: number): T[] {
  const cloned = eras.map((era) => ({
    ...era,
    milestones: [...era.milestones],
  }));

  let total = cloned.reduce((sum, e) => sum + e.milestones.length, 0);

  while (total > maxTotalMilestones) {
    let widestEraIdx = -1;
    let widestCount = 2;

    for (let i = 0; i < cloned.length; i++) {
      if (cloned[i].milestones.length > widestCount) {
        widestCount = cloned[i].milestones.length;
        widestEraIdx = i;
      }
    }

    if (widestEraIdx === -1) break;

    const targetMilestones = cloned[widestEraIdx].milestones;
    let lowestIdx = targetMilestones.length - 1;
    let lowestImportance = targetMilestones[lowestIdx].importance;

    for (let j = targetMilestones.length - 2; j >= 0; j--) {
      if (targetMilestones[j].importance < lowestImportance) {
        lowestImportance = targetMilestones[j].importance;
        lowestIdx = j;
      }
    }

    targetMilestones.splice(lowestIdx, 1);
    total -= 1;
  }

  return cloned;
}

type EraSkeleton = z.infer<typeof AiEraSkeletonSchema>;
type MilestoneSkeleton = z.infer<typeof AiMilestoneSkeletonSchema>;

interface NormalizedMilestone extends MilestoneSkeleton {
  id: string;
}

interface NormalizedEra extends Omit<EraSkeleton, "milestones"> {
  id: string;
  milestones: NormalizedMilestone[];
}

function normalizeEditorialArticle(
  raw: z.infer<typeof AiEditorialArticleSchema> | undefined,
): EditorialArticle | undefined {
  if (!raw) return undefined;

  const lead = raw.lead.trim();
  const sections = raw.sections
    .map((sec) => ({
      heading: sec.heading.trim(),
      content: sec.content
        .replace(/\r\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim(),
    }))
    .filter((sec) => sec.heading.length > 0 && sec.content.length > 0);

  if (!lead || sections.length === 0) {
    return undefined;
  }

  const quoteText = raw.pullQuote?.text?.trim() ?? "";
  const quoteAttribution = raw.pullQuote?.attribution?.trim() ?? "";

  const candidate: EditorialArticle = {
    lead,
    sections,
    ...(quoteText
      ? {
          pullQuote: {
            text: quoteText,
            ...(quoteAttribution ? { attribution: quoteAttribution } : {}),
          },
        }
      : {}),
  };

  const parsed = EditorialArticleSchema.safeParse(candidate);
  return parsed.success ? parsed.data : undefined;
}

function normalizeEraSkeletons(
  eras: EraSkeleton[],
  usedEraSlugs: Set<string>,
  usedNodeIds: Set<string>,
): NormalizedEra[] {
  return eras
    .filter((era) => era.title.trim().length > 0 && era.milestones.length > 0)
    .map((era, eraIdx) => {
      const eraTitle = era.title.trim();
      const eraSlug = makeUniqueValue(
        toAsciiKebabSlug(era.slug || eraTitle, `era-${eraIdx + 1}`),
        usedEraSlugs,
      );
      const eraId = makeUniqueValue(eraSlug, usedNodeIds);
      const usedMilestoneSlugs = new Set<string>();

      const validMilestones = era.milestones.filter(
        (m) => m.title.trim().length > 0,
      );

      const normalizedMilestones = validMilestones.map((m, mIdx) => {
        const mTitle = m.title.trim();
        const mSlug = makeUniqueValue(
          toAsciiKebabSlug(m.slug || mTitle, `milestone-${mIdx + 1}`),
          usedMilestoneSlugs,
        );
        const mId = makeUniqueValue(mSlug, usedNodeIds);

        return {
          ...m,
          id: mId,
          slug: mSlug,
          title: mTitle,
          subtitle: m.subtitle.trim() || mTitle,
          role: m.role.trim() || "Cột mốc lịch sử",
          period: m.period.trim() || era.period.trim() || "Đang cập nhật",
          summary: m.summary.trim() || m.subtitle.trim() || mTitle,
          importance: clampInt1To5(m.importance, 4),
          catalogCode:
            m.catalogCode.trim() ||
            `ARC-${String(eraIdx + 1).padStart(2, "0")}-${String(mIdx + 1).padStart(2, "0")}`,
          tags: sanitizeTags(m.tags, mSlug),
        };
      });

      return {
        ...era,
        id: eraId,
        slug: eraSlug,
        title: eraTitle,
        subtitle: era.subtitle.trim() || eraTitle,
        period: era.period.trim() || "Đang cập nhật",
        summary: era.summary.trim() || era.subtitle.trim() || eraTitle,
        importance: clampInt1To5(era.importance, 4),
        tags: sanitizeTags(era.tags, eraSlug),
        milestones: normalizedMilestones,
      };
    })
    .filter((era) => era.milestones.length > 0);
}

async function generateArtifactsForMilestone(params: {
  ai: GoogleGenAI;
  modelsToTry: string[];
  topicLabel: string;
  domainSlug: string;
  eraTitle: string;
  eraPeriod: string;
  eraSummary: string;
  milestone: NormalizedMilestone;
  outputLangNote: string;
  primaryModel: string;
  artifactsRangePrompt: string;
  usedArtifactIds: Set<string>;
  includeArticle?: boolean;
  existingArtifactContext?: string[];
  extraHint?: string;
  onLog: (msg: string) => void;
  signal?: AbortSignal;
}): Promise<MoodboardLeafNode> {
  const {
    ai,
    modelsToTry,
    topicLabel,
    domainSlug,
    eraTitle,
    eraPeriod,
    eraSummary,
    milestone: m,
    outputLangNote,
    primaryModel,
    artifactsRangePrompt,
    usedArtifactIds,
    includeArticle = true,
    existingArtifactContext,
    extraHint,
    onLog,
    signal,
  } = params;

  const antiDupLines =
    existingArtifactContext && existingArtifactContext.length > 0
      ? [
          `DANH SÁCH ĐÃ CÓ (TUYỆT ĐỐI KHÔNG TRÙNG TÊN HOẶC TRÙNG imageSearchQuery):`,
          ...existingArtifactContext.map((line) => `  - ${line}`),
        ]
      : [];

  const hintLines = extraHint?.trim()
    ? [`TRỌNG TÂM GỢI Ý TỪ BIÊN TẬP VIÊN: "${extraHint.trim()}"`]
    : [];

  const articleInstructions = includeArticle
    ? [
        ``,
        `YÊU CẦU CHO BÀI VIẾT KHẢO CỨU CHUYÊN SÂU (trường article):`,
        `- Soạn một bài tiểu luận giám tuyển hoàn chỉnh khoảng 500–800 từ cho cột mốc "${m.title}", gắn kết chặt chẽ và nhắc trực tiếp tới các hiện vật/tác phẩm bạn vừa chọn ở trên.`,
        `- article.lead: đoạn sapô dẫn nhập súc tích 2–3 câu gợi mở vấn đề lịch sử - thẩm mỹ.`,
        `- article.pullQuote: một trích dẫn hoặc nhận định cô đọng giàu chất văn học { text, attribution } (attribution là tên học giả/nhân vật lịch sử hoặc nguồn tư liệu).`,
        `- article.sections: chia thành 3–4 mục có chiều sâu rõ ràng (vd: Bối cảnh lịch sử & văn hóa; Ngôn ngữ thẩm mỹ & kỹ thuật cốt lõi; Bước ngoặt & Di sản ảnh hưởng). Mỗi mục gồm heading trang trọng và content chi tiết (dùng \\n\\n để tách 2–3 đoạn văn mạch lạc).`,
      ]
    : [];

  const milestoneArtifactsPrompt = [
    `Bạn là giám tuyển bảo tàng đang biên soạn bảng tư liệu Moodboard chuyên sâu cho chủ đề "${topicLabel}" (domain: "${domainSlug}").`,
    `Thời kỳ: "${eraTitle}" (${eraPeriod}) — ${eraSummary}`,
    `Cột mốc hiện tại: "${m.title}" (${m.period}) — ${m.role}`,
    `Bối cảnh cột mốc: ${m.summary}`,
    ...antiDupLines,
    ...hintLines,
    ``,
    `Hãy chọn và biên soạn ${artifactsRangePrompt} tác phẩm / công trình / hiện vật / tư liệu tiêu biểu nhất thuộc cột mốc "${m.title}".`,
    `YÊU CẦU BẮT BUỘC CHO MỖI ARTIFACT:`,
    `1. Ngôn ngữ hiển thị: ${outputLangNote}.`,
    `2. summary BẮT BUỘC dài 4-6 câu (khoảng 110-170 từ), hành văn chuẩn mực như bài thuyết minh bảo tàng, đi đủ 3 ý: (1) Bối cảnh ra đời, (2) Chi tiết kỹ thuật / vật liệu / bố cục đặc sắc, (3) Giá trị văn hóa – lịch sử.`,
    `3. Mảng attributes gồm 3-4 cặp { label, value } (không để trống) đặc thù đúng với lĩnh vực "${topicLabel}" (vd Kiến trúc: Kiến trúc sư / Kết cấu & Vật liệu / Địa điểm; Hội họa: Họa sĩ / Chất liệu / Lưu giữ tại; Khoa học: Nhà phát minh / Lĩnh vực / Cơ sở nghiên cứu).`,
    `4. visualWeight là số nguyên từ 1 đến 5: tác phẩm đầu tiên (tiêu biểu nhất) đặt visualWeight = 5 làm ảnh Hero, các tác phẩm còn lại từ 2 đến 4. aspectRatio là số dương ước lượng tỉ lệ rộng/cao (vd 1.33 hoặc 0.75).`,
    `5. QUY TẮC TUYỆT ĐỐI CHO media.imageSearchQuery (truy vấn Wikipedia / Wikimedia Commons):`,
    `   - Tất cả Artifact trong cùng cột mốc "${m.title}" BẮT BUỘC phải có media.imageSearchQuery KHÁC NHAU HOÀN TOÀN (tuyệt đối không lặp lại cùng một cụm từ).`,
    `   - Mỗi truy vấn phải trỏ tới một bộ phận, góc nhìn, công trình con hoặc hiện vật riêng biệt bằng tiếng Anh ngắn gọn (2–5 từ), ví dụ nếu cột mốc là Horyu-ji thì tách thành: "Horyu-ji five-story pagoda", "Horyu-ji Kondo", "Yumedono", "Horyu-ji Nandaimon", "Horyu-ji Tamamushi Shrine", "Horyu-ji Chumon".`,
    `   - Không dùng tên chung chung trùng với coverMedia của cột mốc ("${m.coverMedia.imageSearchQuery}") nếu có thể trỏ tới chi tiết/tác phẩm cụ thể hơn.`,
    `6. media.palette gồm đúng 2 mã màu hex 6 ký tự hợp lệ (vd: ["#9A7B4F", "#3A4F41"]) hài hòa theo phong cách giấy ngà bảo tàng.`,
    ...articleInstructions,
  ].join("\n");

  const batch: z.infer<typeof AiMilestoneArtifactsWithArticleSchema> =
    includeArticle
      ? await callGenerateWithRetryAndFallback(
          ai,
          modelsToTry,
          milestoneArtifactsPrompt,
          AiMilestoneArtifactsWithArticleSchema,
          onLog,
          signal,
        )
      : await callGenerateWithRetryAndFallback(
          ai,
          modelsToTry,
          milestoneArtifactsPrompt,
          AiMilestoneArtifactsSchema,
          onLog,
          signal,
        );

  const validRawArtifacts = batch.artifacts.filter(
    (art) => art.title.trim().length > 0,
  );

  const mappedArtifacts: Artifact[] = validRawArtifacts.map((art, artIdx) => {
    const baseArtId = `${m.slug}-${String(artIdx + 1).padStart(2, "0")}`;
    const artId = makeUniqueValue(baseArtId, usedArtifactIds);
    const cleanTitle = art.title.trim();
    const cleanAttrs = art.attributes
      .map((attr) => ({
        label: attr.label.trim(),
        value: attr.value.trim(),
      }))
      .filter((attr) => attr.label.length > 0 && attr.value.length > 0)
      .slice(0, 5);

    return {
      id: artId,
      title: cleanTitle,
      subtitle: art.subtitle.trim() || undefined,
      period: art.period.trim() || m.period,
      summary: art.summary.trim() || cleanTitle,
      media: toDraftMedia(art.media, cleanTitle),
      attributes: cleanAttrs,
    };
  });

  if (mappedArtifacts.length === 0) {
    throw new Error(
      `Gemini không trả về tư liệu hợp lệ nào cho cột mốc "${m.title}".`,
    );
  }

  const parsedArticle = includeArticle
    ? normalizeEditorialArticle(batch.article)
    : undefined;

  return {
    id: m.id,
    domain: domainSlug,
    slug: m.slug,
    title: m.title.trim(),
    subtitle: m.subtitle.trim() || m.title.trim(),
    role: m.role.trim() || "Cột mốc lịch sử",
    period: m.period.trim() || "Đang cập nhật",
    summary: m.summary.trim() || m.title.trim(),
    importance: clampInt1To5(m.importance, 4),
    nodeType: "moodboard",
    layoutPreset: m.layoutPreset,
    coverMedia: toDraftMedia(m.coverMedia, m.title.trim()),
    meta: {
      source: `AI Synthesis (${primaryModel})`,
      catalogCode: m.catalogCode.trim() || "ARCH-01",
      tags: sanitizeTags(m.tags, m.slug),
      reviewStatus: "ai-draft",
    },
    artifacts: mappedArtifacts,
    ...(parsedArticle ? { article: parsedArticle } : {}),
  };
}

/**
 * Pipeline AI 2 bước (hỗ trợ cả chế độ "adaptive" tự phân kỳ lẫn "fixed" cố định).
 */
export async function synthesizeDomainAtlas(
  options: SynthesizeOptions,
): Promise<SynthesizeResult> {
  const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Thiếu GEMINI_API_KEY. Hãy thêm GEMINI_API_KEY vào .env.local hoặc biến môi trường.",
    );
  }

  const domainSlug = toAsciiKebabSlug(options.domain, "domain");
  const mode: SynthesizeMode = options.mode ?? "adaptive";
  const maxTotalMilestones =
    options.maxTotalMilestones ?? DEFAULT_MAX_TOTAL_MILESTONES;
  const lang = options.lang ?? "vi";
  const primaryModel = getDefaultModel(options.model);
  const modelsToTry = buildModelsList(primaryModel, options.fallbackModels);
  const erasCount = options.erasCount ?? 4;
  const milestonesPerEra = options.milestonesPerEra ?? 3;
  const artifactsPerMilestone = options.artifactsPerMilestone ?? 6;
  const signal = options.signal;
  const emit = options.onProgress ?? (() => {});

  throwIfAborted(signal);
  const ai = new GoogleGenAI({ apiKey });
  const outputLangNote = getOutputLangNote(lang);

  // ==================== BƯỚC A - NHỊP 1: KHUNG DOMAIN + THỜI KỲ + CỘT MỐC ====================
  emit({
    stage: "outline",
    message:
      mode === "adaptive"
        ? `Đang phân kỳ tự động (3–8 thời kỳ, 2–6 mốc/kỳ, trần ${maxTotalMilestones} mốc) bằng ${primaryModel}...`
        : `Đang sinh khung cố định ${erasCount} thời kỳ × ${milestonesPerEra} cột mốc bằng ${primaryModel}...`,
    current: 0,
    total: 1,
    percent: 5,
  });

  const structureInstruction =
    mode === "adaptive"
      ? [
          `1. TỰ ĐỘNG PHÂN KỲ TỪ 3 ĐẾN 8 THỜI KỲ (eras) theo trình tự lịch sử thực tế của "${options.topic}".`,
          `   - summary của mỗi thời kỳ BẮT BUỘC dài 3-4 câu (70-110 từ), nêu rõ bối cảnh lịch sử, bước ngoặt thẩm mỹ/kỹ thuật và tinh thần thời đại.`,
          `2. MỖI THỜI KỲ TỰ QUYẾT ĐỊNH ĐỘC LẬP SỐ CỘT MỐC TỪ 2 ĐẾN 6 CỘT MỐC theo đúng tầm vóc và độ dày tư liệu thực tế:`,
          `   - TUYỆT ĐỐI KHÔNG chia đều máy móc (ví dụ thời kỳ nào cũng 3 mốc) và KHÔNG chọn toàn mức tối thiểu 2 mốc cho mọi thời kỳ.`,
          `   - Giai đoạn sơ khai, chuyển tiếp ít tư liệu chỉ nên chọn 2–3 cột mốc; thời kỳ hoàng kim, bùng nổ kiệt tác phải phân bổ 4–6 cột mốc.`,
          `   - Tổng số cột mốc cộng dồn toàn bộ các thời kỳ KHÔNG được vượt quá ${maxTotalMilestones} cột mốc.`,
        ]
      : [
          `1. Tạo chính xác ${erasCount} thời kỳ (eras) theo trình tự thời gian từ khởi nguồn đến hiện đại.`,
          `   - summary của mỗi thời kỳ BẮT BUỘC dài 3-4 câu (70-110 từ), nêu rõ bối cảnh lịch sử, bước ngoặt thẩm mỹ/kỹ thuật và tinh thần thời đại.`,
          `2. Mỗi thời kỳ có chính xác ${milestonesPerEra} cột mốc (milestones) tiêu biểu (nhân vật, công trình, trường phái hoặc sự kiện bước ngoặt).`,
        ];

  const skeletonPrompt = [
    `Bạn là giám tuyển trưởng bảo tàng và biên tập viên lịch sử nghệ thuật - văn hóa - khoa học cho nền tảng Chrono Atlas.`,
    `Hãy thiết kế khung dữ liệu lịch sử theo chiều sâu cho lĩnh vực "${domainSlug}" với chủ đề: "${options.topic}".`,
    `Ngôn ngữ nội dung hiển thị: ${outputLangNote}.`,
    `YÊU CẦU CẤU TRÚC & ĐỘ SÂU VĂN PHONG:`,
    `- description tổng quan của lĩnh vực dài 2-3 câu giàu chất văn học bảo tàng.`,
    ...structureInstruction,
    `   - subtitle của mỗi thời kỳ súc tích 1 câu nêu đặc điểm nhận diện.`,
    `   - subtitle của mỗi cột mốc ngắn 1 câu (15-25 từ) để hiển thị gọn trên thẻ trục thời gian.`,
    `   - summary của mỗi cột mốc BẮT BUỘC dài 4-5 câu (90-140 từ), phân tích sâu vai trò lịch sử, đặc trưng phong cách/kỹ thuật và tầm ảnh hưởng lâu dài.`,
    `3. Trường slug dùng ASCII kebab-case không dấu (vd: "asuka-nara", "horyu-ji").`,
    `4. importance là số nguyên từ 1 đến 5; layoutPreset chọn một trong "clusterA" | "clusterB" | "clusterC"; catalogCode theo quy ước lưu trữ bảo tàng (vd: "ARCH-JPN-01"); tags gồm 1-4 từ khóa ngắn.`,
    `5. QUY TẮC TUYỆT ĐỐI VỀ imageSearchQuery (để tìm ảnh thật trên English Wikipedia):`,
    `   - imageSearchQuery PHẢI LÀ TÊN RIÊNG NGẮN GỌN BẰNG TIẾNG ANH GIỐNG TIÊU ĐỀ BÀI WIKIPEDIA (tối đa 2-4 từ), ví dụ: "Hōryū-ji", "Kinkaku-ji", "Kiyomizu-dera", "Itsukushima Shrine", "Katsura Imperial Villa", "Tōdai-ji".`,
    `   - TUYỆT ĐỐI KHÔNG viết câu mô tả dài, không ghép thêm các từ thừa.`,
    `   - Mỗi coverMedia gồm aspectRatio dương (vd 1.5), visualWeight số nguyên 1-5, và palette là mảng đúng 2 mã màu hex 6 ký tự hài hòa thẩm mỹ bảo tàng (vd: ["#9A7B4F", "#3A4F41"]). Không chèn URL ảnh.`,
  ].join("\n");

  const skeleton = await callGenerateWithRetryAndFallback(
    ai,
    modelsToTry,
    skeletonPrompt,
    AiSkeletonSchema,
    (msg) => emit({ stage: "outline", message: msg, percent: 10 }),
    signal,
  );

  const boundedEras =
    mode === "adaptive"
      ? trimMilestonesToMax(skeleton.eras, maxTotalMilestones)
      : skeleton.eras;

  const usedEraSlugs = new Set<string>();
  const usedNodeIds = new Set<string>();
  const usedArtifactIds = new Set<string>();

  const normalizedEras = normalizeEraSkeletons(
    boundedEras,
    usedEraSlugs,
    usedNodeIds,
  );

  const totalMilestones = normalizedEras.reduce(
    (sum, era) => sum + era.milestones.length,
    0,
  );

  emit({
    stage: "outline",
    message: `Đã phân kỳ "${skeleton.title}": ${normalizedEras.length} thời kỳ, tổng ${totalMilestones} cột mốc (${normalizedEras.map((e) => `${e.title}: ${e.milestones.length}`).join(" · ")}).`,
    current: 1,
    total: 1,
    percent: 18,
  });

  // ==================== BƯỚC A - NHỊP 2: SINH ARTIFACTS CHI TIẾT TỪNG CỘT MỐC ====================
  const eraBranches: TimelineBranchNode[] = [];
  let milestoneStep = 0;

  const artifactsRangePrompt =
    mode === "adaptive"
      ? "từ 4 đến 7 (tùy độ phong phú tư liệu của cột mốc)"
      : `chính xác ${artifactsPerMilestone}`;

  for (const era of normalizedEras) {
    const milestoneNodes: MoodboardLeafNode[] = [];

    for (const m of era.milestones) {
      throwIfAborted(signal);
      if (milestoneStep > 0) {
        await abortableSleep(BEAT2_DELAY_MS, signal);
      }
      milestoneStep += 1;

      const stepPercent =
        20 +
        Math.round(((milestoneStep - 1) / Math.max(1, totalMilestones)) * 40);

      emit({
        stage: "artifacts",
        message: `Đang viết hồ sơ tư liệu cho cột mốc "${m.title}" (${milestoneStep}/${totalMilestones})...`,
        current: milestoneStep,
        total: totalMilestones,
        percent: stepPercent,
      });

      const milestoneNode = await generateArtifactsForMilestone({
        ai,
        modelsToTry,
        topicLabel: options.topic,
        domainSlug,
        eraTitle: era.title,
        eraPeriod: era.period,
        eraSummary: era.summary,
        milestone: m,
        outputLangNote,
        primaryModel,
        artifactsRangePrompt,
        usedArtifactIds,
        onLog: (msg) =>
          emit({
            stage: "artifacts",
            message: msg,
            current: milestoneStep,
            total: totalMilestones,
            percent: stepPercent,
          }),
        signal,
      });

      milestoneNodes.push(milestoneNode);
    }

    eraBranches.push({
      id: era.id,
      domain: domainSlug,
      slug: era.slug,
      title: era.title,
      subtitle: era.subtitle,
      period: era.period,
      summary: era.summary,
      importance: clampInt1To5(era.importance, 4),
      nodeType: "timeline",
      coverMedia: toDraftMedia(era.coverMedia, era.title),
      meta: {
        source: `AI Synthesis (${primaryModel})`,
        tags: sanitizeTags(era.tags, era.slug),
        reviewStatus: "ai-draft",
      },
      children: milestoneNodes,
    });
  }

  const draftAtlas: DomainAtlas = {
    domain: domainSlug,
    title: skeleton.title.trim() || options.topic.trim(),
    subtitle: skeleton.subtitle.trim() || "Dòng Thời Gian Tư Liệu",
    description: skeleton.description.trim() || options.topic.trim(),
    meta: {
      source: `AI Synthesis (${primaryModel})`,
      license: "Public Domain / Mixed Archival Media",
      tags: sanitizeTags(skeleton.tags, domainSlug),
      reviewStatus: "ai-draft",
      published: true,
    },
    nodes: eraBranches,
  };

  // ==================== BƯỚC B: TÌM ẢNH THẬT & KIỂM ĐỊNH ZOD ====================
  throwIfAborted(signal);
  emit({
    stage: "media",
    message:
      "Đang truy vấn English Wikipedia / Wikimedia Commons / The Met cho ảnh thật và aspectRatio...",
    percent: 62,
  });

  const { atlas: resolvedAtlas, stats } = await resolveAtlasMedia(draftAtlas, {
    signal,
    onProgress: ({ current, total, message }) => {
      const mediaPercent =
        62 + Math.round((current / Math.max(1, total)) * 32);
      emit({
        stage: "media",
        message,
        current,
        total,
        percent: Math.min(94, mediaPercent),
      });
    },
  });

  throwIfAborted(signal);
  emit({
    stage: "validate",
    message: "Đang kiểm định cấu trúc đệ quy đa hình bằng Zod...",
    percent: 96,
  });

  const validated = DomainAtlasSchema.parse(resolvedAtlas);
  return {
    atlas: validated,
    mediaStats: stats,
  };
}

interface RawNodeSnapshot {
  id: string;
  slug: string;
  title: string;
  period: string;
  summary: string;
  role?: string;
  nodeType?: string;
  children: RawNodeSnapshot[];
  artifacts: Array<{
    id: string;
    title: string;
    subtitle?: string;
    period: string;
    summary: string;
    imageSearchQuery?: string;
    attributeLabels: string[];
  }>;
}

interface ExtractedAtlasContext {
  title: string;
  description: string;
  eras: RawNodeSnapshot[];
  allIds: Set<string>;
  allTopSlugs: Set<string>;
  allArtifactIds: Set<string>;
}

/**
 * Đọc mềm dẻo từ snapshot JSON (kể cả khi người dùng đang chỉnh sửa dở trong Studio)
 * để lấy danh sách tên/slug/id/URL chống trùng mà không làm lỗi cứng nếu node khác chưa hoàn chỉnh.
 */
function extractAtlasContext(atlasLike: unknown): ExtractedAtlasContext {
  const obj =
    atlasLike && typeof atlasLike === "object"
      ? (atlasLike as Record<string, unknown>)
      : {};

  const allIds = new Set<string>();
  const allTopSlugs = new Set<string>();
  const allArtifactIds = new Set<string>();

  const parseRawNodes = (rawList: unknown, depth = 1): RawNodeSnapshot[] => {
    if (!Array.isArray(rawList)) return [];
    const out: RawNodeSnapshot[] = [];

    for (const item of rawList) {
      if (!item || typeof item !== "object") continue;
      const n = item as Record<string, unknown>;
      const id = typeof n.id === "string" ? n.id : "";
      const slug = typeof n.slug === "string" ? n.slug : "";
      const title = typeof n.title === "string" ? n.title : "";
      const period = typeof n.period === "string" ? n.period : "";
      const summary = typeof n.summary === "string" ? n.summary : "";
      const role = typeof n.role === "string" ? n.role : undefined;
      const nodeType = typeof n.nodeType === "string" ? n.nodeType : undefined;

      if (id) allIds.add(id);
      if (depth === 1 && slug) allTopSlugs.add(slug);

      const artifacts: RawNodeSnapshot["artifacts"] = [];
      if (Array.isArray(n.artifacts)) {
        for (const art of n.artifacts) {
          if (!art || typeof art !== "object") continue;
          const a = art as Record<string, unknown>;
          const aId = typeof a.id === "string" ? a.id : "";
          if (aId) allArtifactIds.add(aId);
          const media =
            a.media && typeof a.media === "object"
              ? (a.media as Record<string, unknown>)
              : undefined;
          const attrLabels = Array.isArray(a.attributes)
            ? a.attributes
                .map((at) =>
                  at && typeof at === "object"
                    ? String((at as Record<string, unknown>).label ?? "")
                    : "",
                )
                .filter(Boolean)
            : [];

          artifacts.push({
            id: aId,
            title: typeof a.title === "string" ? a.title : "",
            subtitle: typeof a.subtitle === "string" ? a.subtitle : undefined,
            period: typeof a.period === "string" ? a.period : "",
            summary: typeof a.summary === "string" ? a.summary : "",
            imageSearchQuery:
              typeof media?.imageSearchQuery === "string"
                ? media.imageSearchQuery
                : undefined,
            attributeLabels: attrLabels,
          });
        }
      }

      out.push({
        id,
        slug,
        title,
        period,
        summary,
        role,
        nodeType,
        children: parseRawNodes(n.children, depth + 1),
        artifacts,
      });
    }

    return out;
  };

  return {
    title: typeof obj.title === "string" ? obj.title : "Chrono Atlas",
    description: typeof obj.description === "string" ? obj.description : "",
    eras: parseRawNodes(obj.nodes, 1),
    allIds,
    allTopSlugs,
    allArtifactIds,
  };
}

function findSnapshotTarget(
  nodes: RawNodeSnapshot[],
  targetId: string,
  parent?: RawNodeSnapshot,
): { node: RawNodeSnapshot; parent?: RawNodeSnapshot } | null {
  for (const node of nodes) {
    if (node.id === targetId) return { node, parent };
    const found = findSnapshotTarget(node.children, targetId, node);
    if (found) return found;
  }
  return null;
}

/**
 * Mở rộng nhánh theo yêu cầu (Expand on Demand) cho Domain, Thời kỳ hoặc Moodboard:
 * - Chống trùng nội dung bằng cách đưa danh sách các mục đã có vào prompt.
 * - Chống trùng ảnh bằng cách khởi tạo usedUrls từ toàn bộ URL hiện có trong lĩnh vực.
 */
export async function expandDomainAtlas(
  options: ExpandOptions,
): Promise<ExpandResult> {
  const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Thiếu GEMINI_API_KEY. Hãy thêm GEMINI_API_KEY vào .env.local hoặc biến môi trường.",
    );
  }

  const domainSlug = toAsciiKebabSlug(options.domain, "domain");
  const lang = options.lang ?? "vi";
  const outputLangNote = getOutputLangNote(lang);
  const primaryModel = getDefaultModel(options.model);
  const modelsToTry = buildModelsList(primaryModel, options.fallbackModels);
  const signal = options.signal;
  const emit = options.onProgress ?? (() => {});

  throwIfAborted(signal);
  const ai = new GoogleGenAI({ apiKey });

  const ctx = extractAtlasContext(options.currentAtlas);
  const { usedUrls, usedAssets } = collectExistingAtlasMedia(
    options.currentAtlas,
  );
  const hint = options.hint?.trim();

  // ==================== 1. BỔ SUNG THỜI KỲ MỚI VÀO DOMAIN ====================
  if (options.targetType === "domain") {
    const count = Math.min(3, Math.max(1, options.count ?? 1));
    emit({
      stage: "outline",
      message: `Đang sinh ${count} thời kỳ mới cho "${ctx.title}" (tránh trùng ${ctx.eras.length} thời kỳ hiện có)...`,
      current: 0,
      total: 1,
      percent: 10,
    });

    const existingList = ctx.eras
      .map(
        (e) =>
          `- "${e.title}" (${e.period}) [slug: ${e.slug}] — mốc con: ${e.children.map((c) => c.title).join(", ") || "chưa có"}`,
      )
      .join("\n");

    const prompt = [
      `Bạn là giám tuyển bảo tàng đang mở rộng thêm dữ liệu cho lĩnh vực "${ctx.title}" (domain: "${domainSlug}").`,
      `Mô tả lĩnh vực: ${ctx.description}`,
      `DANH SÁCH THỜI KỲ ĐÃ CÓ (TUYỆT ĐỐI KHÔNG TẠO TRÙNG TÊN, NIÊN ĐẠI HOẶC NỘI DUNG):`,
      existingList || "(Chưa có thời kỳ nào)",
      hint ? `GỢI Ý TRỌNG TÂM TỪ NGƯỜI DÙNG: "${hint}"` : "",
      `YÊU CẦU:`,
      `- Hãy sinh chính xác ${count} thời kỳ MỚI HOÀN TOÀN (chưa từng xuất hiện ở danh sách trên).`,
      `- Mỗi thời kỳ gồm 2–4 cột mốc (milestones) tiêu biểu phù hợp với độ dày của thời kỳ đó.`,
      `- Ngôn ngữ: ${outputLangNote}.`,
      `- summary thời kỳ dài 3–4 câu (70–110 từ); subtitle cột mốc ngắn 1 câu; summary cột mốc dài 4–5 câu (90–140 từ).`,
      `- imageSearchQuery: tên riêng ngắn gọn bằng tiếng Anh (2–4 từ) khớp tiêu đề bài English Wikipedia.`,
    ]
      .filter(Boolean)
      .join("\n");

    const parsed = await callGenerateWithRetryAndFallback(
      ai,
      modelsToTry,
      prompt,
      AiExpandErasSchema,
      (msg) => emit({ stage: "outline", message: msg, percent: 15 }),
      signal,
    );

    const normalizedEras = normalizeEraSkeletons(
      parsed.eras,
      ctx.allTopSlugs,
      ctx.allIds,
    );

    const totalMilestones = normalizedEras.reduce(
      (sum, e) => sum + e.milestones.length,
      0,
    );
    emit({
      stage: "outline",
      message: `Đã sinh khung ${normalizedEras.length} thời kỳ mới (${totalMilestones} cột mốc). Bắt đầu viết tư liệu chi tiết...`,
      current: 1,
      total: 1,
      percent: 24,
    });

    const newEraNodes: TimelineBranchNode[] = [];
    let step = 0;

    for (const era of normalizedEras) {
      const milestoneNodes: MoodboardLeafNode[] = [];

      for (const m of era.milestones) {
        throwIfAborted(signal);
        if (step > 0) await abortableSleep(BEAT2_DELAY_MS, signal);
        step += 1;

        const pct =
          26 + Math.round(((step - 1) / Math.max(1, totalMilestones)) * 42);

        emit({
          stage: "artifacts",
          message: `Đang viết tư liệu cho cột mốc mới "${m.title}" (${step}/${totalMilestones})...`,
          current: step,
          total: totalMilestones,
          percent: pct,
        });

        const leaf = await generateArtifactsForMilestone({
          ai,
          modelsToTry,
          topicLabel: ctx.title,
          domainSlug,
          eraTitle: era.title,
          eraPeriod: era.period,
          eraSummary: era.summary,
          milestone: m,
          outputLangNote,
          primaryModel,
          artifactsRangePrompt: "từ 4 đến 6",
          usedArtifactIds: ctx.allArtifactIds,
          extraHint: hint,
          onLog: (msg) =>
            emit({
              stage: "artifacts",
              message: msg,
              current: step,
              total: totalMilestones,
              percent: pct,
            }),
          signal,
        });
        milestoneNodes.push(leaf);
      }

      newEraNodes.push({
        id: era.id,
        domain: domainSlug,
        slug: era.slug,
        title: era.title,
        subtitle: era.subtitle,
        period: era.period,
        summary: era.summary,
        importance: clampInt1To5(era.importance, 4),
        nodeType: "timeline",
        coverMedia: toDraftMedia(era.coverMedia, era.title),
        meta: {
          source: `AI Expand (${primaryModel})`,
          tags: sanitizeTags(era.tags, era.slug),
          reviewStatus: "ai-draft",
        },
        children: milestoneNodes,
      });
    }

    emit({
      stage: "media",
      message: `Đang tìm ảnh thật và khử trùng với ${usedUrls.size} ảnh hiện có...`,
      percent: 70,
    });

    const { nodes: resolvedNodes, stats } = await resolveNodesMedia(
      newEraNodes,
      {
        signal,
        initialUsedUrls: usedUrls,
        initialUsedAssets: usedAssets,
        onProgress: ({ current, total, message }) => {
          emit({
            stage: "media",
            message,
            current,
            total,
            percent: Math.min(
              95,
              70 + Math.round((current / Math.max(1, total)) * 25),
            ),
          });
        },
      },
    );

    const validatedNodes = resolvedNodes.map((n) =>
      TimelineNodeSchema.parse(n),
    );

    return {
      targetType: "domain",
      newNodes: validatedNodes,
      mediaStats: stats,
    };
  }

  // ==================== 2. BỔ SUNG CỘT MỐC MỚI VÀO THỜI KỲ ====================
  if (options.targetType === "timeline") {
    if (!options.targetNodeId) {
      throw new Error("Thiếu targetNodeId cho chế độ bổ sung cột mốc.");
    }
    const targetMatch = findSnapshotTarget(ctx.eras, options.targetNodeId);
    if (!targetMatch || targetMatch.node.nodeType !== "timeline") {
      throw new Error("Không tìm thấy thời kỳ (timeline node) cần bổ sung.");
    }

    const parentEra = targetMatch.node;
    const count = Math.min(3, Math.max(1, options.count ?? 2));

    emit({
      stage: "outline",
      message: `Đang sinh ${count} cột mốc mới cho "${parentEra.title}"...`,
      current: 0,
      total: 1,
      percent: 12,
    });

    const siblingList = parentEra.children
      .map((c) => `- "${c.title}" (${c.period}) [slug: ${c.slug}]`)
      .join("\n");

    const prompt = [
      `Bạn là giám tuyển bảo tàng đang bổ sung thêm cột mốc cho thời kỳ "${parentEra.title}" (${parentEra.period}) thuộc chủ đề "${ctx.title}".`,
      `Bối cảnh thời kỳ: ${parentEra.summary}`,
      `CÁC CỘT MỐC ĐÃ CÓ TRONG THỜI KỲ NÀY (TUYỆT ĐỐI KHÔNG TRÙNG LẶP):`,
      siblingList || "(Chưa có cột mốc nào)",
      hint ? `GỢI Ý TRỌNG TÂM TỪ NGƯỜI DÙNG: "${hint}"` : "",
      `YÊU CẦU:`,
      `- Hãy sinh chính xác ${count} cột mốc (milestones) MỚI HOÀN TOÀN thuộc thời kỳ "${parentEra.title}".`,
      `- Ngôn ngữ: ${outputLangNote}.`,
      `- subtitle ngắn 1 câu; summary dài 4–5 câu (90–140 từ) chuẩn văn phong giám tuyển.`,
      `- imageSearchQuery: tên riêng ngắn gọn bằng tiếng Anh (2–4 từ) khớp tiêu đề bài English Wikipedia.`,
    ]
      .filter(Boolean)
      .join("\n");

    const parsed = await callGenerateWithRetryAndFallback(
      ai,
      modelsToTry,
      prompt,
      AiExpandMilestonesSchema,
      (msg) => emit({ stage: "outline", message: msg, percent: 18 }),
      signal,
    );

    const usedSiblingSlugs = new Set(
      parentEra.children.map((c) => c.slug).filter(Boolean),
    );
    const normalizedMilestones: NormalizedMilestone[] = parsed.milestones
      .filter((m) => m.title.trim().length > 0)
      .map((m, idx) => {
        const mTitle = m.title.trim();
        const mSlug = makeUniqueValue(
          toAsciiKebabSlug(m.slug || mTitle, `milestone-new-${idx + 1}`),
          usedSiblingSlugs,
        );
        const mId = makeUniqueValue(mSlug, ctx.allIds);
        return {
          ...m,
          id: mId,
          slug: mSlug,
          title: mTitle,
          subtitle: m.subtitle.trim() || mTitle,
          role: m.role.trim() || "Cột mốc lịch sử",
          period: m.period.trim() || parentEra.period,
          summary: m.summary.trim() || m.subtitle.trim() || mTitle,
          importance: clampInt1To5(m.importance, 4),
          catalogCode: m.catalogCode.trim() || `EXP-${idx + 1}`,
          tags: sanitizeTags(m.tags, mSlug),
        };
      });

    emit({
      stage: "outline",
      message: `Đã chọn ${normalizedMilestones.length} cột mốc mới. Đang biên soạn tư liệu chi tiết...`,
      current: 1,
      total: 1,
      percent: 25,
    });

    const newMilestoneNodes: MoodboardLeafNode[] = [];
    for (let i = 0; i < normalizedMilestones.length; i++) {
      throwIfAborted(signal);
      if (i > 0) await abortableSleep(BEAT2_DELAY_MS, signal);

      const m = normalizedMilestones[i];
      const pct =
        28 +
        Math.round((i / Math.max(1, normalizedMilestones.length)) * 40);

      emit({
        stage: "artifacts",
        message: `Đang viết tư liệu cho cột mốc "${m.title}" (${i + 1}/${normalizedMilestones.length})...`,
        current: i + 1,
        total: normalizedMilestones.length,
        percent: pct,
      });

      const leaf = await generateArtifactsForMilestone({
        ai,
        modelsToTry,
        topicLabel: ctx.title,
        domainSlug,
        eraTitle: parentEra.title,
        eraPeriod: parentEra.period,
        eraSummary: parentEra.summary,
        milestone: m,
        outputLangNote,
        primaryModel,
        artifactsRangePrompt: "từ 4 đến 6",
        usedArtifactIds: ctx.allArtifactIds,
        extraHint: hint,
        onLog: (msg) =>
          emit({
            stage: "artifacts",
            message: msg,
            current: i + 1,
            total: normalizedMilestones.length,
            percent: pct,
          }),
        signal,
      });
      newMilestoneNodes.push(leaf);
    }

    emit({
      stage: "media",
      message: `Đang tìm ảnh thật và khử trùng với ${usedUrls.size} ảnh hiện có...`,
      percent: 70,
    });

    const { nodes: resolvedNodes, stats } = await resolveNodesMedia(
      newMilestoneNodes,
      {
        signal,
        initialUsedUrls: usedUrls,
        initialUsedAssets: usedAssets,
        onProgress: ({ current, total, message }) => {
          emit({
            stage: "media",
            message,
            current,
            total,
            percent: Math.min(
              95,
              70 + Math.round((current / Math.max(1, total)) * 25),
            ),
          });
        },
      },
    );

    const validatedNodes = resolvedNodes.map((n) =>
      TimelineNodeSchema.parse(n),
    );

    return {
      targetType: "timeline",
      targetNodeId: parentEra.id,
      newNodes: validatedNodes,
      mediaStats: stats,
    };
  }

  // ==================== 3. SOẠN / VIẾT LẠI BÀI KHẢO CỨU TẦNG 3 (ARTICLE) ====================
  if (options.targetType === "article") {
    if (!options.targetNodeId) {
      throw new Error("Thiếu targetNodeId cho chế độ soạn bài viết khảo cứu.");
    }
    const targetMatch = findSnapshotTarget(ctx.eras, options.targetNodeId);
    if (!targetMatch || targetMatch.node.nodeType !== "moodboard") {
      throw new Error("Không tìm thấy cột mốc (moodboard node) cần soạn bài viết.");
    }

    const moodboardNode = targetMatch.node;
    const parentEra = targetMatch.parent;

    emit({
      stage: "artifacts",
      message: `Đang soạn bài khảo cứu chuyên sâu cho "${moodboardNode.title}" dựa trên ${moodboardNode.artifacts.length} tư liệu...`,
      current: 0,
      total: 1,
      percent: 25,
    });

    const artifactsContextLines = moodboardNode.artifacts
      .map(
        (a, idx) =>
          `${idx + 1}. "${a.title}" (${a.period})${a.subtitle ? ` — ${a.subtitle}` : ""}: ${a.summary}`,
      )
      .join("\n");

    const articlePrompt = [
      `Bạn là tổng biên tập và giám tuyển trưởng bảo tàng đang viết bài tiểu luận khảo cứu chuyên sâu (Exhibition Monograph) cho nền tảng Chrono Atlas.`,
      `Chủ đề lĩnh vực: "${ctx.title}" (${ctx.description})`,
      parentEra
        ? `Thời kỳ: "${parentEra.title}" (${parentEra.period}) — ${parentEra.summary}`
        : "",
      `Cột mốc trọng tâm: "${moodboardNode.title}" (${moodboardNode.period})${moodboardNode.role ? ` — ${moodboardNode.role}` : ""}`,
      `Tóm tắt bối cảnh cột mốc: ${moodboardNode.summary}`,
      ``,
      `CÁC TÁC PHẨM / HIỆN VẬT ĐANG TRƯNG BÀY TRONG MOODBOARD (hãy lồng ghép và phân tích liên kết trực tiếp với những hiện vật này trong bài viết):`,
      artifactsContextLines || "(Chưa có hiện vật)",
      hint ? `\nGỢI Ý TRỌNG TÂM TỪ BIÊN TẬP VIÊN: "${hint}"` : "",
      ``,
      `YÊU CẦU CẤU TRÚC & VĂN PHONG:`,
      `- Ngôn ngữ: ${outputLangNote}.`,
      `- Tổng độ dài bài viết khoảng 500–800 từ, chia thành 3–4 mục (sections) có chiều sâu lịch sử, kỹ thuật và thẩm mỹ rõ ràng.`,
      `- lead: đoạn dẫn nhập (sapô) 2–3 câu trang trọng, giàu sức gợi.`,
      `- pullQuote: 1 trích dẫn hoặc nhận định điểm nhấn { text, attribution } (attribution có thể là tên nhân vật lịch sử, học giả hoặc nguồn tư liệu).`,
      `- sections: mảng 3–4 mục { heading, content }. Trong mỗi mục, dùng \\n\\n để tách thành 2–3 đoạn văn mạch lạc, chuẩn mực như bài viết catalogue bảo tàng.`,
    ]
      .filter(Boolean)
      .join("\n");

    const rawArticle = await callGenerateWithRetryAndFallback(
      ai,
      modelsToTry,
      articlePrompt,
      AiEditorialArticleSchema,
      (msg) =>
        emit({ stage: "artifacts", message: msg, current: 1, total: 1, percent: 60 }),
      signal,
    );

    emit({
      stage: "validate",
      message: "Đang chuẩn hóa bố cục và kiểm định bài viết bằng Zod...",
      percent: 90,
    });

    const normalizedArticle = normalizeEditorialArticle(rawArticle);
    if (!normalizedArticle) {
      throw new Error(
        "Gemini không tạo được bài viết hợp lệ (thiếu đoạn dẫn nhập hoặc nội dung mục). Vui lòng thử lại.",
      );
    }

    return {
      targetType: "article",
      targetNodeId: moodboardNode.id,
      newArticle: normalizedArticle,
      mediaStats: {
        totalQueries: 0,
        resolvedCount: 0,
        fallbackCount: 0,
        dedupedAlternatesCount: 0,
        bySource: { wikipedia: 0, wikimedia: 0, met: 0, none: 0 },
      },
    };
  }

  // ==================== 4. BỔ SUNG HIỆN VẬT MỚI VÀO MOODBOARD ====================
  if (!options.targetNodeId) {
    throw new Error("Thiếu targetNodeId cho chế độ bổ sung hiện vật.");
  }
  const targetMatch = findSnapshotTarget(ctx.eras, options.targetNodeId);
  if (!targetMatch || targetMatch.node.nodeType !== "moodboard") {
    throw new Error("Không tìm thấy cột mốc (moodboard node) cần bổ sung.");
  }

  const moodboardNode = targetMatch.node;
  const parentEra = targetMatch.parent;
  const count = Math.min(4, Math.max(2, options.count ?? 3));

  emit({
    stage: "artifacts",
    message: `Đang sinh thêm ${count} hiện vật mới cho "${moodboardNode.title}"...`,
    current: 0,
    total: 1,
    percent: 20,
  });

  const existingArtifactLines = moodboardNode.artifacts.map(
    (a) =>
      `"${a.title}" (${a.period}) — query: "${a.imageSearchQuery ?? ""}"`,
  );
  const existingAttrHint =
    moodboardNode.artifacts[0]?.attributeLabels
      .map((label) => `"${label}"`)
      .join(", ") ?? "";

  const fakeNormalizedMilestone: NormalizedMilestone = {
    id: moodboardNode.id,
    slug: moodboardNode.slug,
    title: moodboardNode.title,
    subtitle: moodboardNode.summary,
    role: moodboardNode.role ?? "",
    period: moodboardNode.period,
    summary: moodboardNode.summary,
    importance: 4,
    layoutPreset: "clusterA",
    catalogCode: "EXPAND",
    coverMedia: {
      alt: moodboardNode.title,
      aspectRatio: 1.33,
      visualWeight: 4,
      palette: [...DEFAULT_PALETTE],
      imageSearchQuery: moodboardNode.title,
    },
    tags: ["expand"],
  };

  const generatedLeaf = await generateArtifactsForMilestone({
    ai,
    modelsToTry,
    topicLabel: ctx.title,
    domainSlug,
    eraTitle: parentEra?.title ?? ctx.title,
    eraPeriod: parentEra?.period ?? moodboardNode.period,
    eraSummary: parentEra?.summary ?? moodboardNode.summary,
    milestone: fakeNormalizedMilestone,
    outputLangNote,
    primaryModel,
    artifactsRangePrompt: `chính xác ${count}`,
    includeArticle: false,
    usedArtifactIds: ctx.allArtifactIds,
    existingArtifactContext: existingArtifactLines,
    extraHint: [
      hint ?? "",
      existingAttrHint
        ? `Ưu tiên giữ đồng bộ nhãn thuộc tính (attributes): ${existingAttrHint}.`
        : "",
    ]
      .filter(Boolean)
      .join(" "),
    onLog: (msg) =>
      emit({ stage: "artifacts", message: msg, current: 1, total: 1, percent: 45 }),
    signal,
  });

  emit({
    stage: "media",
    message: `Đang tìm ảnh thật cho ${generatedLeaf.artifacts.length} hiện vật mới (khử trùng với ${usedUrls.size} ảnh hiện có)...`,
    percent: 60,
  });

  const { artifacts: resolvedArtifacts, stats } = await resolveArtifactsMedia(
    generatedLeaf.artifacts,
    {
      signal,
      initialUsedUrls: usedUrls,
      initialUsedAssets: usedAssets,
      onProgress: ({ current, total, message }) => {
        emit({
          stage: "media",
          message,
          current,
          total,
          percent: Math.min(
            95,
            60 + Math.round((current / Math.max(1, total)) * 35),
          ),
        });
      },
    },
  );

  const validatedArtifacts = resolvedArtifacts.map((art) =>
    ArtifactSchema.parse(art),
  );

  return {
    targetType: "moodboard",
    targetNodeId: moodboardNode.id,
    newArtifacts: validatedArtifacts,
    mediaStats: stats,
  };
}
