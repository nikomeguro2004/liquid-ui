"use client";

import { useCallback, useEffect, useRef } from "react";
import { useCursorStateRef, useInteractionFrame } from "./InteractionContext";

type TrailPoint = {
  x: number;
  y: number;
  opacity: number;
  width: number;
};

export function CursorTrailLayer() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawRef = useRef<(() => void) | null>(null);
  const trailRef = useRef<TrailPoint[]>([]);
  const cursorRef = useCursorStateRef();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    const context = canvas.getContext("2d");
    if (!context) {
      return;
    }

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio, 2);
      canvas.width = Math.floor(window.innerWidth * ratio);
      canvas.height = Math.floor(window.innerHeight * ratio);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize, { passive: true });

    drawRef.current = () => {
      const cursor = cursorRef.current;
      const speed = Math.min(cursor.speed / 800, 1);
      const zoneMultiplier = cursor.zoneInteractive ? 1 : 0.38;

      context.clearRect(0, 0, window.innerWidth, window.innerHeight);

      if (speed > 0.03) {
        trailRef.current.unshift({
          x: cursor.smoothPosition.x,
          y: cursor.smoothPosition.y,
          opacity: (0.24 + speed * 0.36) * zoneMultiplier,
          width: 7 + speed * 12,
        });
      }

      if (trailRef.current.length > 20) {
        trailRef.current.length = 20;
      }

      for (let index = 0; index < trailRef.current.length; index += 1) {
        const point = trailRef.current[index];
        point.opacity *= 0.9;
        point.width *= 0.975;
      }

      trailRef.current = trailRef.current.filter((point) => point.opacity > 0.015);

      if (trailRef.current.length < 2) {
        return;
      }

      context.lineCap = "round";
      context.lineJoin = "round";

      for (let index = 0; index < trailRef.current.length - 1; index += 1) {
        const current = trailRef.current[index];
        const next = trailRef.current[index + 1];

        context.strokeStyle = `rgba(96, 130, 152, ${current.opacity.toFixed(3)})`;
        context.lineWidth = current.width;

        context.beginPath();
        context.moveTo(current.x, current.y);

        const midX = (current.x + next.x) * 0.5;
        const midY = (current.y + next.y) * 0.5;
        context.quadraticCurveTo(current.x, current.y, midX, midY);
        context.stroke();
      }
    };

    return () => {
      window.removeEventListener("resize", resize);
      drawRef.current = null;
      trailRef.current = [];
    };
  }, [cursorRef]);

  const draw = useCallback(() => {
    drawRef.current?.();
  }, []);

  useInteractionFrame(draw);

  return <canvas className="interaction-trail-layer" ref={canvasRef} aria-hidden="true" />;
}