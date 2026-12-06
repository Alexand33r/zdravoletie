/**
 * What the landing hero says about its typical error, built on the server from
 * the model metadata. Small on purpose: it travels to the browser with the hero.
 */

import type { HeldOutBaseline, Meta } from "./api/types";
import { servedCalibration } from "./interval";
import { heldoutBaseline, includesZero, type Estimate } from "./method";

export type ErrorStat = {
  /** Mean absolute error on unseen clients, in years, with its 95% confidence interval. */
  mae: Estimate;
  /** Times the model is trained, each with a different part of the client groups set aside for testing. */
  splits: number;
  /** Half the width of the range 9 in 10 scans fall in, in years; null when the API publishes no calibration. */
  range: number | null;
  /** The average for everyone over the same splits; null for an API from before it was published. */
  baseline: {
    mae: Estimate;
    /** Splits on which the model's error is below the average's. */
    better: number;
    splits: number;
    /** Whether the 95% interval of R² against the average reaches zero, as an ICU select value. */
    includesZero: "true" | "false";
  } | null;
};

type MetaLike = {
  heldout: Pick<Meta["heldout"], "mae" | "n_splits"> & { baseline?: Partial<HeldOutBaseline> | null };
  intervals?: Partial<Meta["intervals"]> | null;
};

const estimate = (summary: { mean: number; ci_lower: number; ci_upper: number }): Estimate => ({
  mean: summary.mean,
  ciLower: summary.ci_lower,
  ciUpper: summary.ci_upper,
});

export function errorStatOf(meta: MetaLike): ErrorStat {
  const baseline = heldoutBaseline(meta);
  return {
    mae: estimate(meta.heldout.mae),
    splits: meta.heldout.n_splits,
    range: servedCalibration(meta)?.served.half_width ?? null,
    baseline:
      baseline && baseline.mae
        ? {
            mae: estimate(baseline.mae),
            better: baseline.splits_better_mae,
            splits: baseline.splits,
            includesZero: includesZero(baseline.r2_vs_baseline.ci_lower),
          }
        : null,
  };
}

/** The error axis runs from zero to the widest interval's upper end, rounded up to a whole year, and at least to 4. */
export function errorAxisDomain(stat: Pick<ErrorStat, "mae" | "baseline">): [number, number] {
  const highest = Math.max(stat.mae.ciUpper, stat.baseline?.mae.ciUpper ?? 0);
  return [0, Math.max(4, Math.ceil(highest))];
}
