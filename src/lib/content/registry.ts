import fs from "node:fs";
import path from "node:path";
import {
  DomainAtlasSchema,
  safeParseDomainAtlas,
  type DomainAtlas,
  type ReviewStatus,
} from "@/lib/schemas/timeline.schema";
import {
  collectAllSlugPaths,
  isReservedDomain,
  resolveNodeChain,
  summarizeNodes,
  type DomainSummary,
  type ResolvedNodeChain,
} from "./tree-utils";

export type { DomainSummary, ResolvedNodeChain };
export { collectAllSlugPaths, resolveNodeChain, summarizeNodes };

const CONTENT_DIR = path.resolve(process.cwd(), "src/content");

function isAtlasPublished(atlas: DomainAtlas): boolean {
  if (atlas.meta.published === false) return false;
  if (atlas.meta.reviewStatus === "ai-draft") return false;
  return true;
}

export interface LoadAtlasOptions {
  includeUnpublished?: boolean;
}

/**
 * Quét động toàn bộ file .json hợp lệ trong src/content/ (không giữ cache ở development
 * để các chỉnh sửa từ Studio hiển thị ngay lập tức).
 */
export function loadAllAtlases(
  options: LoadAtlasOptions = {},
): Record<string, DomainAtlas> {
  const includeUnpublished =
    options.includeUnpublished ?? process.env.NODE_ENV !== "production";

  if (!fs.existsSync(CONTENT_DIR)) {
    return {};
  }

  const files = fs
    .readdirSync(CONTENT_DIR)
    .filter((file) => file.endsWith(".json"))
    .sort();

  const registry: Record<string, DomainAtlas> = {};

  for (const file of files) {
    const fullPath = path.join(CONTENT_DIR, file);
    try {
      const raw = JSON.parse(fs.readFileSync(fullPath, "utf8")) as unknown;
      const result = safeParseDomainAtlas(raw);
      if (!result.success) {
        if (process.env.NODE_ENV !== "production") {
          console.warn(
            `[Chrono Atlas Registry] Bỏ qua file không hợp lệ "${file}":`,
            result.error.issues[0]?.message ?? "Zod validation failed",
          );
        }
        continue;
      }

      const atlas = result.data;
      if (!includeUnpublished && !isAtlasPublished(atlas)) {
        continue;
      }

      registry[atlas.domain] = atlas;
    } catch (err) {
      if (process.env.NODE_ENV !== "production") {
        console.warn(`[Chrono Atlas Registry] Không thể đọc "${file}":`, err);
      }
    }
  }

  return registry;
}

/**
 * Trả về danh sách tóm tắt các lĩnh vực hiện có cho cổng trang chủ.
 */
export function listDomainAtlases(
  options: LoadAtlasOptions = {},
): DomainSummary[] {
  const registry = loadAllAtlases(options);

  return Object.values(registry).map((atlas) => {
    const firstCover = atlas.nodes[0]?.coverMedia;
    return {
      domain: atlas.domain,
      title: atlas.title,
      subtitle: atlas.subtitle,
      description: atlas.description,
      reviewStatus: atlas.meta.reviewStatus,
      published: atlas.meta.published,
      coverImage: firstCover
        ? {
            url: firstCover.url,
            alt: firstCover.alt,
            palette: firstCover.palette,
          }
        : undefined,
      stats: summarizeNodes(atlas.nodes),
    };
  });
}

/**
 * Lấy dữ liệu DomainAtlas theo mã lĩnh vực.
 */
export function getDomainAtlas(
  domain: string,
  options: LoadAtlasOptions = {},
): DomainAtlas | null {
  if (!/^[a-z0-9-]+$/.test(domain)) {
    return null;
  }
  const registry = loadAllAtlases(options);
  return registry[domain] ?? null;
}

/**
 * Sinh tham số tĩnh cho route /[[...slug]] trên tất cả lĩnh vực đang xuất bản.
 */
export function getAllStaticDomainParams(): Array<{
  domain: string;
  slug: string[];
}> {
  const registry = loadAllAtlases();
  const params: Array<{ domain: string; slug: string[] }> = [];

  for (const atlas of Object.values(registry)) {
    params.push({ domain: atlas.domain, slug: [] });
    for (const slugPath of collectAllSlugPaths(atlas.nodes)) {
      params.push({ domain: atlas.domain, slug: slugPath });
    }
  }

  return params;
}

export interface StudioDomainEntry {
  fileName: string;
  domain: string;
  title: string;
  subtitle: string;
  valid: boolean;
  error?: string;
  reviewStatus: ReviewStatus;
  published: boolean;
  stats: {
    branches: number;
    moodboards: number;
    artifacts: number;
    draftNodes: number;
  };
}

/**
 * Liệt kê toàn bộ tệp JSON trong src/content/ dành cho Studio (kể cả draft hoặc file lỗi).
 */
export function listStudioDomainEntries(): StudioDomainEntry[] {
  if (!fs.existsSync(CONTENT_DIR)) return [];

  const files = fs
    .readdirSync(CONTENT_DIR)
    .filter((file) => file.endsWith(".json"))
    .sort();

  return files.map((fileName) => {
    const fallbackDomain = fileName.replace(/\.json$/, "");
    const fullPath = path.join(CONTENT_DIR, fileName);

    try {
      const raw = JSON.parse(fs.readFileSync(fullPath, "utf8")) as unknown;
      const parsed = safeParseDomainAtlas(raw);

      if (!parsed.success) {
        return {
          fileName,
          domain: fallbackDomain,
          title: fallbackDomain,
          subtitle: "Lỗi kiểm định Zod",
          valid: false,
          error: parsed.error.issues
            .slice(0, 3)
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join(" | "),
          reviewStatus: "ai-draft",
          published: false,
          stats: { branches: 0, moodboards: 0, artifacts: 0, draftNodes: 0 },
        };
      }

      const atlas = parsed.data;
      return {
        fileName,
        domain: atlas.domain,
        title: atlas.title,
        subtitle: atlas.subtitle,
        valid: true,
        reviewStatus: atlas.meta.reviewStatus ?? "manual",
        published: atlas.meta.published ?? true,
        stats: summarizeNodes(atlas.nodes),
      };
    } catch (err) {
      return {
        fileName,
        domain: fallbackDomain,
        title: fallbackDomain,
        subtitle: "Lỗi đọc JSON",
        valid: false,
        error: err instanceof Error ? err.message : "Invalid JSON",
        reviewStatus: "ai-draft",
        published: false,
        stats: { branches: 0, moodboards: 0, artifacts: 0, draftNodes: 0 },
      };
    }
  });
}

/**
 * Kiểm định bằng Zod và ghi DomainAtlas xuống src/content/<domain>.json.
 */
export function saveDomainAtlas(domain: string, payload: unknown): DomainAtlas {
  if (!/^[a-z0-9-]+$/.test(domain)) {
    throw new Error("Tên domain không hợp lệ (chỉ cho phép a-z, 0-9 và dấu gạch ngang).");
  }

  const validated = DomainAtlasSchema.parse(payload);
  if (validated.domain !== domain) {
    throw new Error(
      `Trường domain ("${validated.domain}") phải khớp với tên file ("${domain}").`,
    );
  }

  fs.mkdirSync(CONTENT_DIR, { recursive: true });
  const targetPath = path.join(CONTENT_DIR, `${domain}.json`);
  fs.writeFileSync(targetPath, JSON.stringify(validated, null, 2) + "\n", "utf8");
  return validated;
}

export class DomainNotFoundError extends Error {
  constructor(domain: string) {
    super(`Không tìm thấy file dữ liệu cho lĩnh vực "${domain}".`);
    this.name = "DomainNotFoundError";
  }
}

/**
 * Xóa vĩnh viễn file src/content/<domain>.json sau khi xác thực tên và đường dẫn tuyệt đối.
 */
export async function deleteDomainAtlas(domain: string): Promise<void> {
  if (!/^[a-z0-9-]+$/.test(domain) || isReservedDomain(domain)) {
    throw new Error("Tên domain không hợp lệ hoặc trùng tên hệ thống.");
  }

  const resolvedContentDir = path.resolve(CONTENT_DIR);
  const targetPath = path.resolve(resolvedContentDir, `${domain}.json`);
  if (
    path.dirname(targetPath) !== resolvedContentDir ||
    !targetPath.startsWith(resolvedContentDir + path.sep)
  ) {
    throw new Error("Đường dẫn file không hợp lệ.");
  }

  if (!fs.existsSync(targetPath)) {
    throw new DomainNotFoundError(domain);
  }

  await fs.promises.unlink(targetPath);
}
