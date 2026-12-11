import { NextResponse, type NextRequest } from "next/server";
import { searchMediaCandidates } from "@/lib/ai/media-resolver";

export async function GET(request: NextRequest) {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const query = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (!query) {
    return NextResponse.json(
      { error: "Thiếu tham số truy vấn ?q=..." },
      { status: 400 },
    );
  }

  const candidates = await searchMediaCandidates(query, 8);
  return NextResponse.json({ candidates });
}
