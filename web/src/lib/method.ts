import type { ExperimentBaseline, ExperimentSummaryRow, HeldOutBaseline } from "./api/types";

export type Metric = ExperimentSummaryRow["metric"];
export type Estimate = { mean: number; ciLower: number; ciUpper: number };

/** The mean and its confidence interval for the first summary row on `metric` that `match` accepts. */
export function estimateOf(
  rows: readonly ExperimentSummaryRow[],
  metric: Metric,
  match: (row: ExperimentSummaryRow) => boolean,
): Estimate | undefined {
  const row = rows.find((candidate) => candidate.metric === metric && match(candidate));
  return row ? { mean: row.mean, ciLower: row.ci_lower, ciUpper: row.ci_upper } : undefined;
}

/** One estimate per model, in the order asked for. A model the summary does not cover is left out. */
export function estimatesByModel<M extends string>(
  rows: readonly ExperimentSummaryRow[],
  metric: Metric,
  models: readonly M[],
): { model: M; estimate: Estimate }[] {
  return models.flatMap((model) => {
    const estimate = estimateOf(rows, metric, (row) => row.model === model);
    return estimate ? [{ model, estimate }] : [];
  });
}

/** The average for everyone on one metric: its mean over the splits, its value per split, and how a model fares against it. */
export type BaselineView = {
  estimate: Estimate;
  bySplit: Map<number, number>;
  /** Splits on which the model's error is below the baseline's; for R² there is no such count. */
  better: number | null;
  splits: number;
  /** The model's R² measured against the baseline instead of each test set's own mean. */
  r2: Estimate | null;
  /** Splits whose test part is the group of scans without a client code. */
  unidentified: number;
};

export function baselineFor(baseline: ExperimentBaseline | null | undefined, metric: Metric, model: string): BaselineView | undefined {
  const summary = baseline?.summary.find((row) => row.metric === metric);
  if (!baseline || !summary) {
    return undefined;
  }
  const key = metric === "MAE" ? "mae" : metric === "RMSE" ? "rmse" : "r2";
  const comparison = baseline.comparison.find((row) => row.model === model);
  const r2 = comparison?.r2_vs_baseline;
  return {
    estimate: { mean: summary.mean, ciLower: summary.ci_lower, ciUpper: summary.ci_upper },
    bySplit: new Map(baseline.scores.map((row) => [row.split, row[key]])),
    better: !comparison || metric === "R2" ? null : metric === "MAE" ? comparison.splits_better_mae : comparison.splits_better_rmse,
    splits: comparison?.splits ?? baseline.scores.length,
    r2: r2 ? { mean: r2.mean, ciLower: r2.ci_lower, ciUpper: r2.ci_upper } : null,
    unidentified: baseline.scores.filter((row) => row.unidentified_test).length,
  };
}

/**
 * The served model against the average for everyone, from the model metadata.
 * An API from before it was published sends none; the statements built on it are then left out.
 */
export function heldoutBaseline(meta: { heldout: { baseline?: Partial<HeldOutBaseline> | null } }): HeldOutBaseline | null {
  const baseline = meta.heldout.baseline;
  return baseline && baseline.r2_vs_baseline && typeof baseline.splits_better_mae === "number" ? (baseline as HeldOutBaseline) : null;
}

/**
 * Whether a 95% interval of R² against the average for everyone reaches zero or below,
 * so the model's advantage over that average is not established. As "true" or "false", for an ICU select.
 */
export function includesZero(lower: number): "true" | "false" {
  return lower <= 0 ? "true" : "false";
}
