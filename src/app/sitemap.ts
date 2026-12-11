import fs from "node:fs";
import path from "node:path";
import type { MetadataRoute } from "next";
import { collectAllSlugPaths, loadAllAtlases } from "@/lib/content/registry";
import { getSiteBaseUrl } from "@/lib/seo/site-url";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getSiteBaseUrl();
  const publishedAtlases = loadAllAtlases({ includeUnpublished: false });
  const contentDir = path.resolve(process.cwd(), "src/content");

  const entries: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      changeFrequency: "weekly",
      priority: 1,
    },
  ];

  for (const atlas of Object.values(publishedAtlases)) {
    const filePath = path.join(contentDir, `${atlas.domain}.json`);
    const lastModified = fs.existsSync(filePath)
      ? fs.statSync(filePath).mtime
      : undefined;

    entries.push({
      url: `${baseUrl}/${atlas.domain}`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.9,
    });

    for (const slugPath of collectAllSlugPaths(atlas.nodes)) {
      entries.push({
        url: `${baseUrl}/${atlas.domain}/${slugPath.join("/")}`,
        lastModified,
        changeFrequency: "monthly",
        priority: slugPath.length === 1 ? 0.8 : 0.7,
      });
    }
  }

  return entries;
}
