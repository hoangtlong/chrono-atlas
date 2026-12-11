import fs from "node:fs";
import path from "node:path";
import { parseDomainAtlas, type TimelineNode } from "../src/lib/schemas/timeline.schema.ts";

interface Counts {
  timelineNodes: number;
  moodboardNodes: number;
  artifacts: number;
}

function countNodes(nodes: TimelineNode[]): Counts {
  return nodes.reduce<Counts>(
    (acc, node) => {
      if (node.nodeType === "timeline") {
        acc.timelineNodes += 1;
        const sub = countNodes(node.children);
        acc.timelineNodes += sub.timelineNodes;
        acc.moodboardNodes += sub.moodboardNodes;
        acc.artifacts += sub.artifacts + (node.artifacts?.length ?? 0);
      } else {
        acc.moodboardNodes += 1;
        acc.artifacts += node.artifacts.length;
      }
      return acc;
    },
    { timelineNodes: 0, moodboardNodes: 0, artifacts: 0 },
  );
}

const contentDir = path.resolve(process.cwd(), "src/content");
const files = fs
  .readdirSync(contentDir)
  .filter((file) => file.endsWith(".json"));

if (files.length === 0) {
  console.error("Không tìm thấy tệp JSON nào trong src/content/.");
  process.exit(1);
}

for (const file of files) {
  const fullPath = path.join(contentDir, file);
  const raw = JSON.parse(fs.readFileSync(fullPath, "utf8")) as unknown;
  const parsed = parseDomainAtlas(raw);
  const stats = countNodes(parsed.nodes);

  console.log(
    `[OK] ${file} (${parsed.domain}) — ${stats.timelineNodes} timeline nodes, ${stats.moodboardNodes} moodboard nodes, ${stats.artifacts} artifacts.`,
  );
}
