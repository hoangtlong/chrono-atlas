import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";
import { AtlasShell } from "@/components/zoom-engine/AtlasShell";
import { getDomainAtlas } from "@/lib/content/registry";

async function DomainShellLoader({
  params,
  children,
}: {
  params: Promise<{ domain: string }>;
  children: ReactNode;
}) {
  const { domain } = await params;
  const atlas = getDomainAtlas(domain);

  if (!atlas) {
    notFound();
  }

  return <AtlasShell atlas={atlas}>{children}</AtlasShell>;
}

/**
 * Layout theo từng lĩnh vực: giữ AtlasShell (ZoomProvider + VanishingPortal + BreadcrumbBar)
 * luôn mounted xuyên suốt quá trình zoom qua các tầng trong cùng domain.
 */
export default function DomainLayout({
  params,
  children,
}: LayoutProps<"/[domain]">) {
  return (
    <Suspense fallback={<div className="min-h-screen bg-paper" />}>
      <DomainShellLoader params={params}>{children}</DomainShellLoader>
    </Suspense>
  );
}
