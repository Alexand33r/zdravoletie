"use client";

import { scaleLinear } from "@visx/scale";
import { Delaunay } from "d3-delaunay";
import { polygonContains } from "d3-polygon";
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { useElementSize } from "@/lib/use-element-size";

import { ChartTooltip } from "./tooltip";

export type ScatterPoint = {
  id: string;
  x: number;
  y: number;
  /** Fill for the dot. Undefined draws the default series colour. */
  color?: string;
  /** Drawn hollow: the colouring value is missing for this point. */
  hollow?: boolean;
  /** Points with a larger value are drawn later, so on top. Undefined keeps the order given. */
  order?: number;
};

export type Domain = [number, number];
export type SelectionMode = "brush" | "lasso";

type ScatterProps = {
  points: readonly ScatterPoint[];
  xDomain: Domain;
  yDomain: Domain;
  mode: SelectionMode;
  /** Ids that stay at full strength. Null means nothing is selected. */
  selected: ReadonlySet<string> | null;
  /** Ids emphasised from outside, e.g. a hovered histogram bin. */
  highlighted: ReadonlySet<string> | null;
  onSelect: (ids: string[], extent: { x: Domain; y: Domain } | null) => void;
  onOpen: (id: string) => void;
  /** `touch` is true when the point was picked with a finger, which cannot click through to open it. */
  renderTooltip: (id: string, touch: boolean) => ReactNode;
  formatX: (value: number) => string;
  formatY: (value: number) => string;
  labels: { title: string; description: string; xAxis: string; yAxis: string };
  height?: number;
};

const MARGIN = { top: 16, right: 20, bottom: 44, left: 52 };
const HIT_RADIUS = 28;
const DRAG_THRESHOLD = 5;
/** A finger that travels further than this was scrolling or swiping, not tapping. */
const TAP_SLOP = 12;

type Drag = { start: [number, number]; path: [number, number][]; moved: boolean };

type Paint = Pick<ScatterPoint, "color" | "hollow">;

/**
 * Colours one frame behind the drawing order. A circle that is moved in the
 * document loses its running style, so a fill set in the same commit would jump.
 * Reordering first and painting on the next frame lets every fill transition.
 */
function usePaintedAfterReorder(points: readonly ScatterPoint[]): ReadonlyMap<string, Paint> {
  const [painted, setPainted] = useState<ReadonlyMap<string, Paint>>(() => new Map());
  useEffect(() => {
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() =>
        setPainted(new Map(points.map((point) => [point.id, { color: point.color, hollow: point.hollow }]))),
      );
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [points]);
  return painted;
}

/**
 * Scatter plot with nearest-point hover, rectangle and free-form selection.
 * A pointer does not have to land on a dot: the closest one within reach answers.
 */
export function Scatter({
  points,
  xDomain,
  yDomain,
  mode,
  selected,
  highlighted,
  onSelect,
  onOpen,
  renderTooltip,
  formatX,
  formatY,
  labels,
  height = 460,
}: ScatterProps) {
  const [containerRef, { width }] = useElementSize<HTMLDivElement>();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  /** The point shown was picked by touch: it stays until the next tap instead of following a pointer. */
  const [pinned, setPinned] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const touchStart = useRef<[number, number] | null>(null);
  const titleId = useId();
  const clipId = useId();

  const innerWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const innerHeight = height - MARGIN.top - MARGIN.bottom;

  const { x, y, placed, delaunay } = useMemo(() => {
    const xScale = scaleLinear<number>({ domain: xDomain, range: [0, innerWidth] });
    const yScale = scaleLinear<number>({ domain: yDomain, range: [innerHeight, 0] });
    const positions = points.map((point) => ({ ...point, px: xScale(point.x) ?? 0, py: yScale(point.y) ?? 0 }));
    return {
      x: xScale,
      y: yScale,
      placed: positions,
      delaunay:
        positions.length > 0
          ? Delaunay.from(
              positions,
              (p) => p.px,
              (p) => p.py,
            )
          : null,
    };
  }, [points, xDomain, yDomain, innerWidth, innerHeight]);

  function localPoint(event: ReactPointerEvent<SVGRectElement>): [number, number] {
    const box = event.currentTarget.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  }

  function nearest(px: number, py: number): string | null {
    if (!delaunay) {
      return null;
    }
    const index = delaunay.find(px, py);
    const candidate = placed[index];
    if (!candidate || Math.hypot(candidate.px - px, candidate.py - py) > HIT_RADIUS) {
      return null;
    }
    return candidate.id;
  }

  function onPointerDown(event: ReactPointerEvent<SVGRectElement>) {
    if (event.pointerType === "touch") {
      // A finger does not drag a selection: vertical movement belongs to page scroll.
      touchStart.current = localPoint(event);
      return;
    }
    if (event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    const start = localPoint(event);
    dragRef.current = { start, path: [start], moved: false };
    setDrag(dragRef.current);
  }

  function onPointerMove(event: ReactPointerEvent<SVGRectElement>) {
    if (event.pointerType === "touch") {
      return;
    }
    const [px, py] = localPoint(event);
    const current = dragRef.current;
    if (!current) {
      setPinned(false);
      setHoveredId(nearest(px, py));
      return;
    }
    const moved = current.moved || Math.hypot(px - current.start[0], py - current.start[1]) > DRAG_THRESHOLD;
    const clamped: [number, number] = [Math.min(innerWidth, Math.max(0, px)), Math.min(innerHeight, Math.max(0, py))];
    dragRef.current = { start: current.start, path: mode === "lasso" ? [...current.path, clamped] : [current.start, clamped], moved };
    setDrag(dragRef.current);
    if (moved) {
      setHoveredId(null);
    }
  }

  /** A tap shows the nearest point and keeps it shown. A tap on empty space puts it away. */
  function onTap(event: ReactPointerEvent<SVGRectElement>) {
    const start = touchStart.current;
    touchStart.current = null;
    const [px, py] = localPoint(event);
    if (!start || Math.hypot(px - start[0], py - start[1]) > TAP_SLOP) {
      return;
    }
    const id = nearest(px, py);
    setPinned(id !== null);
    setHoveredId(id);
  }

  function onPointerUp(event: ReactPointerEvent<SVGRectElement>) {
    if (event.pointerType === "touch") {
      onTap(event);
      return;
    }
    const [px, py] = localPoint(event);
    const current = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!current || !current.moved) {
      // A click: open the nearest point, or clear the selection on empty space.
      const id = nearest(px, py);
      if (id) {
        onOpen(id);
      } else {
        onSelect([], null);
      }
      return;
    }
    if (mode === "lasso") {
      const polygon = current.path;
      if (polygon.length < 3) {
        return;
      }
      onSelect(
        placed.filter((p) => polygonContains(polygon, [p.px, p.py])).map((p) => p.id),
        null,
      );
      return;
    }
    const end = current.path[current.path.length - 1] ?? current.start;
    const [x0, x1] = [Math.min(current.start[0], end[0]), Math.max(current.start[0], end[0])];
    const [y0, y1] = [Math.min(current.start[1], end[1]), Math.max(current.start[1], end[1])];
    onSelect(
      placed.filter((p) => p.px >= x0 && p.px <= x1 && p.py >= y0 && p.py <= y1).map((p) => p.id),
      { x: [x.invert(x0), x.invert(x1)], y: [y.invert(y1), y.invert(y0)] },
    );
  }

  // Nearest-point search keeps the order given; only the drawing order follows `order`.
  const drawn = useMemo(() => [...placed].sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || 0), [placed]);
  const painted = usePaintedAfterReorder(drawn);

  const hovered = placed.find((p) => p.id === hoveredId) ?? null;
  const dragShape = drag?.moved
    ? mode === "lasso"
      ? `M ${drag.path.map(([px, py]) => `${px} ${py}`).join(" L ")} Z`
      : (() => {
          const end = drag.path[drag.path.length - 1] ?? drag.start;
          return `M ${drag.start[0]} ${drag.start[1]} H ${end[0]} V ${end[1]} H ${drag.start[0]} Z`;
        })()
    : null;

  const xTicks = x.ticks(Math.max(3, Math.floor(innerWidth / 90)));
  const yTicks = y.ticks(6);
  const zeroVisible = yDomain[0] < 0 && yDomain[1] > 0;

  return (
    <div ref={containerRef} className="relative" style={{ minHeight: height }}>
      {width > 0 && (
        <svg width={width} height={height} role="group" aria-labelledby={titleId}>
          <title id={titleId}>{labels.title}</title>
          <desc>{labels.description}</desc>
          <defs>
            <clipPath id={clipId}>
              <rect x={-8} y={-8} width={innerWidth + 16} height={innerHeight + 16} />
            </clipPath>
          </defs>
          <g transform={`translate(${MARGIN.left}, ${MARGIN.top})`}>
            {yTicks.map((tick) => (
              <g key={`y-${tick}`}>
                <line x1={0} x2={innerWidth} y1={y(tick)} y2={y(tick)} stroke="var(--color-line)" />
                <text
                  x={-12}
                  y={y(tick)}
                  textAnchor="end"
                  dominantBaseline="central"
                  fontSize="11"
                  fill="var(--color-muted)"
                  className="tabular"
                >
                  {formatY(tick)}
                </text>
              </g>
            ))}
            {xTicks.map((tick) => (
              <text
                key={`x-${tick}`}
                x={x(tick)}
                y={innerHeight + 20}
                textAnchor="middle"
                fontSize="11"
                fill="var(--color-muted)"
                className="tabular"
              >
                {formatX(tick)}
              </text>
            ))}
            {zeroVisible && <line x1={0} x2={innerWidth} y1={y(0)} y2={y(0)} stroke="var(--color-faint)" />}
            <line x1={0} x2={innerWidth} y1={innerHeight} y2={innerHeight} stroke="var(--color-line-strong)" />

            <text x={innerWidth / 2} y={innerHeight + 40} textAnchor="middle" fontSize="12" fill="var(--color-muted)">
              {labels.xAxis}
            </text>
            <text
              transform={`translate(${-38}, ${innerHeight / 2}) rotate(-90)`}
              textAnchor="middle"
              fontSize="12"
              fill="var(--color-muted)"
            >
              {labels.yAxis}
            </text>

            <g clipPath={`url(#${clipId})`}>
              {drawn.map((point) => {
                const dimmed = (selected !== null && !selected.has(point.id)) || (highlighted !== null && !highlighted.has(point.id));
                const paint = painted.get(point.id) ?? point;
                const fill = paint.color ?? "var(--color-ink)";
                return (
                  <circle
                    key={point.id}
                    cx={point.px}
                    cy={point.py}
                    r={point.id === hoveredId ? 7 : 4.5}
                    stroke={paint.hollow ? "var(--color-faint)" : "var(--color-paper)"}
                    strokeWidth={paint.hollow ? 1.25 : 1.5}
                    opacity={dimmed ? 0.16 : 1}
                    // The fill is a style so that it can transition. Reduced motion switches every transition off (globals.css).
                    style={{
                      fill: paint.hollow ? "var(--color-paper)" : fill,
                      transition:
                        "fill 400ms var(--ease-out-soft), opacity 200ms ease, r 150ms ease, cx 500ms var(--ease-out-soft), cy 500ms var(--ease-out-soft)",
                    }}
                  />
                );
              })}
              {hovered && <circle cx={hovered.px} cy={hovered.py} r={11} fill="none" stroke="var(--color-ink)" strokeWidth="1.25" />}
            </g>

            {dragShape && <path d={dragShape} fill="var(--color-ink)" fillOpacity="0.06" stroke="var(--color-ink)" strokeWidth="1" />}

            <rect
              x={0}
              y={0}
              width={innerWidth}
              height={innerHeight}
              fill="transparent"
              className={hovered ? "cursor-pointer" : "cursor-crosshair"}
              style={{ touchAction: "pan-y" }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={(event) => {
                // A finger leaves the moment it lifts, which must not undo the tap it just made.
                if (event.pointerType !== "touch" && !dragRef.current) {
                  setHoveredId(null);
                }
              }}
              onPointerCancel={() => {
                touchStart.current = null;
                dragRef.current = null;
                setDrag(null);
              }}
            />
          </g>
        </svg>
      )}

      {hovered && !drag?.moved && (
        <ChartTooltip
          x={MARGIN.left + hovered.px}
          y={MARGIN.top + hovered.py - 6}
          align={hovered.px > innerWidth * 0.72 ? "left" : hovered.px < innerWidth * 0.28 ? "right" : "center"}
          className="pointer-events-auto"
        >
          {renderTooltip(hovered.id, pinned)}
        </ChartTooltip>
      )}
    </div>
  );
}
