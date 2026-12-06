"use client";

import { scaleLinear } from "@visx/scale";
import { useId, useMemo, useState } from "react";

import { mergeBins, type Bin } from "@/lib/histogram";
import { useElementSize } from "@/lib/use-element-size";
import { useMediaQuery } from "@/lib/use-media-query";

import { ChartTooltip, TooltipLabel, TooltipValue } from "./tooltip";

export type HistogramBin = Bin;

type HistogramProps = {
  bins: readonly HistogramBin[];
  /** True when a subset is selected: the selection is drawn dark over a pale total. */
  hasSelection: boolean;
  /** A reference value marked with a vertical rule, e.g. one scan's estimate. */
  marker?: number;
  /** Indices into `bins` of the bar under the pointer or focus. A bar can stand for several bins. */
  onHover?: (binIndices: readonly number[] | null) => void;
  onPick?: (binIndices: readonly number[]) => void;
  /** Axis ticks. */
  formatX: (value: number) => string;
  labels: {
    title: string;
    description: string;
    xAxis: string;
    /** The span of one bar, with enough decimals to tell it from its neighbours. */
    range: (low: number, high: number) => string;
    count: (count: number) => string;
    selected: (count: number) => string;
  };
  height?: number;
};

const MARGIN = { top: 10, right: 8, bottom: 40, left: 8 };
const MAX_BAR = 24;
const GAP = 2;
/** Smallest bar a fingertip can pick. Narrower bins are merged on touch screens. */
const TOUCH_TARGET = 24;

export function Histogram({ bins, hasSelection, marker, onHover, onPick, formatX, labels, height = 200 }: HistogramProps) {
  const [containerRef, { width }] = useElementSize<HTMLDivElement>();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const titleId = useId();

  const innerWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const innerHeight = height - MARGIN.top - MARGIN.bottom;

  const coarse = useMediaQuery("(pointer: coarse)");
  const bars = useMemo(() => mergeBins(bins, innerWidth, coarse ? TOUCH_TARGET : 0), [bins, innerWidth, coarse]);

  const { x, y } = useMemo(() => {
    const first = bars[0];
    const last = bars[bars.length - 1];
    return {
      x: scaleLinear<number>({ domain: [first?.x0 ?? 0, last?.x1 ?? 1], range: [0, innerWidth] }),
      y: scaleLinear<number>({ domain: [0, Math.max(1, ...bars.map((bar) => bar.count))], range: [innerHeight, 0] }),
    };
  }, [bars, innerWidth, innerHeight]);

  function setHover(index: number | null) {
    setHoveredIndex(index);
    onHover?.(index === null ? null : (bars[index]?.indices ?? null));
  }

  const hovered = hoveredIndex === null ? null : (bars[hoveredIndex] ?? null);
  const ticks = x.ticks(Math.max(3, Math.floor(innerWidth / 70)));

  return (
    <div ref={containerRef} className="relative" style={{ minHeight: height }}>
      {width > 0 && (
        <svg width={width} height={height} role="group" aria-labelledby={titleId}>
          <title id={titleId}>{labels.title}</title>
          <desc>{labels.description}</desc>
          <g transform={`translate(${MARGIN.left}, ${MARGIN.top})`}>
            {bars.map((bin, index) => {
              const slot = (x(bin.x1) ?? 0) - (x(bin.x0) ?? 0);
              const barWidth = Math.max(1, Math.min(MAX_BAR, slot - GAP));
              const left = (x(bin.x0) ?? 0) + (slot - barWidth) / 2;
              const top = y(bin.count) ?? innerHeight;
              const selectedTop = y(bin.selected) ?? innerHeight;
              const active = hoveredIndex === index;
              return (
                <g key={bin.x0}>
                  {bin.count > 0 && (
                    <path
                      d={roundedTop(left, top, barWidth, innerHeight - top)}
                      fill={hasSelection ? "var(--color-mint)" : active ? "var(--color-ink-deep)" : "var(--color-ink)"}
                      style={{ transition: "fill 200ms ease" }}
                    />
                  )}
                  {hasSelection && bin.selected > 0 && (
                    <path
                      d={roundedTop(left, selectedTop, barWidth, innerHeight - selectedTop)}
                      fill="var(--color-ink)"
                      style={{ transition: "d 300ms ease" }}
                    />
                  )}
                  <rect
                    x={x(bin.x0)}
                    y={0}
                    width={Math.max(slot, 1)}
                    height={innerHeight}
                    fill="transparent"
                    role={onPick ? "button" : "img"}
                    tabIndex={0}
                    aria-label={`${labels.range(bin.x0, bin.x1)}: ${labels.count(bin.count)}`}
                    className={onPick ? "focus-visible:fill-ink/5 cursor-pointer outline-none" : "focus-visible:fill-ink/5 outline-none"}
                    onPointerEnter={() => setHover(index)}
                    onPointerLeave={() => setHover(null)}
                    onFocus={() => setHover(index)}
                    onBlur={() => setHover(null)}
                    onClick={() => onPick?.(bin.indices)}
                    onKeyDown={(event) => {
                      if (onPick && (event.key === "Enter" || event.key === " ")) {
                        event.preventDefault();
                        onPick(bin.indices);
                      }
                    }}
                  />
                </g>
              );
            })}

            <line x1={0} x2={innerWidth} y1={innerHeight} y2={innerHeight} stroke="var(--color-line-strong)" />
            {marker !== undefined && (
              <line x1={x(marker)} x2={x(marker)} y1={-4} y2={innerHeight} stroke="var(--color-raise)" strokeWidth="2" />
            )}
            {ticks.map((tick) => (
              <text
                key={tick}
                x={x(tick)}
                y={innerHeight + 18}
                textAnchor="middle"
                fontSize="11"
                fill="var(--color-muted)"
                className="tabular"
              >
                {formatX(tick)}
              </text>
            ))}
            <text x={innerWidth / 2} y={innerHeight + 36} textAnchor="middle" fontSize="12" fill="var(--color-muted)">
              {labels.xAxis}
            </text>
          </g>
        </svg>
      )}

      {hovered && hoveredIndex !== null && (
        <ChartTooltip x={MARGIN.left + ((x(hovered.x0) ?? 0) + (x(hovered.x1) ?? 0)) / 2} y={MARGIN.top + (y(hovered.count) ?? 0)}>
          <TooltipValue>{labels.count(hovered.count)}</TooltipValue>
          <TooltipLabel>
            {labels.range(hovered.x0, hovered.x1)}
            {hasSelection && <span className="block">{labels.selected(hovered.selected)}</span>}
          </TooltipLabel>
        </ChartTooltip>
      )}
    </div>
  );
}

/** Column with a 4px rounded top and a square foot on the baseline. */
function roundedTop(x: number, y: number, width: number, height: number): string {
  const radius = Math.min(4, width / 2, height);
  return `M ${x} ${y + height} V ${y + radius} Q ${x} ${y} ${x + radius} ${y} H ${x + width - radius} Q ${x + width} ${y} ${x + width} ${y + radius} V ${y + height} Z`;
}
