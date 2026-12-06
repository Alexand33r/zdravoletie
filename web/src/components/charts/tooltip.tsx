import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

type ChartTooltipProps = {
  /** Position inside the nearest relatively positioned ancestor, in pixels. */
  x: number;
  y: number;
  children: ReactNode;
  /** Which side of the anchor the box opens toward. */
  align?: "left" | "right" | "center";
  className?: string;
};

/** Floating readout for a hovered or focused mark. Values lead, labels follow. */
export function ChartTooltip({ x, y, children, align = "center", className }: ChartTooltipProps) {
  const translateX = align === "left" ? "-100%" : align === "right" ? "0" : "-50%";
  const offset = align === "left" ? -10 : align === "right" ? 10 : 0;
  return (
    <div
      role="status"
      className={cn(
        "border-line-strong bg-paper text-text pointer-events-none absolute z-20 w-max max-w-[16rem] rounded-xl border px-3 py-2 text-[0.8125rem] leading-snug",
        className,
      )}
      style={{ left: x + offset, top: y, transform: `translate(${translateX}, calc(-100% - 10px))` }}
    >
      {children}
    </div>
  );
}

export function TooltipValue({ children }: { children: ReactNode }) {
  return <div className="tabular text-text text-[0.9375rem] font-semibold">{children}</div>;
}

export function TooltipLabel({ children }: { children: ReactNode }) {
  return <div className="text-muted">{children}</div>;
}

/** Short stroke of a series colour, used as the key in tooltips and legends. */
export function LineKey({ color, className }: { color: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("inline-block h-[3px] w-3.5 rounded-full align-middle", className)}
      style={{ background: color }}
    />
  );
}
