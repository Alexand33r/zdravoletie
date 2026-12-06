"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/cn";

import { HelixFallback } from "./helix-fallback";
import type { HelixRung } from "./helix-geometry";

/**
 * The helix lying across a phone screen, above the hero text and never under
 * it. It drifts slowly along its axis, which reads as a slow turn: CSS only,
 * no script per frame, off under reduced motion, and paused while offscreen.
 */
export function HelixBand({ rungs, className }: { rungs: readonly HelixRung[]; className?: string }) {
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = frame.current;
    if (!element) {
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      element.dataset.paused = entry?.isIntersecting ? "false" : "true";
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={frame}
      aria-hidden="true"
      data-helix-band
      data-paused="true"
      className={cn(
        "group/band relative overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_14%,black_86%,transparent)]",
        className,
      )}
    >
      <HelixFallback
        rungs={rungs}
        layout="band"
        className="absolute inset-y-0 -left-[10%] h-full w-[120%] group-data-[paused=true]/band:[animation-play-state:paused] motion-safe:animate-[helix-drift_32s_ease-in-out_infinite_alternate]"
      />
    </div>
  );
}
