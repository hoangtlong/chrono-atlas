import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import {
  synthesizeDomainAtlas,
  type SynthesizeMode,
} from "../src/lib/ai/synthesizer";

dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

function parseCliArgs(argv: string[]): Record<string, string | boolean> {
  const result: Record<string, string | boolean> = {};

  for (const arg of argv) {
    if (!arg.startsWith("--")) continue;
    const trimmed = arg.slice(2);
    const eqIndex = trimmed.indexOf("=");
    if (eqIndex === -1) {
      result[trimmed] = true;
    } else {
      const key = trimmed.slice(0, eqIndex);
      const val = trimmed.slice(eqIndex + 1).replace(/^["']|["']$/g, "");
      result[key] = val;
    }
  }

  return result;
}

function printUsage() {
  console.log(`
Cách dùng:
  npm run ai:gen -- --domain="architecture" --topic="Lịch sử Kiến trúc Gỗ Nhật Bản" --lang="vi"

Tham số tùy chọn:
  --mode=adaptive|fixed              Chế độ phân kỳ (mặc định: adaptive)
  --max-milestones=22                Trần tổng cột mốc ở chế độ adaptive
  --model="gemini-3.5-flash-lite"    Model Gemini sử dụng (hoặc đặt biến GEMINI_MODEL)
  --eras=4                           Số thời kỳ (chỉ áp dụng khi --mode=fixed)
  --milestones=3                     Số cột mốc mỗi thời kỳ (khi --mode=fixed)
  --artifacts=6                      Số tư liệu mỗi cột mốc (khi --mode=fixed)
  --dry-run                          Chạy thử không ghi file ra src/content/
`);
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));

  if (args.help || !args.domain || !args.topic) {
    printUsage();
    process.exit(args.help ? 0 : 1);
  }

  const domain = String(args.domain);
  const topic = String(args.topic);
  const modeArg = typeof args.mode === "string" ? args.mode : "adaptive";
  const mode: SynthesizeMode = modeArg === "fixed" ? "fixed" : "adaptive";
  const maxTotalMilestones = args["max-milestones"]
    ? Number(args["max-milestones"])
    : 22;
  const lang = typeof args.lang === "string" ? args.lang : "vi";
  const model =
    typeof args.model === "string"
      ? args.model
      : process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const erasCount = args.eras ? Number(args.eras) : 4;
  const milestonesPerEra = args.milestones ? Number(args.milestones) : 3;
  const artifactsPerMilestone = args.artifacts ? Number(args.artifacts) : 6;
  const dryRun = Boolean(args["dry-run"]);

  const startedAt = Date.now();
  console.log(`\n=== CHRONO ATLAS AI SYNTHESIZER (${mode.toUpperCase()}) ===`);
  console.log(`Domain: ${domain} | Topic: "${topic}" | Lang: ${lang}`);

  const { atlas, mediaStats } = await synthesizeDomainAtlas({
    domain,
    topic,
    mode,
    maxTotalMilestones,
    lang,
    model,
    erasCount,
    milestonesPerEra,
    artifactsPerMilestone,
    onProgress: (ev) => {
      const pct = ev.percent !== undefined ? `${ev.percent}%` : "--";
      const progressTag =
        ev.current !== undefined && ev.total !== undefined
          ? ` (${ev.current}/${ev.total})`
          : "";
      console.log(`[${ev.stage.toUpperCase()} · ${pct}${progressTag}] ${ev.message}`);
    },
  });

  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(
    `\nHoàn tất trong ${elapsedSec}s — Ảnh thật: ${mediaStats.resolvedCount}/${mediaStats.totalQueries} (Wikipedia: ${mediaStats.bySource.wikipedia}, Wikimedia: ${mediaStats.bySource.wikimedia}, Met: ${mediaStats.bySource.met}, Khử trùng thay thế: ${mediaStats.dedupedAlternatesCount}, Fallback: ${mediaStats.fallbackCount}).`,
  );

  if (dryRun) {
    console.log("[DRY RUN] Không ghi tệp JSON.");
    return;
  }

  const outPath = path.resolve(process.cwd(), "src/content", `${atlas.domain}.json`);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(atlas, null, 2) + "\n", "utf8");
  console.log(`Đã lưu bản nháp kiểm định Zod tại: ${outPath}`);
  console.log(`Hãy mở http://localhost:3000/studio trong chế độ dev để kiểm duyệt và chuyển sang "ai-verified".\n`);
}

main().catch((err) => {
  console.error("\n[LỖI AI SYNTHESIZER]", err instanceof Error ? err.message : err);
  process.exit(1);
});
