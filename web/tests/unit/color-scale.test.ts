import { describe, expect, it } from "vitest";

import { colorScaleFor, DISCRETE_LIMIT, RAMP, rampColor } from "@/lib/color-scale";

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high! + 0.05) / (low! + 0.05);
}

/** The page paper colour, --color-paper in globals.css. */
const PAPER = "#fffefc";
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

describe("the ramp", () => {
  it("only gets darker from low to high, between the stops too", () => {
    const stops = RAMP.map(luminance);
    for (let i = 1; i < stops.length; i++) {
      expect(stops[i]).toBeLessThan(stops[i - 1]!);
    }
    // Fifty steps: finer than that and rounding to 8-bit channels is larger than the step itself.
    const along = range(51).map((i) => luminance(rampColor(i / 50)));
    for (let i = 1; i < along.length; i++) {
      expect(along[i], `at ${i / 50}`).toBeLessThan(along[i - 1]!);
    }
  });

  it("keeps even its lightest stop visible on the page: 3:1 against paper", () => {
    expect(contrast(RAMP[0], PAPER)).toBeGreaterThanOrEqual(3);
    for (const color of RAMP) {
      expect(contrast(color, PAPER)).toBeGreaterThanOrEqual(3);
    }
  });

  it("runs from the first stop to the last and holds them beyond", () => {
    expect(rampColor(0)).toBe(RAMP[0]);
    expect(rampColor(1)).toBe(RAMP[RAMP.length - 1]);
    expect(rampColor(-3)).toBe(RAMP[0]);
    expect(rampColor(7)).toBe(RAMP[RAMP.length - 1]);
    expect(rampColor(1 / (RAMP.length - 1))).toBe(RAMP[1]);
  });
});

describe("colorScaleFor", () => {
  it("clamps a measure to its 2nd and 98th percentiles, so an outlier does not flatten the rest", () => {
    const scale = colorScaleFor([...range(101), 10_000]);
    if (scale?.kind !== "continuous") {
      throw new Error("expected a continuous scale");
    }
    expect(scale.low).toBeCloseTo(2.02, 6);
    expect(scale.high).toBeCloseTo(98.98, 6);
    expect(scale.clampedLow).toBe(true);
    expect(scale.clampedHigh).toBe(true);
    expect(scale.colorOf(0)).toBe(RAMP[0]);
    expect(scale.colorOf(scale.low)).toBe(RAMP[0]);
    expect(scale.colorOf(10_000)).toBe(RAMP[RAMP.length - 1]);
    expect(scale.colorOf((scale.low + scale.high) / 2)).toBe(rampColor(0.5));
    // The middle of the data is spread over the ramp, not squeezed under the outlier.
    expect(scale.colorOf(25)).not.toBe(scale.colorOf(75));
  });

  it("spans everything when the percentiles meet", () => {
    const scale = colorScaleFor([...Array<number>(500).fill(5), ...range(10).map((i) => 6 + i)]);
    if (scale?.kind !== "continuous") {
      throw new Error("expected a continuous scale");
    }
    expect([scale.low, scale.high]).toEqual([5, 15]);
    expect([scale.clampedLow, scale.clampedHigh]).toEqual([false, false]);
  });

  it(`treats up to ${DISCRETE_LIMIT} distinct values as classes, one colour each, in order`, () => {
    const scale = colorScaleFor([3, 1, 2, 1, 5, 3, 4]);
    if (scale?.kind !== "discrete") {
      throw new Error("expected classes");
    }
    expect(scale.classes.map((entry) => entry.value)).toEqual([1, 2, 3, 4, 5]);
    expect(new Set(scale.classes.map((entry) => entry.color)).size).toBe(5);
    expect(scale.classes[0]!.color).toBe(RAMP[0]);
    expect(scale.classes[4]!.color).toBe(RAMP[RAMP.length - 1]);
    expect(scale.colorOf(3)).toBe(scale.classes[2]!.color);
    const luminances = scale.classes.map((entry) => luminance(entry.color));
    expect(luminances).toEqual([...luminances].sort((a, b) => b - a));
  });

  it("switches to a measure above the limit", () => {
    expect(colorScaleFor(range(DISCRETE_LIMIT))?.kind).toBe("discrete");
    expect(colorScaleFor(range(DISCRETE_LIMIT + 1))?.kind).toBe("continuous");
  });

  it("counts values that read the same at the input's precision as one", () => {
    const values = [5.156, 5.19, 5.19466, 5.195, 5.199365, 5.199955, 5.2, 5.2, 5.18, 5.185, 5.2000001];
    expect(colorScaleFor(values)?.kind).toBe("continuous");
    const scale = colorScaleFor(values, 0.01);
    if (scale?.kind !== "discrete") {
      throw new Error("expected classes");
    }
    expect(scale.classes.map((entry) => entry.value)).toEqual([5.16, 5.18, 5.19, 5.2]);
    expect(scale.colorOf(5.199955)).toBe(scale.colorOf(5.2));
  });

  it("copes with a single value and with none", () => {
    const one = colorScaleFor([1, 1, 1]);
    expect(one?.kind === "discrete" && one.classes).toHaveLength(1);
    expect(colorScaleFor([])).toBeNull();
  });
});
