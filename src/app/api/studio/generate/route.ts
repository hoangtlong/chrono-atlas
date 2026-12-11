import fs from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSseStreamResponse } from "@/lib/ai/sse-stream";
import { synthesizeDomainAtlas } from "@/lib/ai/synthesizer";
import { saveDomainAtlas } from "@/lib/content/registry";
import { isReservedDomain, summarizeNodes } from "@/lib/content/tree-utils";
import { DomainAtlasSchema } from "@/lib/schemas/timeline.schema";

const GenerateRequestSchema = z.object({
  domain: z
    .string()
    .trim()
    .regex(
      /^[a-z0-9-]+$/,
      "Mã đường dẫn (domain) chỉ được chứa chữ thường a-z, số 0-9 và dấu gạch ngang.",
    ),
  topic: z
    .string()
    .trim()
    .min(3, "Chủ đề phải có ít nhất 3 ký tự."),
  mode: z.enum(["adaptive", "fixed"]).default("adaptive"),
  maxTotalMilestones: z.number().int().min(6).max(40).default(22),
  lang: z.enum(["vi", "en"]).default("vi"),
  eras: z.number().int().min(1).max(8).default(4),
  milestones: z.number().int().min(1).max(6).default(3),
  artifacts: z.number().int().min(1).max(10).default(6),
  overwrite: z.boolean().default(false),
});

export async function POST(request: NextRequest) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (!process.env.GEMINI_API_KEY?.trim()) {
    return NextResponse.json(
      {
        error:
          "Thiếu GEMINI_API_KEY trong biến môi trường (.env.local). Hãy cấu hình key trước khi chạy AI.",
      },
      { status: 500 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Payload JSON không hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = GenerateRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? "Dữ liệu đầu vào không hợp lệ.",
        issues: parsed.error.issues.map((i) => ({
          path: i.path.join("."),
          message: i.message,
        })),
      },
      { status: 400 },
    );
  }

  const {
    domain,
    topic,
    mode,
    maxTotalMilestones,
    lang,
    eras,
    milestones,
    artifacts,
    overwrite,
  } = parsed.data;

  if (isReservedDomain(domain)) {
    return NextResponse.json(
      {
        error: `Mã đường dẫn "${domain}" trùng với route hệ thống. Vui lòng chọn mã khác.`,
      },
      { status: 400 },
    );
  }

  const targetFilePath = path.resolve(
    process.cwd(),
    "src/content",
    `${domain}.json`,
  );
  if (fs.existsSync(targetFilePath) && !overwrite) {
    return NextResponse.json(
      {
        error: `Lĩnh vực "${domain}" đã tồn tại tại src/content/${domain}.json. Hãy đánh dấu "Cho phép ghi đè file cũ" nếu bạn muốn tạo lại.`,
        exists: true,
      },
      { status: 409 },
    );
  }

  return createSseStreamResponse(request, async ({ signal, send }) => {
    const { atlas, mediaStats } = await synthesizeDomainAtlas({
      domain,
      topic,
      mode,
      maxTotalMilestones,
      lang,
      erasCount: eras,
      milestonesPerEra: milestones,
      artifactsPerMilestone: artifacts,
      signal,
      onProgress: send,
    });

    if (signal.aborted) return;

    send({
      stage: "validate",
      message: `Đang lưu src/content/${domain}.json và làm mới bộ nhớ đệm...`,
      percent: 98,
    });

    const validated = DomainAtlasSchema.parse(atlas);
    saveDomainAtlas(domain, validated);

    try {
      revalidatePath("/");
      revalidatePath(`/${domain}`, "layout");
    } catch {
      // Bỏ qua nếu không ở ngữ cảnh cache Next.js
    }

    const counts = summarizeNodes(validated.nodes);
    send({
      stage: "done",
      message: `Hoàn tất tạo "${validated.title}" (${counts.branches} thời kỳ, ${counts.moodboards} cột mốc, ${counts.artifacts} tư liệu).`,
      percent: 100,
      summary: {
        domain: validated.domain,
        title: validated.title,
        erasCount: counts.branches,
        milestonesCount: counts.moodboards,
        artifactsCount: counts.artifacts,
        resolvedImages: mediaStats.resolvedCount,
        totalImages: mediaStats.totalQueries,
      },
    });
  });
}
