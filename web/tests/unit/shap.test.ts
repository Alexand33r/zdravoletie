import { describe, expect, it } from "vitest";

import type { Attribution } from "@/lib/api/types";
import { buildWaterfall, OTHER_KEY, rankAttributions, sumBy, topAttributions, waterfallExtent } from "@/lib/shap";

const attributions: Attribution[] = [
  { feature: "a", value: 1, shap: 0.5, imputed: false },
  { feature: "b", value: 2, shap: -1.5, imputed: false },
  { feature: "c", value: 3, shap: 0.25, imputed: true },
  { feature: "d", value: 4, shap: -0.1, imputed: false },
];
const BASE = 0.75;
const TOTAL = BASE + attributions.reduce((sum, a) => sum + a.shap, 0);

describe("buildWaterfall", () => {
  it("orders rows by absolute contribution and ends at the prediction", () => {
    const rows = buildWaterfall(attributions, BASE, 10);
    expect(rows.map((row) => row.key)).toEqual(["b", "a", "c", "d"]);
    expect(rows[0]!.from).toBe(BASE);
    expect(rows[rows.length - 1]!.to).toBeCloseTo(TOTAL, 12);
    for (let index = 1; index < rows.length; index += 1) {
      expect(rows[index]!.from).toBeCloseTo(rows[index - 1]!.to, 12);
    }
  });

  it("folds the tail into one net row", () => {
    const rows = buildWaterfall(attributions, BASE, 2);
    expect(rows.map((row) => row.key)).toEqual(["b", "a", OTHER_KEY]);
    const other = rows[2]!;
    expect(other.count).toBe(2);
    expect(other.shap).toBeCloseTo(0.15, 12);
    expect(other.to).toBeCloseTo(TOTAL, 12);
  });

  it("keeps a pinned feature out of the tail", () => {
    const rows = buildWaterfall(attributions, BASE, 1, ["d"]);
    expect(rows.map((row) => row.key)).toEqual(["b", "d", OTHER_KEY]);
    expect(rows[rows.length - 1]!.to).toBeCloseTo(TOTAL, 12);
  });

  it("carries the input value and the imputed flag", () => {
    const row = buildWaterfall(attributions, BASE, 10).find((candidate) => candidate.key === "c");
    expect(row).toMatchObject({ value: 3, imputed: true });
  });
});

describe("helpers", () => {
  it("ranks without mutating the input", () => {
    const copy = [...attributions];
    rankAttributions(attributions);
    expect(attributions).toEqual(copy);
  });

  it("takes the largest contributions whatever their sign", () => {
    expect(topAttributions(attributions, 3).map((a) => a.feature)).toEqual(["b", "a", "c"]);
    expect(topAttributions(attributions, 10)).toHaveLength(attributions.length);
    expect(topAttributions(attributions, 0)).toEqual([]);
    expect(topAttributions([], 3)).toEqual([]);
  });

  it("finds the extent including the base value", () => {
    const [low, high] = waterfallExtent(buildWaterfall(attributions, BASE, 10), BASE);
    expect(low).toBeCloseTo(BASE - 1.5, 12);
    expect(high).toBe(BASE);
  });

  it("splits a feature between the regions it is drawn on", () => {
    const totals = sumBy(attributions, (feature) => (feature === "a" ? ["left", "right"] : feature === "b" ? ["left"] : []));
    expect(totals.get("left")).toBeCloseTo(0.25 - 1.5, 12);
    expect(totals.get("right")).toBeCloseTo(0.25, 12);
  });
});
