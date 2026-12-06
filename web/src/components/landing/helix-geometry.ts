/** Geometry of the landing helix, shared by the WebGL scene and the static SVG. */

import type { HelixModel, ImportanceEntry } from "./helix-data";
import { HELIX_PALETTE } from "./helix-palette";

export type { ImportanceEntry };

type Vec3 = [number, number, number];

export type HelixRung = {
  /** Model feature this rung stands for. */
  feature: string;
  /** 0 for the most important feature. */
  rank: number;
  /** Mean absolute SHAP value, in years. */
  importance: number;
  /** Half-rung length in the global state, as a fraction of the helix radius. */
  globalLength: number;
  /** Signed half-rung length in the client state, as a fraction of the radius; null without a demo client. */
  clientLength: number | null;
  /** The demo client's contribution in years, and their value of the input. */
  contribution: number | null;
  value: number | null;
  /** Where the rung meets strand A and strand B. A rung that raises the estimate points to A. */
  a: Vec3;
  b: Vec3;
};

export const HELIX = {
  radius: 1.35,
  height: 9.2,
  turns: 3.1,
  /** How many rungs get a label and a larger node. */
  featured: 5,
} as const;

/** Slots along the strand, as fractions of its length, where the featured rungs sit. */
const FEATURED_SLOTS = [0.5, 0.33, 0.67, 0.2, 0.8];

/**
 * One rung per model feature. The most important features are placed at
 * spread-out slots near the middle so their labels do not collide; the rest
 * fill the remaining positions in rank order from the middle outwards.
 */
export function buildHelix(ranking: readonly ImportanceEntry[]): HelixRung[] {
  const count = ranking.length;
  if (count === 0) {
    return [];
  }
  const top = Math.max(...ranking.map((entry) => entry.mean_abs_shap));
  const slots: (number | null)[] = Array.from({ length: count }, () => null);
  const featured = Math.min(HELIX.featured, count);
  for (let rank = 0; rank < featured; rank += 1) {
    let index = Math.round(FEATURED_SLOTS[rank]! * (count - 1));
    while (slots[index] !== null) {
      index = (index + 1) % count;
    }
    slots[index] = rank;
  }
  // Remaining ranks alternate outwards from the centre.
  const centre = Math.floor(count / 2);
  const order: number[] = [];
  for (let offset = 0; order.length < count; offset += 1) {
    for (const index of offset === 0 ? [centre] : [centre - offset, centre + offset]) {
      if (index >= 0 && index < count) {
        order.push(index);
      }
    }
  }
  let rank = featured;
  for (const index of order) {
    if (slots[index] === null && rank < count) {
      slots[index] = rank;
      rank += 1;
    }
  }

  return slots.map((slotRank, index) => {
    const position = count === 1 ? 0.5 : index / (count - 1);
    const angle = position * HELIX.turns * Math.PI * 2;
    const y = (position - 0.5) * HELIX.height;
    const x = Math.cos(angle) * HELIX.radius;
    const z = Math.sin(angle) * HELIX.radius;
    const entry = ranking[slotRank ?? 0]!;
    return {
      feature: entry.feature,
      rank: slotRank ?? 0,
      importance: entry.mean_abs_shap,
      globalLength: top > 0 ? entry.mean_abs_shap / top : 0,
      clientLength: null,
      contribution: null,
      value: null,
      a: [x, y, z],
      b: [-x, y, -z],
    };
  });
}

/** The helix for a model: both states on the model's shared scale. Rank order is the model's. */
export function buildModelHelix(model: HelixModel): HelixRung[] {
  const byFeature = new Map(model.data.map((datum) => [datum.feature, datum]));
  return buildHelix(model.data.map((datum) => ({ feature: datum.feature, mean_abs_shap: datum.importance }))).map((rung) => {
    const datum = byFeature.get(rung.feature)!;
    return {
      ...rung,
      globalLength: datum.globalLength,
      clientLength: datum.clientLength,
      contribution: datum.contribution,
      value: datum.value,
    };
  });
}

/** Shortest bar drawn, as a fraction of the radius, so an input that contributes nothing still shows. */
export const BAR_FLOOR = 0.05;

/** Contributions of at least this many years are coloured and anchored on their side in the client state. */
export const NOTICEABLE_YEARS = 0.01;

/** The shortest bar for a noticeable contribution in the client state, as a fraction of the radius. */
export const CLIENT_BAR_FLOOR = 0.08;

/** Whether the demo client's contribution is big enough to take a raise or lower colour and a side. */
export function isNoticeable(rung: Pick<HelixRung, "contribution">): boolean {
  return rung.contribution !== null && Math.abs(rung.contribution) >= NOTICEABLE_YEARS;
}

/** Seconds the helix takes to morph from one view to the other. */
export const MORPH_SECONDS = 0.8;

/**
 * One frame of the morph between the views: the linear clock moves towards the
 * view on show (0 global, 1 client) by the time passed, and never past it.
 * The drawn morph is `easeMorph` of the clock.
 */
export function stepMorph(clock: number, target: 0 | 1, delta: number, seconds = MORPH_SECONDS): number {
  const step = Math.max(0, delta) / seconds;
  return target > clock ? Math.min(target, clock + step) : Math.max(target, clock - step);
}

/** Slow at both ends, so the bars set off and arrive gently. */
export function easeMorph(clock: number): number {
  const x = Math.min(1, Math.max(0, clock));
  return x * x * (3 - 2 * x);
}

/** Clearance below the fixed site header, in pixels: its 64 px and a margin. */
export const HEADER_CLEARANCE = 80;

/**
 * Where the feature panel goes, as a top offset in the hero, so it never covers
 * the selected rung. Its usual place is the lower right; when the rung's tip
 * falls in that band it moves to the upper right, below the fixed header.
 * `visibleTop` is how far the hero has scrolled under the top of the viewport.
 */
export function panelPlacement({
  tipY,
  visibleTop,
  heroHeight,
  panelHeight,
  bottomMargin,
  gap = 16,
}: {
  tipY: number | null;
  visibleTop: number;
  heroHeight: number;
  panelHeight: number;
  bottomMargin: number;
  gap?: number;
}): { top: number; slot: "upper" | "lower" } {
  const lower = heroHeight - bottomMargin - panelHeight;
  const upper = Math.max(0, visibleTop) + HEADER_CLEARANCE;
  if (tipY === null) {
    return { top: lower, slot: "lower" };
  }
  const clear = (top: number) => tipY < top - gap || tipY > top + panelHeight + gap;
  if (clear(lower)) {
    return { top: lower, slot: "lower" };
  }
  if (clear(upper)) {
    return { top: upper, slot: "upper" };
  }
  // Neither band is clear: the one whose middle is farther from the tip.
  return Math.abs(tipY - (upper + panelHeight / 2)) > Math.abs(tipY - (lower + panelHeight / 2))
    ? { top: upper, slot: "upper" }
    : { top: lower, slot: "lower" };
}

/**
 * The visible bar of a rung at morph t, as signed distances from the axis
 * towards strand A, in fractions of the radius. Global state: symmetric, each
 * half as long as the importance. Client state: one half-rung as long as the
 * contribution, towards A when it raises the estimate and towards B when it
 * lowers it. `tip` is the end farther from the axis.
 */
export function rungBar(
  rung: Pick<HelixRung, "globalLength" | "clientLength"> & { contribution?: number | null },
  t: number,
): { from: number; to: number; tip: number } {
  const clientLength = rung.clientLength;
  const [clientFrom, clientTo] =
    clientLength === null ? [-rung.globalLength, rung.globalLength] : clientLength >= 0 ? [0, clientLength] : [clientLength, 0];
  const from = -rung.globalLength + (clientFrom + rung.globalLength) * t;
  const to = rung.globalLength + (clientTo - rung.globalLength) * t;
  const anchored = clientLength !== null && isNoticeable({ contribution: rung.contribution ?? null });
  const floor = anchored ? BAR_FLOOR + (CLIENT_BAR_FLOOR - BAR_FLOOR) * t : BAR_FLOOR;
  let floorFrom = from;
  let floorTo = to;
  if (to - from < floor) {
    const middle = (from + to) / 2;
    floorFrom = middle - floor / 2;
    floorTo = middle + floor / 2;
    if (anchored) {
      // Grow away from the axis on the side of the sign, and blend with the symmetric floor by t so nothing jumps.
      const [outFrom, outTo] = clientLength >= 0 ? [from, from + floor] : [to - floor, to];
      floorFrom += (outFrom - floorFrom) * t;
      floorTo += (outTo - floorTo) * t;
    }
  }
  return { from: floorFrom, to: floorTo, tip: Math.abs(floorTo) >= Math.abs(floorFrom) ? floorTo : floorFrom };
}

/** The point on a rung's line at a signed distance from the axis, in fractions of the radius towards strand A. */
export function alongRung(rung: Pick<HelixRung, "a">, distance: number): Vec3 {
  return [rung.a[0] * distance, rung.a[1], rung.a[2] * distance];
}

/**
 * Points along one of the two strands, ends included. The rungs sit on the
 * same curve, so a strand drawn through these points passes through every node.
 */
export function strandPoints(strand: 0 | 1, samples: number): [number, number, number][] {
  const sign = strand === 0 ? 1 : -1;
  return Array.from({ length: samples + 1 }, (_, index) => {
    const position = index / samples;
    const angle = position * HELIX.turns * Math.PI * 2;
    return [sign * Math.cos(angle) * HELIX.radius, (position - 0.5) * HELIX.height, sign * Math.sin(angle) * HELIX.radius];
  });
}

/** Orthographic projection used by the static SVG, after a turn about the vertical axis. */
export function project(point: [number, number, number], turn: number): { x: number; y: number; depth: number } {
  const [x, y, z] = point;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return { x: x * cos + z * sin, y: -y, depth: -x * sin + z * cos };
}

/**
 * The helpers and colours the WebGL scene needs, handed to it by the hero. The
 * scene then imports this module and the palette for types only, so they stay
 * in the page's own chunk instead of becoming more requests on the first load.
 */
export const helixGeometry = {
  alongRung,
  easeMorph,
  HELIX,
  isNoticeable,
  palette: HELIX_PALETTE,
  rungBar,
  stepMorph,
  strandPoints,
} as const;
export type HelixGeometry = typeof helixGeometry;
