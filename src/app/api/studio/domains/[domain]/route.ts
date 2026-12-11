import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import {
  DomainNotFoundError,
  deleteDomainAtlas,
  getDomainAtlas,
  saveDomainAtlas,
} from "@/lib/content/registry";
import { isReservedDomain } from "@/lib/content/tree-utils";
import { safeParseDomainAtlas } from "@/lib/schemas/timeline.schema";

export async function GET(
  _request: NextRequest,
  context: RouteContext<"/api/studio/domains/[domain]">,
) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { domain } = await context.params;
  const atlas = getDomainAtlas(domain, { includeUnpublished: true });

  if (!atlas) {
    return NextResponse.json(
      { error: `Không tìm thấy lĩnh vực "${domain}".` },
      { status: 404 },
    );
  }

  return NextResponse.json({ atlas });
}

export async function PUT(
  request: NextRequest,
  context: RouteContext<"/api/studio/domains/[domain]">,
) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { domain } = await context.params;
  if (!/^[a-z0-9-]+$/.test(domain)) {
    return NextResponse.json(
      { error: "Tên domain không hợp lệ." },
      { status: 400 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Body JSON không hợp lệ." },
      { status: 400 },
    );
  }

  const parsed = safeParseDomainAtlas(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Dữ liệu không đạt kiểm định Zod.",
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 },
    );
  }

  try {
    const saved = saveDomainAtlas(domain, parsed.data);
    revalidatePath("/");
    revalidatePath("/", "layout");
    revalidatePath(`/${domain}`, "layout");
    return NextResponse.json({ ok: true, atlas: saved });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Không thể ghi file JSON.",
      },
      { status: 500 },
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: RouteContext<"/api/studio/domains/[domain]">,
) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const { domain } = await context.params;
  if (!/^[a-z0-9-]+$/.test(domain) || isReservedDomain(domain)) {
    return NextResponse.json(
      { error: "Tên domain không hợp lệ hoặc thuộc route hệ thống." },
      { status: 400 },
    );
  }

  try {
    await deleteDomainAtlas(domain);
    revalidatePath("/");
    revalidatePath("/", "layout");
    revalidatePath(`/${domain}`, "layout");
    return NextResponse.json({ ok: true, deletedDomain: domain });
  } catch (err) {
    if (err instanceof DomainNotFoundError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Không thể xóa file JSON.",
      },
      { status: 500 },
    );
  }
}
