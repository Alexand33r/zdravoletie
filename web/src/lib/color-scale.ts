import { quantileSorted } from "d3-array";

import { stepDigits } from "./format";

/**
 * Sequential ramp for colouring points by an input, low to high: gold, green,
 * teal, blue, indigo. Hue and lightness both change, lightness only falls, and
 * the lightest stop still has 3:1 against the page paper, so a low value does
 * not disappear. Hues are chosen so that neighbouring classes stay apart under
 * the common colour-vision deficiencies.
 */
export const RAMP = ["#b48f14", "#3a9068", "#077577", "#035674", "#11356f", "#26075c"] as const;

/** An input with this many distinct values or fewer is a set of classes, not a measure. */
export const DISCRETE_LIMIT = 8;
/** The continuous scale runs between these percentiles; values beyond take the end colour. */
const CLAMP_LOW = 0.02;
const CLAMP_HIGH = 0.98;

/** The colour at `t` from 0 (lowest) to 1 (highest), interpolated between the ramp stops. */
export function rampColor(t: number): string {
  const position = Math.min(1, Math.max(0, t)) * (RAMP.length - 1);
  const index = Math.min(RAMP.length - 2, Math.floor(position));
  const share = position - index;
  const channels = [1, 3, 5].map((at) => {
    const from = parseInt(RAMP[index]!.slice(at, at + 2), 16);
    const to = parseInt(RAMP[index + 1]!.slice(at, at + 2), 16);
    return Math.round(from + (to - from) * share)
      .toString(16)
      .padStart(2, "0");
  });
  return `#${channels.join("")}`;
}

export type ColorScale =
  | {
      kind: "discrete";
      /** The distinct values, ascending, each with its colour. */
      classes: readonly { value: number; color: string }[];
      colorOf: (value: number) => string;
    }
  | {
      kind: "continuous";
      /** The values at the two ends of the ramp. */
      low: number;
      high: number;
      /** Whether any value lies beyond that end and is drawn in the end colour. */
      clampedLow: boolean;
      clampedHigh: boolean;
      colorOf: (value: number) => string;
    };

/**
 * A colour for each value of one input, from the input's own column. Values
 * that read the same at the input's precision count as one value. Null when
 * there is nothing to colour.
 */
export function colorScaleFor(values: readonly number[], step?: number): ColorScale | null {
  if (values.length === 0) {
    return null;
  }
  const factor = step !== undefined && step > 0 ? 10 ** stepDigits(step) : null;
  const rounded = (value: number) => (factor ? Math.round(value * factor) / factor : value);
  const distinct = [...new Set(values.map(rounded))].sort((a, b) => a - b);

  if (distinct.length <= DISCRETE_LIMIT) {
    const classes = distinct.map((value, index) => ({
      value,
      color: rampColor(distinct.length === 1 ? 0.5 : index / (distinct.length - 1)),
    }));
    const byValue = new Map(classes.map((entry) => [entry.value, entry.color]));
    return { kind: "discrete", classes, colorOf: (value) => byValue.get(rounded(value)) ?? rampColor(0.5) };
  }

  const sorted = [...values].sort((a, b) => a - b);
  const min = sorted[0]!;
  const max = sorted[sorted.length - 1]!;
  let low = quantileSorted(sorted, CLAMP_LOW)!;
  let high = quantileSorted(sorted, CLAMP_HIGH)!;
  // Nearly every scan carries one value: the percentiles meet, so the ramp spans everything instead.
  if (high <= low) {
    [low, high] = [min, max];
  }
  return {
    kind: "continuous",
    low,
    high,
    clampedLow: min < low,
    clampedHigh: max > high,
    colorOf: (value) => rampColor((value - low) / (high - low)),
  };
}
