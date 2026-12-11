"use client";

import { useCallback, type ReactNode } from "react";
import type { DomainAtlas, TimelineNode } from "@/lib/schemas/timeline.schema";
import { SpontaneousGrid } from "@/components/moodboard/SpontaneousGrid";
import { EditorialTimeline } from "@/components/timeline/EditorialTimeline";
import { MacroTimeline } from "@/components/timeline/MacroTimeline";
import { BreadcrumbBar } from "./BreadcrumbBar";
import { VanishingPortal } from "./VanishingPortal";
import { ZoomProvider, useZoom } from "./ZoomContext";

function AtlasViewport({ children }: { children: ReactNode }) {
  const { atlas, isValidRoute } = useZoom();

  const renderLayer = useCallback(
    (chain: TimelineNode[]) => {
      if (chain.length === 0) {
        return <MacroTimeline atlas={atlas} />;
      }

      const active = chain[chain.length - 1];
      const parent = chain.length >= 2 ? chain[chain.length - 2] : null;

      if (active.nodeType === "timeline") {
        return (
          <EditorialTimeline node={active} levelDepth={chain.length + 1} />
        );
      }

      return <SpontaneousGrid node={active} parentNode={parent} />;
    },
    [atlas],
  );

  // Khi URL không hợp lệ (404), không phủ VanishingPortal fixed inset-0 để trang not-found hiển thị bình thường.
  if (!isValidRoute) {
    return <>{children}</>;
  }

  return (
    <>
      <BreadcrumbBar />
      <VanishingPortal renderLayer={renderLayer} />
      {children}
    </>
  );
}

/**
 * Vỏ điều phối trung tâm gắn tại src/app/[domain]/layout.tsx,
 * giữ ZoomProvider và VanishingPortal luôn ổn định khi chuyển tầng qua URL.
 */
export function AtlasShell({
  atlas,
  children,
}: {
  atlas: DomainAtlas;
  children: ReactNode;
}) {
  return (
    <ZoomProvider atlas={atlas}>
      <AtlasViewport>{children}</AtlasViewport>
    </ZoomProvider>
  );
}
