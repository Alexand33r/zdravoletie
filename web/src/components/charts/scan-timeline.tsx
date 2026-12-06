"use client";

import { scaleLinear, scaleTime } from "@visx/scale";
import { useId, useMemo, useState } from "react";

import { fitLabels } from "@/lib/label-layout";
import { textWidth } from "@/lib/measure-text";
import { useElementSize } from "@/lib/use-element-size";

import { ChartTooltip, TooltipLabel, TooltipValue } from "./tooltip";

export type TimelinePoint = { id: string; date: string | null; gap: number };

type ScanTimelineProps = {
  points: readonly TimelinePoint[];
  activeId: string;
  onSelect: (id: string) => void;
  /** Half-width of the band drawn around the line: held-out mean absolute error. */
  errorBand: number;
  formatSigned: (value: number, digits?: number) => string;
  formatDate: (isoDate: string, style: "long" | "short") => string;
  labels: { title: string; description: string; years: string; band: string; scanNumber: (index: number) => string };
};

const HEIGHT = 200;
const MARGIN = { top: 16, right: 20, bottom: 30, left: 40 };
const DATE_FONT_SIZE = 11;
/** Clear space kept between two date labels. */
const DATE_GAP = 10;

export function ScanTimeline({ points, activeId, onSelect, errorBand, formatSigned, formatDate, labels }: ScanTimelineProps) {
  const [containerRef, { width }] = useElementSize<HTMLDivElement>();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const titleId = useId();

  const layout = useMemo(() => {
    const innerWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
    const innerHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
    const dated = points.every((point) => point.date !== null);
    const times = points.map((point, index) => (dated ? new Date(`${point.date}T00:00:00Z`).getTime() : index));
    const first = Math.min(...times);
    const last = Math.max(...times);
    const x = dated
      ? scaleTime<number>({ domain: [new Date(first), new Date(last)], range: [0, innerWidth] })
      : scaleLinear<number>({ domain: [first, last], range: [0, innerWidth] });
    const gaps = points.map((point) => point.gap);
    const y = scaleLinear<number>({
      domain: [Math.min(0, ...gaps) - errorBand, Math.max(0, ...gaps) + errorBand],
      range: [innerHeight, 0],
      nice: true,
    });
    const placed = points.map((point, index) => ({
      ...point,
      index,
      x: first === last ? innerWidth / 2 : (x(dated ? new Date(times[index]!) : times[index]!) ?? 0),
      y: y(point.gap) ?? 0,
    }));
    return { innerWidth, innerHeight, y, placed };
  }, [points, width, errorBand]);

  const { innerWidth, innerHeight, y, placed } = layout;
  const hovered = placed.find((point) => point.id === hoveredId) ?? null;
  const linePath = placed.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`).join(" ");
  const bandPath =
    placed.length > 1
      ? [
          ...placed.map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${y(point.gap + errorBand)}`),
          ...[...placed].reverse().map((point) => `L ${point.x} ${y(point.gap - errorBand)}`),
          "Z",
        ].join(" ")
      : "";
  const yTicks = y.ticks(4);
  // Dates are drawn only where they fit. The selected scan is placed first, then the two ends, then the rest.
  const dates = placed.flatMap((point) => {
    if (!point.date) {
      return [];
    }
    const active = point.id === activeId;
    const text = formatDate(point.date, "short");
    const width = textWidth(text, DATE_FONT_SIZE, active ? 600 : 400);
    const anchor: "start" | "middle" | "end" =
      placed.length === 1 ? "middle" : point.index === 0 ? "start" : point.index === placed.length - 1 ? "end" : "middle";
    const start = anchor === "start" ? point.x : anchor === "end" ? point.x - width : point.x - width / 2;
    const rank = active ? 0 : point.index === 0 ? 1 : point.index === placed.length - 1 ? 2 : 3;
    return [{ id: point.id, text, anchor, active, x: point.x, start, end: start + width, rank }];
  });
  const fitting = fitLabels(
    [...dates].sort((a, b) => a.rank - b.rank),
    DATE_GAP,
  );

  return (
    <div ref={containerRef} className="relative">
      {width === 0 && <div style={{ height: HEIGHT }} />}
      {width > 0 && (
        <svg width={width} height={HEIGHT} role="group" aria-labelledby={titleId}>
          <title id={titleId}>{labels.title}</title>
          <desc>{labels.description}</desc>
          <g transform={`translate(${MARGIN.left}, ${MARGIN.top})`}>
            {yTicks.map((tick) => (
              <g key={tick}>
                <line
                  x1={0}
                  x2={innerWidth}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke={tick === 0 ? "var(--color-line-strong)" : "var(--color-line)"}
                />
                <text
                  x={-10}
                  y={y(tick)}
                  textAnchor="end"
                  dominantBaseline="central"
                  fontSize="11"
                  fill="var(--color-muted)"
                  className="tabular"
                >
                  {formatSigned(tick, 0)}
                </text>
              </g>
            ))}

            {bandPath && <path d={bandPath} fill="var(--color-sage)" fillOpacity="0.35" />}
            <path d={linePath} fill="none" stroke="var(--color-ink)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />

            {hovered && <line x1={hovered.x} x2={hovered.x} y1={0} y2={innerHeight} stroke="var(--color-faint)" />}

            {placed.map((point) => {
              const active = point.id === activeId;
              return (
                <g key={point.id}>
                  {active && <circle cx={point.x} cy={point.y} r="11" fill="var(--color-ink)" fillOpacity="0.12" />}
                  <circle
                    cx={point.x}
                    cy={point.y}
                    r={active ? 6 : 4.5}
                    fill="var(--color-ink)"
                    stroke="var(--color-paper)"
                    strokeWidth="2"
                  />
                </g>
              );
            })}

            {dates
              .filter((date) => fitting.has(date.id))
              .map((date) => (
                <text
                  key={date.id}
                  x={date.x}
                  y={innerHeight + 20}
                  textAnchor={date.anchor}
                  fontSize={DATE_FONT_SIZE}
                  fill={date.active ? "var(--color-ink)" : "var(--color-muted)"}
                  fontWeight={date.active ? 600 : 400}
                >
                  {date.text}
                </text>
              ))}

            {/* Hit areas: a full-height column per scan, far larger than the dot. */}
            {placed.map((point, index) => {
              const previous = placed[index - 1];
              const next = placed[index + 1];
              const left = previous ? (previous.x + point.x) / 2 : -MARGIN.left / 2;
              const right = next ? (next.x + point.x) / 2 : innerWidth + MARGIN.right / 2;
              return (
                <rect
                  key={point.id}
                  x={left}
                  y={-MARGIN.top}
                  width={Math.max(24, right - left)}
                  height={HEIGHT}
                  fill="transparent"
                  role="button"
                  tabIndex={0}
                  aria-pressed={point.id === activeId}
                  aria-label={`${labels.scanNumber(index + 1)}${point.date ? `, ${formatDate(point.date, "long")}` : ""}: ${formatSigned(point.gap)} ${labels.years}`}
                  className="focus-visible:fill-ink/5 cursor-pointer outline-none"
                  onPointerEnter={() => setHoveredId(point.id)}
                  onPointerLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(point.id)}
                  onBlur={() => setHoveredId(null)}
                  onClick={() => onSelect(point.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onSelect(point.id);
                    }
                  }}
                />
              );
            })}
          </g>
        </svg>
      )}

      {hovered && (
        <ChartTooltip
          x={MARGIN.left + hovered.x}
          y={MARGIN.top + hovered.y}
          align={hovered.x > innerWidth * 0.7 ? "left" : hovered.x < innerWidth * 0.3 ? "right" : "center"}
        >
          <TooltipValue>
            {formatSigned(hovered.gap)} {labels.years}
          </TooltipValue>
          <TooltipLabel>
            {labels.scanNumber(hovered.index + 1)}
            {hovered.date ? ` · ${formatDate(hovered.date, "long")}` : ""}
          </TooltipLabel>
        </ChartTooltip>
      )}
      <p className="text-muted mt-1 flex items-center gap-2 text-xs">
        <span aria-hidden="true" className="bg-sage/50 inline-block h-2.5 w-5 rounded-sm" />
        {labels.band}
      </p>
    </div>
  );
}
