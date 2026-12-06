import { alongRung, HELIX, project, rungBar, strandPoints, type HelixRung } from "./helix-geometry";
import { HELIX_PALETTE as PALETTE } from "./helix-palette";

type HelixFallbackProps = {
  rungs: readonly HelixRung[];
  /** Upright beside the text on a wide screen, or lying across a phone screen above it. */
  layout?: "column" | "band";
  className?: string;
};

const TURN = 0.6;
const SCALE = 40;
const SAMPLES = { column: 160, band: 120 } as const;
/** Room beside the strands, in helix units. The band keeps little, so it spans a phone screen at a low height. */
const MARGIN = { column: 1.4, band: 0.3 } as const;

type Point = { x: number; y: number; depth: number };

/** Rounded so the server and the browser print the same attribute, and the markup stays small. */
function px(value: number): number {
  return Math.round(value * SCALE * 10) / 10;
}

/** Screen position of a projected point: upright, or turned a quarter so the axis runs left to right. */
function place(point: Point, layout: "column" | "band"): [number, number] {
  return layout === "column" ? [px(point.x), px(point.y)] : [px(-point.y), px(point.x)];
}

/** One strand as two paths, the stretches facing away from the viewer and the stretches facing it, each a run of polylines. */
function strandPaths(strand: 0 | 1, layout: "column" | "band"): { back: string; front: string } {
  const points = strandPoints(strand, SAMPLES[layout]).map((point) => project(point, TURN));
  let back = "";
  let front = "";
  let side: "back" | "front" | null = null;
  for (let index = 1; index < points.length; index += 1) {
    const from = points[index - 1]!;
    const to = points[index]!;
    const facing = from.depth + to.depth > 0 ? "front" : "back";
    const [fx, fy] = place(from, layout);
    const [tx, ty] = place(to, layout);
    // A new run starts where the strand turns from one side to the other.
    const segment = facing === side ? `L${tx} ${ty}` : `M${fx} ${fy}L${tx} ${ty}`;
    if (facing === "front") {
      front += segment;
    } else {
      back += segment;
    }
    side = facing;
  }
  return { back, front };
}

/**
 * Static picture of the helix in its global state: each bar as long as its
 * input's importance, as in the canvas, and in the same colours: neutral rungs,
 * the five largest lit, quiet strands. It is what the server renders, what a
 * phone keeps, what stays when motion is reduced or WebGL is missing, and what
 * the canvas fades in over.
 */
export function HelixFallback({ rungs, layout = "column", className }: HelixFallbackProps) {
  const across = (HELIX.radius * 2 + MARGIN[layout]) * SCALE;
  const along = (HELIX.height + 1) * SCALE;
  const [width, height] = layout === "column" ? [across, along] : [along, across];
  const strands = ([0, 1] as const).map((strand) => strandPaths(strand, layout));
  // Bars as two paths and beads as three, by how near they are, rather than hundreds of elements:
  // the markup stays small and there is little for the browser to hydrate.
  let litBars = "";
  let plainBars = "";
  const beads = ["", "", ""];
  for (const rung of rungs) {
    const bar = rungBar(rung, 0);
    const [x1, y1] = place(project(alongRung(rung, bar.from), TURN), layout);
    const [x2, y2] = place(project(alongRung(rung, bar.to), TURN), layout);
    const segment = `M${x1} ${y1}L${x2} ${y2}`;
    if (rung.rank < HELIX.featured) {
      litBars += segment;
    } else {
      plainBars += segment;
    }
    for (const end of [rung.a, rung.b]) {
      const point = project(end, TURN);
      const [x, y] = place(point, layout);
      const bucket = Math.min(2, Math.floor(((point.depth + HELIX.radius) / (2 * HELIX.radius)) * 3));
      beads[bucket] += `M${x} ${y}h0`;
    }
  }

  return (
    <svg
      viewBox={`${-width / 2} ${-height / 2} ${width} ${height}`}
      aria-hidden="true"
      className={className}
      preserveAspectRatio="xMidYMid meet"
      fill="none"
      strokeLinecap="round"
    >
      {strands.map((strand, index) => (
        <path key={`back-${index}`} d={strand.back} stroke={PALETTE.strand} strokeOpacity={0.45} strokeWidth={1.4} />
      ))}
      <path d={plainBars} stroke={PALETTE.neutral} strokeWidth={2.6} />
      <path d={litBars} stroke={PALETTE.lit} strokeWidth={2.6} />
      {beads.map((d, bucket) => (
        <path key={bucket} d={d} stroke={PALETTE.strand} strokeOpacity={[0.5, 0.75, 1][bucket]} strokeWidth={3.2} />
      ))}
      {strands.map((strand, index) => (
        <path key={`front-${index}`} d={strand.front} stroke={PALETTE.strand} strokeWidth={1.8} />
      ))}
    </svg>
  );
}
