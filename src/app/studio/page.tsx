import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StudioWorkspace } from "@/components/studio/StudioWorkspace";

export const metadata: Metadata = {
  title: "Local Studio — Chrono Atlas",
  description: "Công cụ kiểm duyệt và biên tập nội dung nội bộ (Development only).",
};

export default function StudioPage() {
  if (process.env.NODE_ENV !== "development") {
    notFound();
  }

  return <StudioWorkspace />;
}
