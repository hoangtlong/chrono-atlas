"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import { useParams, useRouter } from "next/navigation";
import { resolveNodeChain } from "@/lib/content/tree-utils";
import type { DomainAtlas, TimelineNode } from "@/lib/schemas/timeline.schema";

export interface VanishingOrigin {
  x: number;
  y: number;
}

export type ZoomDirection = "in" | "out";
export type TransitionStatus = "idle" | "zooming-in" | "zooming-out";

export interface TransitionState {
  status: TransitionStatus;
  direction: ZoomDirection;
  origin: VanishingOrigin;
  transitionId: number;
}

export interface LayerSnapshot {
  key: string;
  slugs: string[];
  chain: TimelineNode[];
}

interface PendingNav {
  targetKey: string;
  direction: ZoomDirection;
  origin: VanishingOrigin;
}

interface PortalState {
  active: LayerSnapshot;
  outgoing: LayerSnapshot | null;
  transition: TransitionState;
}

interface ZoomContextValue {
  atlas: DomainAtlas;
  currentSlugs: string[];
  currentKey: string;
  resolvedChain: TimelineNode[];
  activeNode: TimelineNode | null;
  depth: number;
  isValidRoute: boolean;
  transitionState: TransitionState;
  outgoingLayer: LayerSnapshot | null;
  isLightboxOpen: boolean;
  setLightboxOpen: (open: boolean) => void;
  zoomInto: (slugSegment: string, evt?: MouseEvent<HTMLElement>) => void;
  zoomToDepth: (targetDepth: number, evt?: MouseEvent<HTMLElement>) => void;
  zoomOut: () => void;
}

const ZoomContext = createContext<ZoomContextValue | null>(null);

function getViewportCenter(): VanishingOrigin {
  if (typeof window === "undefined") {
    return { x: 640, y: 360 };
  }
  return {
    x: Math.round(window.innerWidth / 2),
    y: Math.round(window.innerHeight / 2),
  };
}

function getClickOrigin(evt?: MouseEvent<HTMLElement>): VanishingOrigin {
  if (evt?.currentTarget) {
    const rect = evt.currentTarget.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return {
        x: Math.round(rect.left + rect.width / 2),
        y: Math.round(rect.top + rect.height / 2),
      };
    }
  }
  return getViewportCenter();
}

const TRANSITION_DURATION_MS = 780;

export function ZoomProvider({
  atlas,
  children,
}: {
  atlas: DomainAtlas;
  children: ReactNode;
}) {
  const params = useParams<{ domain?: string; slug?: string[] }>();
  const router = useRouter();

  const rawSlug = params?.slug;
  const currentKey = Array.isArray(rawSlug) ? rawSlug.join("/") : "";

  const currentSlugs = useMemo(
    () => (currentKey ? currentKey.split("/") : []),
    [currentKey],
  );

  const resolved = useMemo(
    () => resolveNodeChain(atlas, currentSlugs),
    [atlas, currentSlugs],
  );

  const isValidRoute = resolved !== null;
  const resolvedChain = useMemo(() => resolved?.chain ?? [], [resolved]);
  const activeNode = resolved?.currentNode ?? null;
  const depth = resolvedChain.length + 1;

  const [isLightboxOpen, setLightboxOpen] = useState(false);
  const [originHistory, setOriginHistory] = useState<
    Record<number, VanishingOrigin>
  >({});
  const [pendingNav, setPendingNav] = useState<PendingNav | null>(null);
  const [portalState, setPortalState] = useState<PortalState>(() => ({
    active: { key: currentKey, slugs: currentSlugs, chain: resolvedChain },
    outgoing: null,
    transition: {
      status: "idle",
      direction: "in",
      origin: { x: 640, y: 360 },
      transitionId: 0,
    },
  }));

  // Đồng bộ snapshot chuyển tầng ngay khi URL thay đổi (bao gồm cả nút Back/Forward)
  if (portalState.active.key !== currentKey) {
    const prev = portalState.active;
    const nextActive: LayerSnapshot = {
      key: currentKey,
      slugs: currentSlugs,
      chain: resolvedChain,
    };

    if (!isValidRoute) {
      setPortalState({
        active: nextActive,
        outgoing: null,
        transition: { ...portalState.transition, status: "idle" },
      });
      if (pendingNav !== null) {
        setPendingNav(null);
      }
    } else {
      const matchesPending =
        pendingNav !== null && pendingNav.targetKey === currentKey;
      const prevDepth = prev.chain.length + 1;
      const direction: ZoomDirection = matchesPending
        ? pendingNav.direction
        : depth >= prevDepth
          ? "in"
          : "out";

      const origin: VanishingOrigin = matchesPending
        ? pendingNav.origin
        : direction === "out"
          ? (originHistory[depth] ?? getViewportCenter())
          : (originHistory[prevDepth] ?? getViewportCenter());

      if (matchesPending) {
        setPendingNav(null);
      }

      setPortalState({
        active: nextActive,
        outgoing: prev,
        transition: {
          status: direction === "in" ? "zooming-in" : "zooming-out",
          direction,
          origin,
          transitionId: portalState.transition.transitionId + 1,
        },
      });
    }
  }

  // Dọn dẹp outgoingLayer sau khi hoạt ảnh 780ms kết thúc
  const activeTransitionId = portalState.transition.transitionId;
  const activeTransitionStatus = portalState.transition.status;

  useEffect(() => {
    if (activeTransitionStatus === "idle") return;

    const timer = setTimeout(() => {
      setPortalState((curr) =>
        curr.transition.transitionId === activeTransitionId
          ? {
              ...curr,
              outgoing: null,
              transition: { ...curr.transition, status: "idle" },
            }
          : curr,
      );
    }, TRANSITION_DURATION_MS);

    return () => clearTimeout(timer);
  }, [activeTransitionId, activeTransitionStatus]);

  const navigateToSlugs = useCallback(
    (
      nextSlugs: string[],
      direction: ZoomDirection,
      origin: VanishingOrigin,
    ) => {
      const targetKey = nextSlugs.join("/");
      if (targetKey === currentKey) return;

      setPendingNav({ targetKey, direction, origin });
      const targetUrl =
        nextSlugs.length > 0
          ? `/${atlas.domain}/${targetKey}`
          : `/${atlas.domain}`;
      router.push(targetUrl);
    },
    [atlas.domain, currentKey, router],
  );

  const zoomInto = useCallback(
    (slugSegment: string, evt?: MouseEvent<HTMLElement>) => {
      if (portalState.transition.status !== "idle") return;
      const origin = getClickOrigin(evt);
      setOriginHistory((prev) => ({ ...prev, [depth]: origin }));
      navigateToSlugs([...currentSlugs, slugSegment], "in", origin);
    },
    [currentSlugs, depth, navigateToSlugs, portalState.transition.status],
  );

  const zoomToDepth = useCallback(
    (targetDepth: number, evt?: MouseEvent<HTMLElement>) => {
      if (portalState.transition.status !== "idle") return;
      if (targetDepth < 1 || targetDepth === depth) return;

      const direction: ZoomDirection = targetDepth < depth ? "out" : "in";
      const nextSlugs = currentSlugs.slice(0, targetDepth - 1);
      const origin =
        direction === "out"
          ? (originHistory[targetDepth] ?? getViewportCenter())
          : getClickOrigin(evt);

      navigateToSlugs(nextSlugs, direction, origin);
    },
    [
      currentSlugs,
      depth,
      navigateToSlugs,
      originHistory,
      portalState.transition.status,
    ],
  );

  const zoomOut = useCallback(() => {
    if (depth <= 1 || portalState.transition.status !== "idle") return;
    const targetDepth = depth - 1;
    const nextSlugs = currentSlugs.slice(0, targetDepth - 1);
    const origin = originHistory[targetDepth] ?? getViewportCenter();
    navigateToSlugs(nextSlugs, "out", origin);
  }, [
    currentSlugs,
    depth,
    navigateToSlugs,
    originHistory,
    portalState.transition.status,
  ]);

  const value = useMemo<ZoomContextValue>(
    () => ({
      atlas,
      currentSlugs,
      currentKey,
      resolvedChain,
      activeNode,
      depth,
      isValidRoute,
      transitionState: portalState.transition,
      outgoingLayer: portalState.outgoing,
      isLightboxOpen,
      setLightboxOpen,
      zoomInto,
      zoomToDepth,
      zoomOut,
    }),
    [
      atlas,
      currentSlugs,
      currentKey,
      resolvedChain,
      activeNode,
      depth,
      isValidRoute,
      portalState.transition,
      portalState.outgoing,
      isLightboxOpen,
      zoomInto,
      zoomToDepth,
      zoomOut,
    ],
  );

  return <ZoomContext.Provider value={value}>{children}</ZoomContext.Provider>;
}

export function useZoom() {
  const ctx = useContext(ZoomContext);
  if (!ctx) {
    throw new Error("useZoom phải được gọi bên trong ZoomProvider.");
  }
  return ctx;
}
