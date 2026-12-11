import type {
  DomainAtlas,
  ReviewStatus,
  TimelineNode,
} from "@/lib/schemas/timeline.schema";

export interface DomainSummary {
  domain: string;
  title: string;
  subtitle: string;
  description: string;
  reviewStatus?: ReviewStatus;
  published?: boolean;
  coverImage?: {
    url: string;
    alt: string;
    palette?: string[];
  };
  stats: {
    branches: number;
    moodboards: number;
    artifacts: number;
    draftNodes: number;
  };
}

export interface ResolvedNodeChain {
  chain: TimelineNode[];
  currentNode: TimelineNode | null;
}

export function summarizeNodes(nodes: TimelineNode[]) {
  return nodes.reduce(
    (acc, node) => {
      if (node.meta.reviewStatus === "ai-draft") {
        acc.draftNodes += 1;
      }

      if (node.nodeType === "timeline") {
        acc.branches += 1;
        const sub = summarizeNodes(node.children);
        acc.branches += sub.branches;
        acc.moodboards += sub.moodboards;
        acc.artifacts += sub.artifacts + (node.artifacts?.length ?? 0);
        acc.draftNodes += sub.draftNodes;
      } else {
        acc.moodboards += 1;
        acc.artifacts += node.artifacts.length;
      }
      return acc;
    },
    { branches: 0, moodboards: 0, artifacts: 0, draftNodes: 0 },
  );
}

/**
 * Duyệt đệ quy chuỗi slug để lấy chuỗi node từ gốc tới tầng đang xem.
 * An toàn cho Client Component (không phụ thuộc Node.js fs).
 */
export function resolveNodeChain(
  atlas: DomainAtlas,
  slugs: string[],
): ResolvedNodeChain | null {
  if (slugs.length === 0) {
    return { chain: [], currentNode: null };
  }

  const chain: TimelineNode[] = [];
  let candidates: TimelineNode[] = atlas.nodes;

  for (const segment of slugs) {
    const match = candidates.find((node) => node.slug === segment);
    if (!match) {
      return null;
    }
    chain.push(match);
    candidates = match.nodeType === "timeline" ? match.children : [];
  }

  return {
    chain,
    currentNode: chain[chain.length - 1] ?? null,
  };
}

/**
 * Thu thập toàn bộ đường dẫn slug hợp lệ theo chiều sâu để phục vụ generateStaticParams.
 */
export function collectAllSlugPaths(
  nodes: TimelineNode[],
  prefix: string[] = [],
): string[][] {
  const paths: string[][] = [];

  for (const node of nodes) {
    const nextPath = [...prefix, node.slug];
    paths.push(nextPath);

    if (node.nodeType === "timeline") {
      paths.push(...collectAllSlugPaths(node.children, nextPath));
    }
  }

  return paths;
}

/**
 * Chuẩn hóa chuỗi tiếng Việt về dạng không dấu chữ thường để phục vụ tìm kiếm nhanh.
 */
export function normalizeVietnameseSearch(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();
}

/**
 * Chuẩn hóa chuỗi bất kỳ (kể cả tiếng Việt có dấu) thành slug ASCII kebab-case [a-z0-9-]+.
 * An toàn cho cả Client Component lẫn Server/CLI.
 */
export function toAsciiKebabSlug(input: string, fallback = "node"): string {
  const ascii = normalizeVietnameseSearch(input)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");

  return ascii || fallback;
}

export const RESERVED_DOMAINS = new Set([
  "studio",
  "api",
  "_next",
  "favicon",
  "robots",
  "sitemap",
]);

export function isReservedDomain(domain: string): boolean {
  return RESERVED_DOMAINS.has(domain.trim().toLowerCase());
}
