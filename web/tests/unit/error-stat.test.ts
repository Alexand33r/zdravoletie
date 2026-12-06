import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";

import type { HeldOutBaseline } from "@/lib/api/types";
import { errorAxisDomain, errorStatOf } from "@/lib/error-stat";
import bg from "@/messages/bg.json";
import en from "@/messages/en.json";

const summary = (mean: number, ci_lower: number, ci_upper: number) => ({ mean, ci_lower, ci_upper, std: 1 });

function baseline(r2Lower: number): HeldOutBaseline {
  return {
    mae: summary(2.74, 1.88, 3.6),
    rmse: summary(3.4, 2.4, 4.4),
    r2_vs_baseline: summary(0.15, r2Lower, 0.3),
    splits: 30,
    splits_better_mae: 25,
    splits_better_rmse: 24,
    unidentified_test_splits: 6,
  };
}

function meta(heldoutBaseline: Partial<HeldOutBaseline> | null | undefined) {
  return {
    heldout: { mae: summary(2.51, 1.43, 3.59), n_splits: 30, baseline: heldoutBaseline },
    intervals: {
      served_level: 0.9,
      levels: [{ nominal: 0.9, half_width: 4.76, observed: 0.9, n: 100 }],
    } as never,
  };
}

describe("errorStatOf", () => {
  it("takes the error, its interval, the splits and the range from the metadata", () => {
    const stat = errorStatOf(meta(baseline(0.05)));
    expect(stat.mae).toEqual({ mean: 2.51, ciLower: 1.43, ciUpper: 3.59 });
    expect(stat.splits).toBe(30);
    expect(stat.range).toBe(4.76);
    expect(stat.baseline).toEqual({
      mae: { mean: 2.74, ciLower: 1.88, ciUpper: 3.6 },
      better: 25,
      splits: 30,
      includesZero: "false",
    });
  });

  it("says no advantage is established when the R² interval reaches zero", () => {
    expect(errorStatOf(meta(baseline(-0.02))).baseline?.includesZero).toBe("true");
    expect(errorStatOf(meta(baseline(0))).baseline?.includesZero).toBe("true");
  });

  it("drops the comparison when an older API sends no baseline", () => {
    expect(errorStatOf(meta(undefined)).baseline).toBeNull();
    expect(errorStatOf(meta(null)).baseline).toBeNull();
    expect(errorStatOf(meta({ mae: summary(2.74, 1.88, 3.6) })).baseline).toBeNull();
  });

  it("leaves the range out when the API publishes no calibration", () => {
    expect(errorStatOf({ heldout: meta(null).heldout }).range).toBeNull();
  });
});

describe("errorAxisDomain", () => {
  const mae = { mean: 2.51, ciLower: 1.43, ciUpper: 3.59 };

  it("runs from zero to the largest upper end rounded up to a whole year", () => {
    const stat = errorStatOf(meta({ ...baseline(0.05), mae: summary(3.9, 2.8, 5.2) }));
    expect(errorAxisDomain(stat)).toEqual([0, 6]);
  });

  it("reaches at least 4 years", () => {
    expect(errorAxisDomain({ mae, baseline: null })).toEqual([0, 4]);
    expect(errorAxisDomain(errorStatOf(meta(baseline(0.05))))).toEqual([0, 4]);
  });

  it("keeps a whole number as it is", () => {
    expect(errorAxisDomain({ mae: { ...mae, ciUpper: 5 }, baseline: null })).toEqual([0, 5]);
  });
});

describe("the comparison line", () => {
  const line = (messages: typeof en, includesZero: "true" | "false") =>
    createTranslator({ locale: "en", messages, namespace: "landing.hero.measure" })("baseline", {
      baseline: "2.7",
      better: 25,
      splits: 30,
      includesZero,
    });

  it("adds that no advantage is established only when the interval reaches zero", () => {
    expect(line(en, "true")).toBe(
      "The average for everyone (training data) misses by 2.7 years. The model does better on 25 of 30 splits, but no advantage is established.",
    );
    expect(line(en, "false")).toBe(
      "The average for everyone (training data) misses by 2.7 years. The model does better on 25 of 30 splits.",
    );
    expect(line(bg as typeof en, "true")).toMatch(/разделяния, но предимство не е доказано\.$/);
    expect(line(bg as typeof en, "false")).toMatch(/от 30 разделяния\.$/);
  });
});
