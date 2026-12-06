"use client";

import { useId } from "react";

import { cn } from "@/lib/cn";
import type { BodyRegion } from "@/lib/features";

type BodyMapProps = {
  /** Net SHAP contribution per drawn region, in years. */
  totals: ReadonlyMap<BodyRegion, number>;
  /** Regions tied to the feature a reader is looking at. */
  outlined: ReadonlySet<BodyRegion>;
  hovered: BodyRegion | null;
  onHover: (region: BodyRegion | null) => void;
  regionLabel: (region: BodyRegion) => string;
  describe: (region: BodyRegion, total: number) => string;
  title: string;
  className?: string;
};

const NEUTRAL = "#ecebe6";

/**
 * Front view. The person's left side is on the viewer's right, as on a scan.
 * Shapes are deliberately plain: the figure is a legend for where on the body
 * the inputs were measured, not an illustration of anyone.
 */
const SHAPES: Record<BodyRegion, { d: string }> = {
  head: { d: "M100 12c12 0 20 10 20 24 0 15-9 27-20 27s-20-12-20-27c0-14 8-24 20-24Z" },
  shoulders: { d: "M74 72c8 5 44 5 52 0 20 2 35 12 39 28H35c4-16 19-26 39-28Z" },
  right_arm: { d: "M34 106h22l-3 62-5 58c-1 7-5 11-10 11s-9-5-8-11l2-58 2-62Z" },
  left_arm: { d: "M166 106h-22l3 62 5 58c1 7 5 11 10 11s9-5 8-11l-2-58-2-62Z" },
  trunk: { d: "M62 106h76l-4 62H66l-4-62Z" },
  waist: { d: "M66 174h68l2 34H64l2-34Z" },
  hips: { d: "M63 214h74c5 12 9 25 9 40H54c0-15 4-28 9-40Z" },
  right_leg: { d: "M54 260h43l-3 70-4 64c0 7-5 12-12 12s-12-5-12-12l-6-64-6-70Z" },
  left_leg: { d: "M146 260h-43l3 70 4 64c0 7 5 12 12 12s12-5 12-12l6-64 6-70Z" },
};

const ORDER: BodyRegion[] = ["head", "shoulders", "right_arm", "left_arm", "trunk", "waist", "hips", "right_leg", "left_leg"];

function fillFor(total: number, largest: number): string {
  if (largest <= 0 || Math.abs(total) < 1e-9) {
    return NEUTRAL;
  }
  // Square-root scale keeps small regions visible next to a dominant one.
  const strength = Math.round(18 + 70 * Math.sqrt(Math.min(1, Math.abs(total) / largest)));
  const hue = total > 0 ? "var(--color-raise)" : "var(--color-lower)";
  return `color-mix(in oklab, ${hue} ${strength}%, ${NEUTRAL})`;
}

export function BodyMap({ totals, outlined, hovered, onHover, regionLabel, describe, title, className }: BodyMapProps) {
  const titleId = useId();
  const largest = Math.max(0, ...[...totals.values()].map((value) => Math.abs(value)));

  return (
    <svg viewBox="0 0 200 418" role="group" aria-labelledby={titleId} className={cn("select-none", className)}>
      <title id={titleId}>{title}</title>
      {ORDER.map((region) => {
        const total = totals.get(region) ?? 0;
        const active = hovered === region || outlined.has(region);
        return (
          <path
            key={region}
            d={SHAPES[region].d}
            fill={fillFor(total, largest)}
            stroke={active ? "var(--color-ink)" : "var(--color-paper)"}
            strokeWidth={active ? 2 : 2.5}
            strokeLinejoin="round"
            tabIndex={0}
            role="img"
            aria-label={`${regionLabel(region)}: ${describe(region, total)}`}
            className="focus-visible:stroke-ink cursor-pointer transition-[fill,stroke,opacity] duration-300 outline-none"
            style={{ opacity: hovered !== null && hovered !== region ? 0.55 : 1 }}
            onPointerEnter={() => onHover(region)}
            onPointerLeave={() => onHover(null)}
            onFocus={() => onHover(region)}
            onBlur={() => onHover(null)}
          />
        );
      })}
    </svg>
  );
}
