"use client";

import type { TimelineNode } from "@/lib/schemas/timeline.schema";

const preloadedUrls = new Set<string>();

/**
 * Âm thầm preload tối đa 6 ảnh đầu tiên của tầng con khi người dùng hover vào một node
 * để đảm bảo hiệu ứng zoom 3D mượt mà, không bị khựng/trễ hình.
 */
export function preloadNodeChildImages(node: TimelineNode, limit = 6): void {
  if (typeof window === "undefined") return;

  const candidateUrls: string[] = [];

  if (node.nodeType === "timeline") {
    for (const child of node.children) {
      const url = child.coverMedia?.url?.trim();
      if (url) candidateUrls.push(url);
      if (candidateUrls.length >= limit) break;
    }
  } else {
    for (const artifact of node.artifacts) {
      const url = artifact.media.url.trim();
      if (url) candidateUrls.push(url);
      if (candidateUrls.length >= limit) break;
    }
  }

  for (const url of candidateUrls.slice(0, limit)) {
    if (preloadedUrls.has(url)) continue;
    preloadedUrls.add(url);

    const img = new window.Image();
    img.referrerPolicy = "no-referrer";
    img.src = url;
  }
}
