import type { Metadata } from "next";
import { notFound } from "next/navigation";
import {
  getAllStaticDomainParams,
  getDomainAtlas,
  resolveNodeChain,
} from "@/lib/content/registry";

import type { DomainAtlas, TimelineNode } from "@/lib/schemas/timeline.schema";

function truncateMetaDescription(text: string, maxLength = 190): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLength) return cleaned;
  const sliced = cleaned.slice(0, maxLength);
  const lastSpace = sliced.lastIndexOf(" ");
  return `${(lastSpace > 80 ? sliced.slice(0, lastSpace) : sliced).trim()}…`;
}

function findFirstImageInNodes(nodes: TimelineNode[]): {
  url: string;
  alt: string;
} | null {
  for (const node of nodes) {
    if (node.coverMedia?.url) {
      return { url: node.coverMedia.url, alt: node.coverMedia.alt || node.title };
    }
    if (node.nodeType === "moodboard") {
      const firstArt = node.artifacts.find((a) => Boolean(a.media.url));
      if (firstArt) {
        return { url: firstArt.media.url, alt: firstArt.media.alt || firstArt.title };
      }
    } else {
      const nested = findFirstImageInNodes(node.children);
      if (nested) return nested;
    }
  }
  return null;
}

function resolvePreviewImage(
  atlas: DomainAtlas,
  chain: TimelineNode[],
  currentNode: TimelineNode | null,
): { url: string; alt: string } | null {
  if (currentNode?.coverMedia?.url) {
    return {
      url: currentNode.coverMedia.url,
      alt: currentNode.coverMedia.alt || currentNode.title,
    };
  }

  if (currentNode?.nodeType === "moodboard") {
    const firstArt = currentNode.artifacts.find((a) => Boolean(a.media.url));
    if (firstArt) {
      return {
        url: firstArt.media.url,
        alt: firstArt.media.alt || firstArt.title,
      };
    }
  }

  for (let i = chain.length - 2; i >= 0; i--) {
    const ancestor = chain[i];
    if (ancestor.coverMedia?.url) {
      return {
        url: ancestor.coverMedia.url,
        alt: ancestor.coverMedia.alt || ancestor.title,
      };
    }
  }

  return findFirstImageInNodes(atlas.nodes);
}

export async function generateStaticParams() {
  return getAllStaticDomainParams();
}

export async function generateMetadata({
  params,
}: PageProps<"/[domain]/[[...slug]]">): Promise<Metadata> {
  const { domain, slug } = await params;
  const atlas = getDomainAtlas(domain);
  if (!atlas) {
    return { title: "Không tìm thấy — Chrono Atlas" };
  }

  const resolved = resolveNodeChain(atlas, slug ?? []);
  if (!resolved) {
    return { title: `Không tìm thấy — ${atlas.title}` };
  }

  const previewImage = resolvePreviewImage(
    atlas,
    resolved.chain,
    resolved.currentNode,
  );

  if (!resolved.currentNode) {
    const title = `${atlas.title} — Chrono Atlas`;
    const description = truncateMetaDescription(atlas.description);
    return {
      title,
      description,
      openGraph: {
        type: "website",
        title,
        description,
        images: previewImage
          ? [{ url: previewImage.url, alt: previewImage.alt }]
          : undefined,
      },
      twitter: {
        card: previewImage ? "summary_large_image" : "summary",
        title,
        description,
        images: previewImage ? [previewImage.url] : undefined,
      },
    };
  }

  const node = resolved.currentNode;
  const title = `${node.title} · ${atlas.title} — Chrono Atlas`;
  const rawDescription =
    node.nodeType === "moodboard" && node.article?.lead
      ? node.article.lead
      : node.summary;
  const description = truncateMetaDescription(rawDescription);

  return {
    title,
    description,
    openGraph: {
      type: "article",
      title,
      description,
      images: previewImage
        ? [{ url: previewImage.url, alt: previewImage.alt }]
        : undefined,
    },
    twitter: {
      card: previewImage ? "summary_large_image" : "summary",
      title,
      description,
      images: previewImage ? [previewImage.url] : undefined,
    },
  };
}

/**
 * Trang node động /[domain]/[[...slug]]:
 * Xác thực đường dẫn ở server (gọi notFound() nếu sai), còn nội dung tương tác
 * được đồng bộ và render song song trong AtlasShell của [domain]/layout.tsx.
 */
export default async function DomainNodePage({
  params,
}: PageProps<"/[domain]/[[...slug]]">) {
  const { domain, slug } = await params;
  const atlas = getDomainAtlas(domain);

  if (!atlas) {
    notFound();
  }

  const resolved = resolveNodeChain(atlas, slug ?? []);
  if (!resolved) {
    notFound();
  }

  return null;
}
