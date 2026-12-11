import fs from "node:fs";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createSseStreamResponse } from "@/lib/ai/sse-stream";
import { expandDomainAtlas } from "@/lib/ai/synthesizer";
import { isReservedDomain } from "@/lib/content/tree-utils";

const ExpandRequestSchema = z.object({
  domain: z
    .string()
    .trim()
    .regex(
      /^[a-z0-9-]+$/,
      "Mã đường dẫn (domain) chỉ được chứa chữ thường a-z, số 0-9 và dấu gạch ngang.",
    ),
  targetType: z.enum(["domain", "timeline", "moodboard", "article"]),
  targetNodeId: z.string().trim().optional(),
  count: z.number().int().min(1).max(4).optional(),
  hint: z.string().trim().optional(),
  lang: z.enum(["vi", "en"]).default("vi"),
  currentAtlas: z.unknown().optional(),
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

  const parsed = ExpandRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? "Dữ liệu đầu vào không hợp lệ.",
      },
      { status: 400 },
    );
  }

  const { domain, targetType, targetNodeId, count, hint, lang, currentAtlas } =
    parsed.data;

  if (isReservedDomain(domain)) {
    return NextResponse.json(
      {
        error: `Mã đường dẫn "${domain}" trùng với route hệ thống. Không thể mở rộng.`,
      },
      { status: 400 },
    );
  }

  if (targetType !== "domain" && !targetNodeId) {
    return NextResponse.json(
      { error: "Thiếu targetNodeId cho chế độ mở rộng nhánh/cột mốc." },
      { status: 400 },
    );
  }

  // Nếu client truyền currentAtlas thì dùng mềm dẻo để lấy danh sách tên/slug/URL chống trùng
  // (tránh lỗi cứng khi người dùng đang gõ dở ở một node khác); nếu không truyền thì đọc từ file.
  let atlasSnapshot: unknown = currentAtlas;
  if (!atlasSnapshot) {
    const filePath = path.resolve(
      process.cwd(),
      "src/content",
      `${domain}.json`,
    );
    if (!fs.existsSync(filePath)) {
      return NextResponse.json(
        { error: `Không tìm thấy lĩnh vực "${domain}".` },
        { status: 404 },
      );
    }
    try {
      atlasSnapshot = JSON.parse(fs.readFileSync(filePath, "utf8")) as unknown;
    } catch {
      return NextResponse.json(
        { error: `Không thể đọc tệp src/content/${domain}.json.` },
        { status: 500 },
      );
    }
  }

  return createSseStreamResponse(request, async ({ signal, send }) => {
    const result = await expandDomainAtlas({
      domain,
      currentAtlas: atlasSnapshot,
      targetType,
      targetNodeId,
      count,
      hint,
      lang,
      signal,
      onProgress: send,
    });

    if (signal.aborted) return;

    const addedCount =
      result.targetType === "moodboard"
        ? (result.newArtifacts?.length ?? 0)
        : result.targetType === "article"
          ? (result.newArticle?.sections.length ?? 0)
          : (result.newNodes?.length ?? 0);

    const doneMessage =
      result.targetType === "article"
        ? `Đã soạn xong bài khảo cứu (${addedCount} mục nội dung). Kiểm tra rồi bấm "Lưu thay đổi" để lưu JSON.`
        : `Đã sinh thêm ${addedCount} mục mới (trạng thái ai-draft). Kiểm tra rồi bấm "Lưu thay đổi" để ghi xuống JSON.`;

    send({
      stage: "done",
      message: doneMessage,
      percent: 100,
      expandResult: {
        targetType: result.targetType,
        targetNodeId: result.targetNodeId,
        newNodes: result.newNodes,
        newArtifacts: result.newArtifacts,
        newArticle: result.newArticle,
        resolvedImages: result.mediaStats.resolvedCount,
        totalImages: result.mediaStats.totalQueries,
      },
    });
  });
}
