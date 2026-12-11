import { NextResponse } from "next/server";
import { listStudioDomainEntries } from "@/lib/content/registry";

export async function GET() {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const domains = listStudioDomainEntries();
  return NextResponse.json({ domains });
}
