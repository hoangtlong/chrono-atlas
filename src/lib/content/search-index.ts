import type { TimelineNode } from "@/lib/schemas/timeline.schema";
import { loadAllAtlases, type LoadAtlasOptions } from "./registry";

export type SearchIndexItemType = "domain" | "era" | "milestone" | "artifact";

export interface SearchIndexItem {
  id: string;
  domain: string;
  domainTitle: string;
  nodeId: string;
  type: SearchIndexItemType;
  title: string;
  subtitle?: string;
  period: string;
  path: string;
  artifactId?: string;
  thumbnailUrl?: string;
}

function collectNodeSearchItems(
  domain: string,
  domainTitle: string,
  nodes: TimelineNode[],
  prefix: string[],
  depth: number,
  out: SearchIndexItem[],
) {
  for (const node of nodes) {
    const slugPath = [...prefix, node.slug];
    const nodeHref = `/${domain}/${slugPath.join("/")}`;

    if (node.nodeType === "timeline") {
      out.push({
        id: `node:${domain}:${node.id}`,
        domain,
        domainTitle,
        nodeId: node.id,
        type: depth === 1 ? "era" : "milestone",
        title: node.title,
        subtitle: node.subtitle,
        period: node.period,
        path: nodeHref,
        thumbnailUrl: node.coverMedia?.url || undefined,
      });

      collectNodeSearchItems(
        domain,
        domainTitle,
        node.children,
        slugPath,
        depth + 1,
        out,
      );
    } else {
      out.push({
        id: `node:${domain}:${node.id}`,
        domain,
        domainTitle,
        nodeId: node.id,
        type: "milestone",
        title: node.title,
        subtitle: node.subtitle ?? node.role,
        period: node.period,
        path: nodeHref,
        thumbnailUrl:
          node.coverMedia?.url ||
          node.artifacts.find((a) => Boolean(a.media.url))?.media.url ||
          undefined,
      });

      for (const artifact of node.artifacts) {
        out.push({
          id: `artifact:${domain}:${node.id}:${artifact.id}`,
          domain,
          domainTitle,
          nodeId: node.id,
          type: "artifact",
          title: artifact.title,
          subtitle: artifact.subtitle ?? node.title,
          period: artifact.period,
          path: `${nodeHref}?artifact=${encodeURIComponent(artifact.id)}`,
          artifactId: artifact.id,
          thumbnailUrl: artifact.media.url || undefined,
        });
      }
    }
  }
}

/**
 * Xây dựng chỉ mục tìm kiếm toàn cục gọn nhẹ từ toàn bộ lĩnh vực trong src/content/,
 * loại bỏ hoàn toàn văn bản dài của article/summary/attributes để giữ payload nhỏ.
 */
export function buildGlobalSearchIndex(
  options: LoadAtlasOptions = {},
): SearchIndexItem[] {
  const registry = loadAllAtlases(options);
  const items: SearchIndexItem[] = [];

  for (const atlas of Object.values(registry)) {
    const firstCoverUrl = atlas.nodes.find((n) => Boolean(n.coverMedia?.url))
      ?.coverMedia?.url;

    items.push({
      id: `domain:${atlas.domain}`,
      domain: atlas.domain,
      domainTitle: atlas.title,
      nodeId: atlas.domain,
      type: "domain",
      title: atlas.title,
      subtitle: atlas.subtitle,
      period: `${atlas.nodes.length} thời kỳ`,
      path: `/${atlas.domain}`,
      thumbnailUrl: firstCoverUrl || undefined,
    });

    collectNodeSearchItems(atlas.domain, atlas.title, atlas.nodes, [], 1, items);
  }

  return items;
}
