import { describe, expect, it } from "vitest";

import type { FeatureMeta } from "@/lib/api/types";
import { controlRange, effectiveChanges, isNoChange } from "@/lib/scenario";

function feature(overrides: Partial<FeatureMeta>): FeatureMeta {
  return {
    name: "waist",
    label: { en: "Waist", bg: "Талия" },
    unit: "cm",
    group: "dimensions",
    region: "waist",
    origin: "measured",
    note: null,
    derived: false,
    required: false,
    editable: true,
    linked: ["wc"],
    range: { min: 36, max: 150, step: 2, default: 84, integer: false },
    study: { p05: 68, median: 85, p95: 112, missing_rate: 0 },
    ...overrides,
  };
}

describe("controlRange", () => {
  it("centres on the scan's value and keeps it on the grid", () => {
    const range = controlRange(feature({}), 91.3);
    const stepsFromMin = (91.3 - range.min) / range.step;
    expect(Math.abs(stepsFromMin - Math.round(stepsFromMin))).toBeLessThan(1e-9);
    expect(range.min).toBeLessThan(91.3);
    expect(range.max).toBeGreaterThan(91.3);
    expect(range.max - range.min).toBeLessThanOrEqual(112 - 68 + 1e-9);
  });

  it("stays inside the input's bounds", () => {
    const range = controlRange(feature({}), 40);
    expect(range.min).toBeGreaterThanOrEqual(36);
  });

  it("uses whole steps for integer inputs", () => {
    const range = controlRange(
      feature({ range: { min: 1, max: 5, step: 1, default: 2, integer: true }, study: { p05: 1, median: 2, p95: 5, missing_rate: 0.3 } }),
      3,
    );
    expect(range).toEqual({ min: 1, max: 5, step: 1 });
  });
});

describe("effectiveChanges", () => {
  it("drops values equal to the measured ones", () => {
    expect(effectiveChanges({ waist: 90, fat: 20 }, { waist: 90, fat: 22 })).toEqual({ fat: 20 });
  });

  it("keeps a value for an input the scan did not have", () => {
    expect(effectiveChanges({ agility: 500 }, { agility: null })).toEqual({ agility: 500 });
  });
});

describe("isNoChange", () => {
  it("treats anything that would print as +0.0 as no change", () => {
    expect(isNoChange(0)).toBe(true);
    expect(isNoChange(0.04)).toBe(true);
    expect(isNoChange(-0.049)).toBe(true);
  });

  it("shows a change from a tenth of a year up", () => {
    expect(isNoChange(0.05)).toBe(false);
    expect(isNoChange(-0.05)).toBe(false);
    expect(isNoChange(0.4)).toBe(false);
  });
});
