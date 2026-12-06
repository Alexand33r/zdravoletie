/**
 * The prediction interval as the site shows it. An API from before intervals
 * existed sends predictions and metadata without them; the site then keeps the
 * typical-error band and says nothing about a range, rather than failing.
 */

import type { Meta, Prediction } from "./api/types";

export type PredictionRange = {
  level: number;
  /** Age gap, in years. */
  low: number;
  high: number;
  /** bodyAge, when the age is known. */
  bodyLow: number | null;
  bodyHigh: number | null;
};

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** The prediction's interval, or null when the answer carries none that can be shown. */
export function rangeOf(
  prediction: Pick<Prediction, "age_gap"> & { interval?: Partial<Prediction["interval"]> | null },
): PredictionRange | null {
  const interval = prediction.interval;
  if (!interval || !finite(interval.level) || !finite(interval.age_gap_low) || !finite(interval.age_gap_high)) {
    return null;
  }
  const { age_gap_low: low, age_gap_high: high } = interval;
  if (!(low <= prediction.age_gap && prediction.age_gap <= high)) {
    return null;
  }
  const bodyKnown = finite(interval.body_age_low) && finite(interval.body_age_high);
  return {
    level: interval.level,
    low,
    high,
    bodyLow: bodyKnown ? interval.body_age_low! : null,
    bodyHigh: bodyKnown ? interval.body_age_high! : null,
  };
}

export type IntervalLevel = Meta["intervals"]["levels"][number];

/** What the calibration measured at the served level, or null when the API publishes no calibration. */
export function servedCalibration(meta: { intervals?: Partial<Meta["intervals"]> | null }): {
  served: IntervalLevel;
  levels: IntervalLevel[];
  intervals: Meta["intervals"];
} | null {
  const intervals = meta.intervals;
  if (!intervals || !Array.isArray(intervals.levels) || !finite(intervals.served_level)) {
    return null;
  }
  const served = intervals.levels.find((level) => Math.abs(level.nominal - intervals.served_level!) < 1e-9);
  return served ? { served, levels: intervals.levels, intervals: intervals as Meta["intervals"] } : null;
}

/** A share between 0 and 1 as a whole percentage, for "90%". */
export function percent(share: number): number {
  return Math.round(share * 100);
}
