import { describe, expect, it } from "vitest";

import { percent, rangeOf, servedCalibration } from "@/lib/interval";

const interval = { level: 0.9, age_gap_low: -4.26, age_gap_high: 5.26, body_age_low: 23.7, body_age_high: 33.3 };

describe("rangeOf", () => {
  it("reads the interval of an API answer", () => {
    expect(rangeOf({ age_gap: 0.5, interval })).toEqual({ level: 0.9, low: -4.26, high: 5.26, bodyLow: 23.7, bodyHigh: 33.3 });
  });

  it("leaves the bodyAge range out when the age is unknown", () => {
    expect(rangeOf({ age_gap: 0.5, interval: { ...interval, body_age_low: null, body_age_high: null } })).toMatchObject({
      bodyLow: null,
      bodyHigh: null,
    });
  });

  it("returns nothing for an answer from an API without intervals, or one that cannot be right", () => {
    expect(rangeOf({ age_gap: 0.5 })).toBeNull();
    expect(rangeOf({ age_gap: 0.5, interval: null })).toBeNull();
    expect(rangeOf({ age_gap: 0.5, interval: { level: 0.9 } })).toBeNull();
    expect(rangeOf({ age_gap: 0.5, interval: { ...interval, age_gap_low: Number.NaN } })).toBeNull();
    // A range that does not hold its own estimate is not shown.
    expect(rangeOf({ age_gap: 9, interval })).toBeNull();
  });
});

describe("servedCalibration", () => {
  const level = (nominal: number) => ({
    nominal,
    half_width: nominal === 0.9 ? 4.76 : 3.45,
    coverage: nominal,
    coverage_low: 0.8,
    coverage_high: 0.95,
    coverage_coded_clients: 0.85,
    coverage_coded_clients_low: 0.74,
    coverage_coded_clients_high: 0.95,
    coverage_fold_min: 0.65,
    coverage_fold_max: 1,
    mean_width: 9.2,
  });

  it("finds the served level among the calibrated ones", () => {
    const meta = { intervals: { served_level: 0.9, levels: [level(0.8), level(0.9)] } };
    expect(servedCalibration(meta)?.served.half_width).toBe(4.76);
  });

  it("returns nothing for metadata from an API without intervals", () => {
    expect(servedCalibration({})).toBeNull();
    expect(servedCalibration({ intervals: null })).toBeNull();
    expect(servedCalibration({ intervals: { served_level: 0.95, levels: [level(0.9)] } })).toBeNull();
  });
});

describe("percent", () => {
  it("rounds a share to a whole percentage", () => {
    expect(percent(0.8987)).toBe(90);
    expect(percent(0.8509)).toBe(85);
  });
});
