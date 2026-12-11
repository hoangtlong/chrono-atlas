"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { TimelineNode } from "@/lib/schemas/timeline.schema";
import { useZoom } from "./ZoomContext";
import { WarpCanvas } from "./WarpCanvas";

interface VanishingPortalProps {
  renderLayer: (chain: TimelineNode[]) => ReactNode;
}

const ZOOM_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Động cơ chồng lớp 3D điểm tụ (Vanishing-Point Zoom Portal):
 * Dựng song song tầng cũ (outgoing) và tầng mới (incoming) trong không gian perspective 1200px,
 * kết hợp cùng WarpCanvas tia phối cảnh đồng cổ.
 */
export function VanishingPortal({ renderLayer }: VanishingPortalProps) {
  const { currentKey, resolvedChain, outgoingLayer, transitionState } =
    useZoom();
  const prefersReducedMotion = useReducedMotion();

  const { origin, direction, transitionId, status } = transitionState;
  const transformOrigin = `${origin.x}px ${origin.y}px`;
  const hasTransitioned = transitionId > 0 && !prefersReducedMotion;

  const incomingInitial = !hasTransitioned
    ? false
    : direction === "in"
      ? { scale: 0.15, opacity: 0, filter: "blur(6px)" }
      : { scale: 3.5, opacity: 0, filter: "blur(5px)" };

  const outgoingAnimate = prefersReducedMotion
    ? { opacity: 0 }
    : direction === "in"
      ? { scale: 3.8, opacity: 0, filter: "blur(4px)" }
      : { scale: 0.18, opacity: 0, filter: "blur(5px)" };

  return (
    <>
      <div
        id="viewport-stack"
        className="fixed inset-0 overflow-hidden"
        style={{
          perspective: "1200px",
          transformStyle: "preserve-3d",
        }}
      >
        {/* Tầng đang rời đi (Outgoing) */}
        {outgoingLayer ? (
          <motion.div
            key={`out-${outgoingLayer.key || "root"}-${transitionId}`}
            initial={{ scale: 1, opacity: 1, filter: "blur(0px)" }}
            animate={outgoingAnimate}
            transition={{ duration: 0.78, ease: ZOOM_EASE }}
            style={{
              transformOrigin,
              willChange: "transform, opacity, filter",
              backfaceVisibility: "hidden",
            }}
            className="absolute inset-0 w-full h-full overflow-y-auto overflow-x-hidden overscroll-y-contain custom-scroll pointer-events-none"
          >
            {renderLayer(outgoingLayer.chain)}
          </motion.div>
        ) : null}

        {/* Tầng hiện tại (Incoming / Active) */}
        <motion.div
          key={`in-${currentKey || "root"}`}
          initial={incomingInitial}
          animate={{ scale: 1, opacity: 1, filter: "blur(0px)" }}
          transition={{
            duration: hasTransitioned ? 0.78 : 0.25,
            ease: ZOOM_EASE,
          }}
          style={{
            transformOrigin,
            willChange:
              status !== "idle" ? "transform, opacity, filter" : "auto",
            backfaceVisibility: "hidden",
          }}
          className="absolute inset-0 w-full h-full overflow-y-auto overflow-x-hidden overscroll-y-contain custom-scroll"
        >
          {renderLayer(resolvedChain)}
        </motion.div>
      </div>

      <WarpCanvas
        transitionId={transitionId}
        origin={origin}
        direction={direction}
      />
    </>
  );
}
