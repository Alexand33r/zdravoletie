import { describe, expect, it } from "vitest";

import { buildHelixModel } from "@/components/landing/helix-data";
import {
  alongRung,
  BAR_FLOOR,
  buildHelix,
  CLIENT_BAR_FLOOR,
  isNoticeable,
  NOTICEABLE_YEARS,
  buildModelHelix,
  easeMorph,
  HELIX,
  MORPH_SECONDS,
  project,
  rungBar,
  stepMorph,
} from "@/components/landing/helix-geometry";

const ranking = Array.from({ length: 88 }, (_, index) => ({ feature: `f${index}`, mean_abs_shap: 1 / (index + 1) }));

describe("buildHelix", () => {
  it("places every feature on exactly one rung", () => {
    const rungs = buildHelix(ranking);
    expect(rungs).toHaveLength(88);
    expect(new Set(rungs.map((rung) => rung.feature)).size).toBe(88);
    expect(rungs.map((rung) => rung.rank).sort((a, b) => a - b)).toEqual(ranking.map((_, index) => index));
  });

  it("puts the two strands opposite each other at a constant radius", () => {
    for (const rung of buildHelix(ranking)) {
      expect(rung.b[0]).toBeCloseTo(-rung.a[0], 12);
      expect(rung.b[2]).toBeCloseTo(-rung.a[2], 12);
      expect(Math.hypot(rung.a[0], rung.a[2])).toBeCloseTo(HELIX.radius, 12);
    }
  });

  it("spreads the featured rungs apart", () => {
    const featured = buildHelix(ranking)
      .map((rung, index) => ({ rank: rung.rank, index }))
      .filter((entry) => entry.rank < HELIX.featured)
      .map((entry) => entry.index)
      .sort((a, b) => a - b);
    for (let index = 1; index < featured.length; index += 1) {
      expect(featured[index]! - featured[index - 1]!).toBeGreaterThanOrEqual(8);
    }
  });

  it("handles short and empty rankings", () => {
    expect(buildHelix([])).toEqual([]);
    expect(buildHelix(ranking.slice(0, 3))).toHaveLength(3);
  });
});

describe("project", () => {
  it("leaves the vertical axis alone", () => {
    expect(project([1, 2, 3], 0.7).y).toBe(-2);
  });
});

describe("rungBar", () => {
  it("draws the global state as symmetric half-rungs as long as the importance", () => {
    expect(rungBar({ globalLength: 0.6, clientLength: -0.3 }, 0)).toEqual({ from: -0.6, to: 0.6, tip: 0.6 });
  });

  it("draws the client state as one half-rung, towards strand A when it raises and B when it lowers", () => {
    expect(rungBar({ globalLength: 0.6, clientLength: 0.4 }, 1)).toEqual({ from: 0, to: 0.4, tip: 0.4 });
    const lowers = rungBar({ globalLength: 0.6, clientLength: -0.3 }, 1);
    expect(lowers.from).toBeCloseTo(-0.3, 12);
    expect(lowers.to).toBeCloseTo(0, 12);
    expect(lowers.tip).toBeCloseTo(-0.3, 12);
  });

  it("keeps a visible floor for an input that contributes nothing", () => {
    const zero = rungBar({ globalLength: 0, clientLength: 0 }, 1);
    expect(zero.to - zero.from).toBeCloseTo(BAR_FLOOR, 12);
    const global = rungBar({ globalLength: 0, clientLength: null }, 0);
    expect(global.to - global.from).toBeCloseTo(BAR_FLOOR, 12);
  });

  it("stays on global importance without a demo client, whatever the morph", () => {
    expect(rungBar({ globalLength: 0.5, clientLength: null }, 1)).toEqual({ from: -0.5, to: 0.5, tip: 0.5 });
  });

  it("uses the model's shared scale, so lengths compare across the morph", () => {
    const model = buildHelixModel(
      [
        { feature: "wc", mean_abs_shap: 0.5 },
        { feature: "agility", mean_abs_shap: 0.2 },
      ],
      {
        clientId: "c",
        number: 1,
        inputs: [{ feature: "agility", value: 1, shap: -1 }],
      },
    );
    const rungs = buildModelHelix(model);
    const wc = rungs.find((rung) => rung.feature === "wc")!;
    const agility = rungs.find((rung) => rung.feature === "agility")!;
    expect(rungBar(wc, 0).to).toBeCloseTo(0.5, 12);
    expect(rungBar(agility, 1).tip).toBeCloseTo(-1, 12);
  });
});

describe("isNoticeable", () => {
  it("draws the line at 0.01 years, either sign", () => {
    expect(isNoticeable({ contribution: 0.0099 })).toBe(false);
    expect(isNoticeable({ contribution: -0.0099 })).toBe(false);
    expect(isNoticeable({ contribution: NOTICEABLE_YEARS })).toBe(true);
    expect(isNoticeable({ contribution: -NOTICEABLE_YEARS })).toBe(true);
    expect(isNoticeable({ contribution: null })).toBe(false);
  });

  it("follows the contribution in years whatever the shared scale", () => {
    const model = buildHelixModel([{ feature: "wc", mean_abs_shap: 2 }], {
      clientId: "c",
      number: 1,
      inputs: [{ feature: "wc", value: 1, shap: 0.01 }],
    });
    const [rung] = buildModelHelix(model);
    expect(rung!.clientLength).toBeCloseTo(0.005, 12);
    expect(isNoticeable(rung!)).toBe(true);
  });
});

describe("rungBar floor in the client state", () => {
  const small = (contribution: number) => ({ globalLength: 0.3, clientLength: contribution / 0.69, contribution });

  it("anchors a short bar at the axis on the side of its sign", () => {
    const raises = rungBar(small(0.02), 1);
    expect(raises.from).toBeCloseTo(0, 12);
    expect(raises.to).toBeCloseTo(CLIENT_BAR_FLOOR, 12);
    expect(raises.tip).toBeCloseTo(CLIENT_BAR_FLOOR, 12);
    const lowers = rungBar(small(-0.02), 1);
    expect(lowers.from).toBeCloseTo(-CLIENT_BAR_FLOOR, 12);
    expect(lowers.to).toBeCloseTo(0, 12);
    expect(lowers.tip).toBeCloseTo(-CLIENT_BAR_FLOOR, 12);
  });

  it("keeps the symmetric floor in the global state, and below the threshold", () => {
    const global = rungBar(small(0.02), 0);
    expect(global.from).toBeCloseTo(-0.3, 12);
    const zero = rungBar({ globalLength: 0, clientLength: 0.005 / 0.69, contribution: 0.005 }, 1);
    expect(zero.to - zero.from).toBeCloseTo(BAR_FLOOR, 12);
  });

  it("keeps the true length above the floor", () => {
    const bar = rungBar({ globalLength: 0.3, clientLength: 0.5, contribution: 0.345 }, 1);
    expect(bar.from).toBeCloseTo(0, 12);
    expect(bar.to).toBeCloseTo(0.5, 12);
    const lower = rungBar({ globalLength: 0.3, clientLength: -0.5, contribution: -0.345 }, 1);
    expect(lower.from).toBeCloseTo(-0.5, 12);
    expect(lower.to).toBeCloseTo(0, 12);
  });

  it("changes continuously over the morph", () => {
    const cases = [
      small(0.02),
      small(-0.02),
      small(0.0),
      { globalLength: 0.05, clientLength: 0.9, contribution: 0.6 },
      { globalLength: 0.9, clientLength: -0.1, contribution: -0.07 },
    ];
    for (const rung of cases) {
      let previous = rungBar(rung, 0);
      for (let step = 1; step <= 1000; step += 1) {
        const bar = rungBar(rung, step / 1000);
        expect(Math.abs(bar.from - previous.from)).toBeLessThan(0.005);
        expect(Math.abs(bar.to - previous.to)).toBeLessThan(0.005);
        previous = bar;
      }
    }
  });
});

describe("stepMorph and easeMorph", () => {
  it("runs the morph to the view on show over MORPH_SECONDS, by the time passed, and stops there", () => {
    let clock = 0;
    for (let frame = 0; frame < 24; frame += 1) {
      clock = stepMorph(clock, 1, 1 / 30);
    }
    expect(MORPH_SECONDS).toBeCloseTo(0.8, 12);
    expect(clock).toBeCloseTo(1, 12);
    expect(stepMorph(clock, 1, 1 / 30)).toBe(1);
    expect(stepMorph(0.5, 0, 0.2)).toBeCloseTo(0.25, 12);
    expect(stepMorph(0.1, 0, 1)).toBe(0);
    expect(stepMorph(0.4, 1, -1)).toBe(0.4);
  });

  it("turns back from where it is when the view changes mid-way", () => {
    const halfway = stepMorph(0, 1, MORPH_SECONDS / 2);
    expect(halfway).toBeCloseTo(0.5, 12);
    expect(stepMorph(halfway, 0, MORPH_SECONDS / 4)).toBeCloseTo(0.25, 12);
  });

  it("eases in and out, from 0 to 1, and holds outside that range", () => {
    expect(easeMorph(0)).toBe(0);
    expect(easeMorph(0.5)).toBeCloseTo(0.5, 12);
    expect(easeMorph(1)).toBe(1);
    expect(easeMorph(-1)).toBe(0);
    expect(easeMorph(2)).toBe(1);
    expect(easeMorph(0.1)).toBeLessThan(0.1);
    expect(easeMorph(0.9)).toBeGreaterThan(0.9);
  });
});

describe("alongRung", () => {
  it("runs from strand B through the axis to strand A", () => {
    const [rung] = buildHelix(ranking);
    expect(alongRung(rung!, 1)).toEqual(rung!.a);
    expect(alongRung(rung!, -1)[0]).toBeCloseTo(rung!.b[0], 12);
    expect(alongRung(rung!, 0)).toEqual([0, rung!.a[1], 0]);
  });
});
