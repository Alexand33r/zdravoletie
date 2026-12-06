"use client";

import { scaleLinear } from "@visx/scale";
import { useId, useMemo, useState } from "react";

import { textWidth } from "@/lib/measure-text";
import { useElementSize } from "@/lib/use-element-size";

import { ChartTooltip, TooltipLabel, TooltipValue } from "./tooltip";

export type IntervalSeries = { key: string; label: string; color: string; shape: "circle" | "square" | "diamond" };
export type IntervalRow = {
  key: string;
  label: string;
  sublabel?: string;
  emphasised?: boolean;
  /** One estimate per series key. */
  estimates: Record<string, { mean: number; ciLower: number; ciUpper: number } | undefined>;
};

type IntervalChartProps = {
  rows: readonly IntervalRow[];
  series: readonly IntervalSeries[];
  format: (value: number) => string;
  labels: { title: string; description: string; axis: string; interval: (low: string, high: string) => string };
  /** A fixed axis, as [low, high]. Without it the axis spans the intervals, padded and rounded to nice ticks. */
  domain?: readonly [number, number];
};

const OFFSET = 13;
/** Space between the end of a row label and the plot, and the widest share of the chart the labels may take. */
const LABEL_GAP = 28;
const LABEL_SHARE = 0.5;

function Marker({ shape, x, y, color, size = 5 }: { shape: IntervalSeries["shape"]; x: number; y: number; color: string; size?: number }) {
  const common = { fill: color, stroke: "var(--color-paper)", strokeWidth: 2 };
  if (shape === "square") {
    return <rect x={x - size} y={y - size} width={size * 2} height={size * 2} rx="1.5" {...common} />;
  }
  if (shape === "diamond") {
    return <rect x={x - size} y={y - size} width={size * 2} height={size * 2} rx="1" transform={`rotate(45 ${x} ${y})`} {...common} />;
  }
  return <circle cx={x} cy={y} r={size + 0.5} {...common} />;
}

/** Means with 95% confidence intervals, one row per category, one marker per series. */
export function IntervalChart({ rows, series, format, labels, domain }: IntervalChartProps) {
  const [containerRef, { width }] = useElementSize<HTMLDivElement>();
  const [hovered, setHovered] = useState<{ row: number; series: number } | null>(null);
  const titleId = useId();

  // The label column is as wide as the longest label in this language. When that
  // would squeeze the plot, the labels move above their rows instead.
  const labelColumn = useMemo(
    () =>
      Math.ceil(
        Math.max(
          0,
          ...rows.map((row) =>
            Math.max(textWidth(row.label, 13, row.emphasised ? 600 : 400), row.sublabel ? textWidth(row.sublabel, 11) : 0),
          ),
        ),
      ) + LABEL_GAP,
    [rows],
  );
  const wide = width >= 520 && labelColumn <= width * LABEL_SHARE;
  const labelBand = wide ? 0 : 22;
  const rowHeight = Math.max(44, series.length * OFFSET + 26) + labelBand;
  const margin = { top: 6, right: 16, bottom: 44, left: wide ? labelColumn : 8 };
  const innerWidth = Math.max(0, width - margin.left - margin.right);
  const innerHeight = rows.length * rowHeight;

  const x = useMemo(() => {
    if (domain) {
      return scaleLinear<number>({ domain: [domain[0], domain[1]], range: [0, innerWidth] });
    }
    const all = rows.flatMap((row) =>
      Object.values(row.estimates).flatMap((estimate) => (estimate ? [estimate.ciLower, estimate.ciUpper] : [])),
    );
    const low = Math.min(...all);
    const high = Math.max(...all);
    const pad = (high - low) * 0.08;
    return scaleLinear<number>({ domain: [low - pad, high + pad], range: [0, innerWidth], nice: true });
  }, [rows, innerWidth, domain]);

  const ticks = x.ticks(Math.max(3, Math.floor(innerWidth / 90)));
  const hoveredRow = hovered ? rows[hovered.row] : undefined;
  const hoveredSeries = hovered ? series[hovered.series] : undefined;
  const hoveredEstimate = hoveredRow && hoveredSeries ? hoveredRow.estimates[hoveredSeries.key] : undefined;

  function markerY(rowIndex: number, seriesIndex: number): number {
    const centre = rowIndex * rowHeight + labelBand + (rowHeight - labelBand) / 2;
    return centre + (seriesIndex - (series.length - 1) / 2) * OFFSET;
  }

  return (
    <div ref={containerRef} className="relative">
      {series.length > 1 && (
        <ul className="text-muted mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[0.8125rem]">
          {series.map((entry) => (
            <li key={entry.key} className="inline-flex items-center gap-2">
              <svg width="14" height="14" aria-hidden="true">
                <Marker shape={entry.shape} x={7} y={7} color={entry.color} size={4} />
              </svg>
              {entry.label}
            </li>
          ))}
        </ul>
      )}
      {width > 0 && (
        <svg width={width} height={innerHeight + margin.top + margin.bottom} role="group" aria-labelledby={titleId}>
          <title id={titleId}>{labels.title}</title>
          <desc>{labels.description}</desc>
          <g transform={`translate(${margin.left}, ${margin.top})`}>
            {ticks.map((tick) => {
              const text = format(tick);
              const half = textWidth(text, 11) / 2;
              // A label centred on a tick near an edge would run past the chart. There it hangs inward from its tick instead.
              const anchor = x(tick) - half < -margin.left ? "start" : x(tick) + half > innerWidth + margin.right ? "end" : "middle";
              return (
                <g key={tick}>
                  <line x1={x(tick)} x2={x(tick)} y1={0} y2={innerHeight} stroke="var(--color-line)" />
                  <text x={x(tick)} y={innerHeight + 18} textAnchor={anchor} fontSize="11" fill="var(--color-muted)" className="tabular">
                    {text}
                  </text>
                </g>
              );
            })}
            <text x={innerWidth / 2} y={innerHeight + 38} textAnchor="middle" fontSize="12" fill="var(--color-muted)">
              {labels.axis}
            </text>

            {rows.map((row, rowIndex) => {
              const top = rowIndex * rowHeight;
              const middle = top + labelBand + (rowHeight - labelBand) / 2;
              return (
                <g key={row.key}>
                  {row.emphasised && (
                    <rect
                      x={-margin.left + 4}
                      y={top + 2}
                      width={width - 8}
                      height={rowHeight - 4}
                      rx="10"
                      fill="var(--color-keylime)"
                      opacity="0.7"
                    />
                  )}
                  {rowIndex > 0 && !row.emphasised && <line x1={0} x2={innerWidth} y1={top} y2={top} stroke="var(--color-line)" />}
                  <text
                    x={wide ? -18 : 0}
                    y={wide ? middle - (row.sublabel ? 7 : 0) : top + 15}
                    textAnchor={wide ? "end" : "start"}
                    dominantBaseline={wide ? "central" : "auto"}
                    fontSize="13"
                    fill="var(--color-text)"
                    fontWeight={row.emphasised ? 600 : 400}
                  >
                    {row.label}
                  </text>
                  {row.sublabel && wide && (
                    <text x={-18} y={middle + 9} textAnchor="end" dominantBaseline="central" fontSize="11" fill="var(--color-muted)">
                      {row.sublabel}
                    </text>
                  )}
                  {series.map((entry, seriesIndex) => {
                    const estimate = row.estimates[entry.key];
                    if (!estimate) {
                      return null;
                    }
                    const y = markerY(rowIndex, seriesIndex);
                    const active = hovered?.row === rowIndex && hovered.series === seriesIndex;
                    return (
                      <g
                        key={entry.key}
                        tabIndex={0}
                        role="img"
                        aria-label={`${row.label}, ${entry.label}: ${format(estimate.mean)}, ${labels.interval(format(estimate.ciLower), format(estimate.ciUpper))}`}
                        className="outline-none"
                        onPointerEnter={() => setHovered({ row: rowIndex, series: seriesIndex })}
                        onPointerLeave={() => setHovered(null)}
                        onFocus={() => setHovered({ row: rowIndex, series: seriesIndex })}
                        onBlur={() => setHovered(null)}
                      >
                        <line
                          x1={x(estimate.ciLower)}
                          x2={x(estimate.ciUpper)}
                          y1={y}
                          y2={y}
                          stroke={entry.color}
                          strokeWidth={active ? 3 : 2}
                          strokeLinecap="round"
                        />
                        <Marker shape={entry.shape} x={x(estimate.mean) ?? 0} y={y} color={entry.color} size={active ? 6 : 5} />
                        <rect
                          x={(x(estimate.ciLower) ?? 0) - 6}
                          y={y - Math.max(OFFSET / 2, 12)}
                          width={(x(estimate.ciUpper) ?? 0) - (x(estimate.ciLower) ?? 0) + 12}
                          height={Math.max(OFFSET, 24)}
                          fill="transparent"
                        />
                      </g>
                    );
                  })}
                </g>
              );
            })}
          </g>
        </svg>
      )}

      {hovered && hoveredRow && hoveredSeries && hoveredEstimate && (
        <ChartTooltip x={margin.left + (x(hoveredEstimate.mean) ?? 0)} y={margin.top + markerY(hovered.row, hovered.series) - 4}>
          <TooltipValue>{format(hoveredEstimate.mean)}</TooltipValue>
          <TooltipLabel>
            {hoveredRow.label}
            {series.length > 1 && `, ${hoveredSeries.label}`}
          </TooltipLabel>
          <TooltipLabel>{labels.interval(format(hoveredEstimate.ciLower), format(hoveredEstimate.ciUpper))}</TooltipLabel>
        </ChartTooltip>
      )}
    </div>
  );
}
