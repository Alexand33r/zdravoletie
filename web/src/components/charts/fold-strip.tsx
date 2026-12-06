"use client";

import { scaleLinear } from "@visx/scale";
import { Delaunay } from "d3-delaunay";
import { useId, useMemo, useState } from "react";

import { textWidth } from "@/lib/measure-text";
import { useElementSize } from "@/lib/use-element-size";

import { ChartTooltip, TooltipLabel, TooltipValue } from "./tooltip";

export type StripRow = {
  key: string;
  label: string;
  /** Small tag after the label, e.g. "served". */
  tag?: string;
  emphasised?: boolean;
  mean: number;
  ciLower: number;
  ciUpper: number;
  /** One value per cross-validation split, indexed by split number. */
  values: readonly { split: number; value: number; nTest: number }[];
};

/** A comparison every row is measured against: one value per split, drawn as a dashed line at its mean. */
export type StripBaseline = {
  mean: number;
  /** By split number; shown in the tooltip next to the hovered split. */
  bySplit: ReadonlyMap<number, number>;
  label: string;
};

type FoldStripProps = {
  rows: readonly StripRow[];
  /** A vertical reference line, e.g. R2 = 0. */
  reference?: { value: number; label: string };
  baseline?: StripBaseline;
  format: (value: number) => string;
  labels: {
    title: string;
    description: string;
    axis: string;
    split: (split: number, nTest: number) => string;
    mean: string;
    legendFold: string;
    legendMean: string;
  };
};

const ROW_HEIGHT = 58;
const JITTER = 26;
const HIT_RADIUS = 26;
/** Space between the end of a row label and the plot, and the widest share of the chart the labels may take. */
const LABEL_GAP = 28;
const LABEL_SHARE = 0.5;

/**
 * One row per model, one dot per cross-validation split. Hovering a dot traces
 * the same split through every model, which shows how much of the spread comes
 * from which clients were held out and how little from the choice of model.
 */
export function FoldStrip({ rows, reference, baseline, format, labels }: FoldStripProps) {
  const [containerRef, { width }] = useElementSize<HTMLDivElement>();
  const [hoveredSplit, setHoveredSplit] = useState<number | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number; row: number } | null>(null);
  const titleId = useId();

  // The label column is as wide as the longest label in this language. On a
  // narrow chart the label and its tag take two lines above the row instead.
  const labelColumn = useMemo(
    () =>
      Math.ceil(
        Math.max(
          0,
          ...rows.map((row) => Math.max(textWidth(row.label, 13, row.emphasised ? 600 : 400), row.tag ? textWidth(row.tag, 11) : 0)),
        ),
      ) + LABEL_GAP,
    [rows],
  );
  const wide = width >= 520 && labelColumn <= width * LABEL_SHARE;
  const margin = { top: wide ? 8 : 0, right: 16, bottom: 44, left: wide ? labelColumn : 8 };
  const labelBand = wide ? 0 : rows.some((row) => row.tag) ? 38 : 22;
  const rowHeight = ROW_HEIGHT + labelBand;
  const innerWidth = Math.max(0, width - margin.left - margin.right);
  const innerHeight = rows.length * rowHeight;
  const height = innerHeight + margin.top + margin.bottom;

  const { x, dots, delaunay } = useMemo(() => {
    const all = [...rows.flatMap((row) => row.values.map((entry) => entry.value)), ...(baseline ? [baseline.mean] : [])];
    const low = Math.min(...all, reference?.value ?? Infinity);
    const high = Math.max(...all, reference?.value ?? -Infinity);
    const pad = (high - low) * 0.04;
    const scale = scaleLinear<number>({ domain: [low - pad, high + pad], range: [0, innerWidth], nice: true });
    const placed = rows.flatMap((row, rowIndex) =>
      row.values.map((entry) => ({
        ...entry,
        rowIndex,
        px: scale(entry.value) ?? 0,
        // Deterministic jitter so a split sits at the same height in every row.
        py: rowIndex * rowHeight + labelBand + ROW_HEIGHT / 2 + (((entry.split * 7919) % 17) / 16 - 0.5) * JITTER,
      })),
    );
    return {
      x: scale,
      dots: placed,
      delaunay: placed.length
        ? Delaunay.from(
            placed,
            (d) => d.px,
            (d) => d.py,
          )
        : null,
    };
  }, [rows, reference, baseline, innerWidth, rowHeight, labelBand]);

  const ticks = x.ticks(Math.max(3, Math.floor(innerWidth / 90)));
  const trace = hoveredSplit === null ? [] : dots.filter((dot) => dot.split === hoveredSplit).sort((a, b) => a.rowIndex - b.rowIndex);
  const hoveredDot = pointer && hoveredSplit !== null ? trace.find((dot) => dot.rowIndex === pointer.row) : undefined;

  return (
    <div ref={containerRef} className="relative" style={{ minHeight: rows.length * ROW_HEIGHT + 52 }}>
      {width > 0 && (
        <svg width={width} height={height} role="group" aria-labelledby={titleId}>
          <title id={titleId}>{labels.title}</title>
          <desc>{labels.description}</desc>
          <g transform={`translate(${margin.left}, ${margin.top})`}>
            {ticks.map((tick) => (
              <g key={tick}>
                <line x1={x(tick)} x2={x(tick)} y1={0} y2={innerHeight} stroke="var(--color-line)" />
                <text x={x(tick)} y={innerHeight + 18} textAnchor="middle" fontSize="11" fill="var(--color-muted)" className="tabular">
                  {format(tick)}
                </text>
              </g>
            ))}
            {reference && (
              <g>
                <line x1={x(reference.value)} x2={x(reference.value)} y1={-4} y2={innerHeight} stroke="var(--color-faint)" />
                {/* On the side with more room, so a long label stays inside a narrow chart. */}
                <text
                  x={(x(reference.value) ?? 0) + ((x(reference.value) ?? 0) > innerWidth / 2 ? -6 : 6)}
                  y={innerHeight - 6}
                  textAnchor={(x(reference.value) ?? 0) > innerWidth / 2 ? "end" : "start"}
                  fontSize="11"
                  fill="var(--color-muted)"
                >
                  {reference.label}
                </text>
              </g>
            )}
            {/* Named in the legend below rather than on the plot, where it would collide with the reference label. */}
            {baseline && (
              <line
                x1={x(baseline.mean)}
                x2={x(baseline.mean)}
                y1={-4}
                y2={innerHeight}
                stroke="var(--color-lower)"
                strokeWidth="1.5"
                strokeDasharray="5 4"
              />
            )}
            <text x={innerWidth / 2} y={innerHeight + 38} textAnchor="middle" fontSize="12" fill="var(--color-muted)">
              {labels.axis}
            </text>

            {rows.map((row, rowIndex) => {
              const top = rowIndex * rowHeight;
              const middle = top + labelBand + ROW_HEIGHT / 2;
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
                  <text
                    x={wide ? -18 : 0}
                    y={wide ? middle - (row.tag ? 7 : 0) : top + 15}
                    textAnchor={wide ? "end" : "start"}
                    dominantBaseline={wide ? "central" : "auto"}
                    fontSize="13"
                    fill="var(--color-text)"
                    fontWeight={row.emphasised ? 600 : 400}
                  >
                    {row.label}
                  </text>
                  {row.tag && (
                    <text
                      x={wide ? -18 : 0}
                      y={wide ? middle + 9 : top + 30}
                      textAnchor={wide ? "end" : "start"}
                      dominantBaseline={wide ? "central" : "auto"}
                      fontSize="11"
                      fill="var(--color-muted)"
                    >
                      {row.tag}
                    </text>
                  )}
                </g>
              );
            })}

            {trace.length > 1 && (
              <polyline
                points={trace.map((dot) => `${dot.px},${dot.py}`).join(" ")}
                fill="none"
                stroke="var(--color-raise)"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            )}

            {dots.map((dot) => {
              const active = dot.split === hoveredSplit;
              return (
                <circle
                  key={`${dot.rowIndex}-${dot.split}`}
                  cx={dot.px}
                  cy={dot.py}
                  r={active ? 5.5 : 3.5}
                  fill={active ? "var(--color-raise)" : "var(--color-ink)"}
                  fillOpacity={active ? 1 : hoveredSplit === null ? 0.38 : 0.16}
                  stroke={active ? "var(--color-paper)" : "none"}
                  strokeWidth="1.5"
                  style={{ transition: "fill-opacity 150ms ease, r 150ms ease" }}
                />
              );
            })}

            {/* Mean with its 95% confidence interval */}
            {rows.map((row, rowIndex) => {
              const middle = rowIndex * rowHeight + labelBand + ROW_HEIGHT / 2;
              return (
                <g key={`mean-${row.key}`}>
                  <line
                    x1={x(row.ciLower)}
                    x2={x(row.ciUpper)}
                    y1={middle}
                    y2={middle}
                    stroke="var(--color-ink)"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                  <line
                    x1={x(row.mean)}
                    x2={x(row.mean)}
                    y1={middle - 11}
                    y2={middle + 11}
                    stroke="var(--color-ink)"
                    strokeWidth="3"
                    strokeLinecap="round"
                  />
                </g>
              );
            })}

            <rect
              x={0}
              y={0}
              width={innerWidth}
              height={innerHeight}
              fill="transparent"
              style={{ touchAction: "pan-y" }}
              onPointerMove={(event) => {
                if (!delaunay) {
                  return;
                }
                const box = event.currentTarget.getBoundingClientRect();
                const px = event.clientX - box.left;
                const py = event.clientY - box.top;
                const nearest = dots[delaunay.find(px, py)];
                if (nearest && Math.hypot(nearest.px - px, nearest.py - py) <= HIT_RADIUS) {
                  setHoveredSplit(nearest.split);
                  setPointer({ x: nearest.px, y: nearest.py, row: nearest.rowIndex });
                } else {
                  setHoveredSplit(null);
                  setPointer(null);
                }
              }}
              onPointerLeave={() => {
                setHoveredSplit(null);
                setPointer(null);
              }}
            />
          </g>
        </svg>
      )}

      {pointer && hoveredDot && (
        <ChartTooltip
          x={margin.left + pointer.x}
          y={margin.top + pointer.y - 4}
          align={pointer.x > innerWidth * 0.7 ? "left" : pointer.x < innerWidth * 0.3 ? "right" : "center"}
        >
          <TooltipValue>{format(hoveredDot.value)}</TooltipValue>
          <TooltipLabel>{rows[hoveredDot.rowIndex]?.label}</TooltipLabel>
          <TooltipLabel>{labels.split(hoveredDot.split + 1, hoveredDot.nTest)}</TooltipLabel>
          {baseline?.bySplit.has(hoveredDot.split) && (
            <TooltipLabel>
              {baseline.label}: {format(baseline.bySplit.get(hoveredDot.split)!)}
            </TooltipLabel>
          )}
        </ChartTooltip>
      )}

      <p className="text-muted mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="bg-ink/40 inline-block size-2 rounded-full" /> {labels.legendFold}
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="relative inline-block h-3.5 w-6">
            <span className="bg-ink absolute inset-x-0 top-1/2 h-0.5 -translate-y-1/2 rounded-full" />
            <span className="bg-ink absolute top-0 left-1/2 h-full w-[3px] -translate-x-1/2 rounded-full" />
          </span>
          {labels.legendMean}
        </span>
        {baseline && (
          <span className="inline-flex items-center gap-2">
            <svg aria-hidden="true" width="24" height="14" className="shrink-0">
              <line x1="12" x2="12" y1="0" y2="14" stroke="var(--color-lower)" strokeWidth="1.5" strokeDasharray="4 3" />
            </svg>
            {baseline.label}
          </span>
        )}
      </p>
    </div>
  );
}
