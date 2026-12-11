"use client";

import { useEffect, useRef } from "react";
import type { VanishingOrigin, ZoomDirection } from "./ZoomContext";

interface WarpCanvasProps {
  transitionId: number;
  origin: VanishingOrigin;
  direction: ZoomDirection;
}

/**
 * Canvas toàn màn hình vẽ 24 tia phối cảnh hướng tâm và 3 vòng đồng tâm
 * màu đồng cổ (#9A7B4F) tỏa ra khi zoom-in hoặc hút vào điểm tụ khi zoom-out.
 */
export function WarpCanvas({
  transitionId,
  origin,
  direction,
}: WarpCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    if (transitionId === 0) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId: number | null = null;
    const duration = 760;
    const startTime = performance.now();
    const ox = origin.x;
    const oy = origin.y;
    const maxR = Math.hypot(
      Math.max(ox, window.innerWidth - ox),
      Math.max(oy, window.innerHeight - oy),
    );
    const rayCount = 24;

    const frame = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      const alpha = Math.sin(t * Math.PI) * 0.28;

      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

      if (alpha > 0.005) {
        const progress = direction === "in" ? ease : 1 - ease;

        // 1. Các vòng đồng tâm mảnh màu đồng cổ
        for (let i = 0; i < 3; i++) {
          const ringProgress = (progress + i * 0.24) % 1;
          const r = 20 + ringProgress * maxR * 0.85;
          ctx.beginPath();
          ctx.arc(ox, oy, r, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(154, 123, 79, ${alpha * (1 - ringProgress * 0.6)})`;
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }

        // 2. Các tia phối cảnh hướng tâm siêu mảnh
        ctx.strokeStyle = `rgba(154, 123, 79, ${alpha * 0.85})`;
        ctx.lineWidth = 0.7;
        for (let i = 0; i < rayCount; i++) {
          const angle = (i / rayCount) * Math.PI * 2;
          const innerR = 30 + progress * 140;
          const outerR = innerR + 90 + progress * maxR * 0.45;
          ctx.beginPath();
          ctx.moveTo(
            ox + Math.cos(angle) * innerR,
            oy + Math.sin(angle) * innerR,
          );
          ctx.lineTo(
            ox + Math.cos(angle) * outerR,
            oy + Math.sin(angle) * outerR,
          );
          ctx.stroke();
        }
      }

      if (t < 1) {
        animId = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        animId = null;
      }
    };

    animId = requestAnimationFrame(frame);

    return () => {
      if (animId !== null) cancelAnimationFrame(animId);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    };
  }, [transitionId, origin.x, origin.y, direction]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="fixed inset-0 w-full h-full pointer-events-none z-35"
    />
  );
}
