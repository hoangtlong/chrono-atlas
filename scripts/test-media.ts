import {
  resolveAtlasMedia,
  searchMediaWithDiagnostics,
} from "../src/lib/ai/media-resolver";
import type { DomainAtlas } from "../src/lib/schemas/timeline.schema";

const DEFAULT_SAMPLE_QUERIES = [
  "Hōryū-ji",
  "Kinkaku-ji",
  "Kiyomizu-dera",
  "Byōdō-in",
  "Mona Lisa",
];

const SAME_MONUMENT_QUERIES = [
  "Horyu-ji five-story pagoda",
  "Horyu-ji Kondo",
  "Yumedono",
  "Horyu-ji Nandaimon",
];

async function testSameMonumentDedup(queries: string[], label: string) {
  console.log(`\n=== KIỂM CHỨNG CHỐNG TRÙNG (${label}) ===`);

  const mockAtlas: DomainAtlas = {
    domain: "test-dedup",
    title: "Test Dedup",
    subtitle: "Test",
    description: "Test",
    meta: { source: "test" },
    nodes: [
      {
        id: "era-1",
        domain: "test-dedup",
        slug: "era-1",
        title: "Era 1",
        period: "600",
        summary: "Test",
        importance: 4,
        nodeType: "timeline",
        meta: { source: "test" },
        children: [
          {
            id: "horyu-ji",
            domain: "test-dedup",
            slug: "horyu-ji",
            title: "Horyu-ji",
            period: "607",
            summary: "Test",
            importance: 5,
            nodeType: "moodboard",
            coverMedia: {
              url: "",
              alt: "Hōryū-ji",
              aspectRatio: 1.5,
              visualWeight: 5,
              imageSearchQuery: "Hōryū-ji",
            },
            meta: { source: "test" },
            artifacts: queries.map((q, idx) => ({
              id: `art-${idx + 1}`,
              title: q,
              period: "607",
              summary: "Test",
              media: {
                url: "",
                alt: q,
                aspectRatio: 1.33,
                visualWeight: idx === 0 ? 5 : 3,
                imageSearchQuery: q,
              },
              attributes: [{ label: "Type", value: "Architecture" }],
            })),
          },
        ],
      },
    ],
  };

  const { atlas, stats } = await resolveAtlasMedia(mockAtlas, (msg) =>
    console.log(msg),
  );

  const milestone =
    atlas.nodes[0].nodeType === "timeline" ? atlas.nodes[0].children[0] : null;
  const artifacts =
    milestone && milestone.nodeType === "moodboard" ? milestone.artifacts : [];

  const urls = artifacts.map((a) => a.media.url).filter(Boolean);
  const uniqueUrls = new Set(urls);

  console.log("\nDanh sách URL cho 4 hiện vật:");
  artifacts.forEach((a, i) => {
    console.log(`  #${i + 1} [${a.media.imageSearchQuery}] -> ${a.media.url || "(EMPTY)"}`);
  });

  console.log(
    `Tổng ảnh có URL: ${urls.length}/${queries.length} | URL duy nhất: ${uniqueUrls.size}/${urls.length} | Số lượt đổi ảnh khử trùng: ${stats.dedupedAlternatesCount}`,
  );

  if (urls.length < queries.length || uniqueUrls.size !== queries.length) {
    throw new Error(
      `Kiểm chứng thất bại cho "${label}": chỉ có ${uniqueUrls.size}/${queries.length} URL khác nhau.`,
    );
  }
}

async function main() {
  const cliQueries = process.argv.slice(2).filter((arg) => !arg.startsWith("-"));
  const queries =
    cliQueries.length > 0 ? cliQueries : DEFAULT_SAMPLE_QUERIES;

  console.log(`\n=== CHRONO ATLAS MEDIA RESOLVER TEST (${queries.length} queries) ===\n`);

  let resolvedCount = 0;

  for (const query of queries) {
    const outcome = await searchMediaWithDiagnostics(query, 8);
    const top = outcome.candidates[0];

    if (top) {
      resolvedCount += 1;
      const simplifiedNote = outcome.usedSimplifiedQuery
        ? ` [simplified: "${outcome.usedSimplifiedQuery}"]`
        : "";
      console.log(
        `[OK] "${query}" -> primary=${outcome.sourceTag} (${outcome.candidates.length} candidates)${simplifiedNote}`,
      );
      console.log(`     Top:  ${top.title} (${top.width}x${top.height}, AR ${top.aspectRatio})`);
      console.log(`     URL:  ${top.url}\n`);
    } else {
      console.log(`[MISS] "${query}" -> source=none (0 hits)`);
      if (outcome.diagnostics.length > 0) {
        console.log(`       Diag: ${outcome.diagnostics.join(" | ")}`);
      }
      console.log("");
    }
  }

  console.log(`Kết quả tìm đơn lẻ: ${resolvedCount}/${queries.length} từ khóa có ứng viên.`);

  // Kiểm chứng 4 từ khóa thuộc cùng 1 công trình (trường hợp bình thường & trường hợp AI lặp query)
  await testSameMonumentDedup(
    SAME_MONUMENT_QUERIES,
    "4 bộ phận riêng của Hōryū-ji",
  );
  await testSameMonumentDedup(
    ["Hōryū-ji", "Hōryū-ji", "Hōryū-ji", "Hōryū-ji"],
    "4 từ khóa trùng hệt nhau (worst-case)",
  );

  console.log("\n[PASS] Tất cả kiểm chứng chống trùng lặp ảnh đều đạt 100%.\n");
}

main().catch((err) => {
  console.error("Test media error:", err);
  process.exit(1);
});
