import { describe, expect, it } from "vitest";

import type { ExperimentBaseline, ExperimentSummaryRow, HeldOutBaseline } from "@/lib/api/types";
import { baselineFor, estimateOf, estimatesByModel, heldoutBaseline, includesZero } from "@/lib/method";

function row(
  metric: ExperimentSummaryRow["metric"],
  model: string,
  mean: number,
  extra: Partial<ExperimentSummaryRow> = {},
): ExperimentSummaryRow {
  return { metric, model, mean, ci_lower: mean - 0.3, ci_upper: mean + 0.3, std: 0.9, ...extra };
}

const summary: ExperimentSummaryRow[] = [
  row("MAE", "Ridge", 2.6),
  row("R2", "RandomForest", -0.47),
  row("MAE", "RandomForest", 2.51),
  row("MAE", "RandomForest", 2.4, { regime: "RealPlusSynth" }),
  row("MAE", "SVR", 2.9),
];

describe("estimateOf", () => {
  it("takes the row for the metric asked for, with its interval", () => {
    const estimate = estimateOf(summary, "MAE", (candidate) => candidate.model === "RandomForest");
    expect(estimate?.mean).toBe(2.51);
    expect(estimate?.ciLower).toBeCloseTo(2.21, 12);
    expect(estimate?.ciUpper).toBeCloseTo(2.81, 12);
  });

  it("can narrow further than the model", () => {
    const estimate = estimateOf(summary, "MAE", (candidate) => candidate.model === "RandomForest" && candidate.regime === "RealPlusSynth");
    expect(estimate?.mean).toBe(2.4);
  });

  it("has nothing for a metric the summary does not cover", () => {
    expect(estimateOf(summary, "RMSE", () => true)).toBeUndefined();
  });
});

describe("estimatesByModel", () => {
  it("follows the order asked for, not the order of the data", () => {
    const rows = estimatesByModel(summary, "MAE", ["RandomForest", "SVR", "Ridge"]);
    expect(rows.map((entry) => entry.model)).toEqual(["RandomForest", "SVR", "Ridge"]);
    expect(rows.map((entry) => entry.estimate.mean)).toEqual([2.51, 2.9, 2.6]);
  });

  it("leaves out a model with no row instead of drawing it at zero", () => {
    const rows = estimatesByModel(summary, "MAE", ["RandomForest", "GradientBoosting"]);
    expect(rows.map((entry) => entry.model)).toEqual(["RandomForest"]);
  });

  it("does not mix metrics", () => {
    expect(estimatesByModel(summary, "R2", ["RandomForest", "Ridge"]).map((entry) => entry.estimate.mean)).toEqual([-0.47]);
  });
});

const summaryOf = (mean: number) => ({ mean, std: 0.5, ci_lower: mean - 0.2, ci_upper: mean + 0.2 });

const baseline: ExperimentBaseline = {
  scores: [
    { split: 0, unidentified_test: false, n_test: 13, mae: 3.1, rmse: 3.9, r2: -0.4 },
    { split: 1, unidentified_test: true, n_test: 113, mae: 3.5, rmse: 4.2, r2: -1.1 },
  ],
  summary: [
    { metric: "MAE", ...summaryOf(2.74) },
    { metric: "RMSE", ...summaryOf(3.65) },
    { metric: "R2", ...summaryOf(-0.87) },
  ],
  comparison: [
    { model: "RandomForest", splits: 30, splits_better_mae: 25, splits_better_rmse: 27, r2_vs_baseline: summaryOf(0.22) },
    { model: "Ridge", splits: 30, splits_better_mae: 21, splits_better_rmse: 25, r2_vs_baseline: summaryOf(0.22) },
  ],
};

describe("baselineFor", () => {
  it("reads the average for everyone on the metric asked for, split by split", () => {
    const view = baselineFor(baseline, "RMSE", "RandomForest");
    expect(view?.estimate.mean).toBe(3.65);
    expect(view?.bySplit.get(1)).toBe(4.2);
    expect(view?.splits).toBe(30);
    expect(view?.unidentified).toBe(1);
  });

  it("counts the splits the model wins on the metric shown, and has no such count for R²", () => {
    expect(baselineFor(baseline, "MAE", "RandomForest")?.better).toBe(25);
    expect(baselineFor(baseline, "RMSE", "RandomForest")?.better).toBe(27);
    expect(baselineFor(baseline, "MAE", "Ridge")?.better).toBe(21);
    const r2 = baselineFor(baseline, "R2", "RandomForest");
    expect(r2?.better).toBeNull();
    expect(r2?.estimate.mean).toBe(-0.87);
    expect(r2?.r2?.mean).toBe(0.22);
  });

  it("is absent when the API sends no baseline", () => {
    expect(baselineFor(undefined, "MAE", "RandomForest")).toBeUndefined();
    expect(baselineFor(null, "MAE", "RandomForest")).toBeUndefined();
  });
});

describe("heldoutBaseline", () => {
  const served: HeldOutBaseline = {
    mae: summaryOf(2.74),
    rmse: summaryOf(3.65),
    r2_vs_baseline: summaryOf(0.22),
    splits: 30,
    splits_better_mae: 25,
    splits_better_rmse: 27,
    unidentified_test_splits: 3,
  };

  it("passes a complete baseline through", () => {
    expect(heldoutBaseline({ heldout: { baseline: served } })).toBe(served);
  });

  it("is null for an API from before the baseline was published", () => {
    expect(heldoutBaseline({ heldout: {} })).toBeNull();
    expect(heldoutBaseline({ heldout: { baseline: { splits: 30 } } })).toBeNull();
  });
});

describe("includesZero", () => {
  it("is true when the interval's lower end reaches zero, which leaves the advantage unestablished", () => {
    expect(includesZero(-0.16)).toBe("true");
    expect(includesZero(0)).toBe("true");
    expect(includesZero(0.1)).toBe("false");
  });
});
