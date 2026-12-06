import { describe, expect, it } from "vitest";

import { cardLines, type CardText } from "@/components/landing/helix-card";
import { HEADER_CLEARANCE, panelPlacement } from "@/components/landing/helix-geometry";
import {
  boundsOf,
  grow,
  intersects,
  placeCard,
  placeTags,
  segmentsCross,
  union,
  type Point,
  type Rect,
} from "@/components/landing/helix-layout";

const helix: Rect = { left: 300, top: 60, right: 520, bottom: 640 };
const bounds: Rect = { left: -400, top: 30, right: 760, bottom: 660 };
const text: Rect = { left: -380, top: 200, right: 120, bottom: 620 };
const size = { width: 200, height: 90 };

function cardRect(place: { x: number; y: number }): Rect {
  return { left: place.x, top: place.y, right: place.x + size.width, bottom: place.y + size.height };
}

describe("placeCard", () => {
  it("puts the card beside the helix, clear of it and of the text, level with the rung and inside the hero", () => {
    for (const anchorY of [70, 300, 630]) {
      const place = placeCard({ anchor: { x: 420, y: anchorY }, silhouette: helix, text, bounds, size });
      const rect = cardRect(place);
      expect(place.clear).toBe(true);
      expect(intersects(rect, helix)).toBe(false);
      expect(intersects(rect, text)).toBe(false);
      expect(rect.left).toBeGreaterThanOrEqual(bounds.left);
      expect(rect.right).toBeLessThanOrEqual(bounds.right);
      expect(rect.top).toBeGreaterThanOrEqual(bounds.top);
      expect(rect.bottom).toBeLessThanOrEqual(bounds.bottom);
    }
  });

  it("centres the card on the rung when there is room, and clamps it at the edges of the hero", () => {
    const middle = placeCard({ anchor: { x: 420, y: 300 }, silhouette: helix, text, bounds, size });
    expect(middle.y + size.height / 2).toBe(300);
    expect(placeCard({ anchor: { x: 420, y: 35 }, silhouette: helix, text, bounds, size }).y).toBe(bounds.top);
    expect(placeCard({ anchor: { x: 420, y: 659 }, silhouette: helix, text, bounds, size }).y).toBe(bounds.bottom - size.height);
  });

  it("takes the other side when one has no room, and the leader meets the card on the side facing the helix", () => {
    const right = placeCard({ anchor: { x: 420, y: 300 }, silhouette: helix, text, bounds, size });
    expect(right.side).toBe("right");
    expect(right.joint.x).toBe(right.x);
    const cramped = { ...bounds, right: 600 };
    const left = placeCard({ anchor: { x: 420, y: 300 }, silhouette: helix, text: null, bounds: cramped, size });
    expect(left.side).toBe("left");
    expect(left.joint.x).toBe(left.x + size.width);
    expect(intersects(cardRect(left), helix)).toBe(false);
  });

  it("will not take a side the text fills, and keeps the side it had while that still has room", () => {
    const cramped = { ...bounds, right: 600 };
    const blocked = placeCard({ anchor: { x: 420, y: 300 }, silhouette: helix, text: { ...text, right: 290 }, bounds: cramped, size });
    expect(blocked.side).toBe("right");
    expect(blocked.width).toBe(140);
    expect(blocked.x + blocked.width).toBeLessThanOrEqual(cramped.right);
    expect(blocked.clear).toBe(false);
    expect(placeCard({ anchor: { x: 420, y: 300 }, silhouette: helix, text: null, bounds, size, previous: "left" }).side).toBe("left");
  });
});

describe("placeCard when room is short", () => {
  it("narrows the card to the room on a side rather than cover the helix or the text", () => {
    const tight = { ...bounds, right: helix.right + 20 + 160 };
    const place = placeCard({ anchor: { x: 420, y: 300 }, silhouette: helix, text, bounds: tight, size });
    expect(place.clear).toBe(true);
    expect(place.side).toBe("right");
    expect(place.width).toBe(160);
    const rect = { left: place.x, top: place.y, right: place.x + place.width, bottom: place.y + size.height };
    expect(intersects(rect, helix)).toBe(false);
    expect(intersects(rect, text)).toBe(false);
    expect(rect.right).toBeLessThanOrEqual(tight.right);
  });

  it("never goes over the text when neither side has room, even narrowed", () => {
    const cramped = { ...bounds, right: helix.right + 60 };
    const place = placeCard({ anchor: { x: 420, y: 300 }, silhouette: helix, text: { ...text, right: 290 }, bounds: cramped, size });
    expect(place.clear).toBe(false);
    expect(place.side).toBe("right");
    expect(place.x + place.width).toBeLessThanOrEqual(cramped.right);
    expect(place.x).toBeGreaterThan(290);
  });
});

describe("placeTags", () => {
  const inner: Rect = { left: 300, top: 60, right: 500, bottom: 640 };
  const gap = 6;
  /** Labels of one and two lines at the widest width, and small ones for the card test. */
  const named = [
    { width: 150, height: 15 },
    { width: 176, height: 30 },
    { width: 120, height: 15 },
    { width: 176, height: 30 },
    { width: 90, height: 15 },
  ];
  const small = named.map(() => ({ width: 18, height: 15 }));

  /** Checks every rule the column keeps, and returns the placement. */
  function check(
    nodes: Point[],
    side: "left" | "right",
    options: { area?: Rect; sizes?: { width: number; height: number }[]; text?: Rect } = {},
  ) {
    const area = options.area ?? bounds;
    const sizes = options.sizes ?? named;
    const placed = placeTags({ nodes, helix: inner, bounds: area, side, layouts: [sizes], text: options.text, gap });
    const { tags, column } = placed;
    expect(tags).toHaveLength(nodes.length);
    for (const [index, { rect }] of tags.entries()) {
      // Its own measured size, ending at one edge facing the helix, clear of it, inside the bounds and the column.
      expect(rect.right - rect.left).toBeCloseTo(sizes[index]!.width);
      expect(rect.bottom - rect.top).toBeCloseTo(sizes[index]!.height);
      expect(side === "left" ? rect.right : rect.left).toBeCloseTo(side === "left" ? tags[0]!.rect.right : tags[0]!.rect.left);
      expect(side === "left" ? rect.right <= inner.left : rect.left >= inner.right).toBe(true);
      expect(rect.left).toBeGreaterThanOrEqual(area.left);
      expect(rect.right).toBeLessThanOrEqual(area.right);
      expect(rect.top).toBeGreaterThanOrEqual(area.top - 1e-9);
      expect(rect.bottom).toBeLessThanOrEqual(area.bottom + 1e-9);
      expect(rect.top).toBeGreaterThanOrEqual(column.top);
      expect(rect.bottom).toBeLessThanOrEqual(column.bottom);
      if (options.text) {
        expect(intersects(rect, options.text)).toBe(false);
      }
    }
    // No two overlap: at least the gap clear of each other, whatever their heights.
    for (let a = 0; a < tags.length; a += 1) {
      for (let b = a + 1; b < tags.length; b += 1) {
        expect(intersects(grow(tags[a]!.rect, 0, gap / 2 - 1e-6), grow(tags[b]!.rect, 0, gap / 2 - 1e-6))).toBe(false);
      }
    }
    // No two leaders cross.
    for (let a = 0; a < nodes.length; a += 1) {
      for (let b = a + 1; b < nodes.length; b += 1) {
        expect(segmentsCross(tags[a]!.joint, nodes[a]!, tags[b]!.joint, nodes[b]!)).toBe(false);
      }
    }
    return placed;
  }

  it("puts each tag level with its node when they are far enough apart, ending where its leader starts", () => {
    const nodes = [100, 220, 340, 460, 580].map((y, index) => ({ x: 320 + index * 30, y }));
    const { tags } = check(nodes, "left");
    expect(tags.map((tag) => tag.y)).toEqual([100, 220, 340, 460, 580]);
    expect(tags[0]!.rect.right).toBe(inner.left - 14);
    expect(tags[0]!.joint).toEqual({ x: inner.left - 10, y: 100 });
  });

  it("spaces close tags apart by their own heights, keeps all five and keeps their order", () => {
    const nodes = [300, 302, 305, 299, 310].map((y) => ({ x: 400, y }));
    const { tags } = check(nodes, "left");
    expect(new Set(tags.map((tag) => tag.y)).size).toBe(5);
    // Nodes level with each other keep their top-to-bottom order in the column.
    const byNode = [3, 0, 1, 2, 4].map((index) => tags[index]!.y);
    expect([...byNode].sort((a, b) => a - b)).toEqual(byNode);
    // Two-line labels take more room than one-line ones.
    const singles = check(nodes, "left", { sizes: small }).column;
    expect(tags.map((tag) => tag.rect).reduce(union).bottom - tags.map((tag) => tag.rect).reduce(union).top).toBeGreaterThan(
      singles.bottom - singles.top,
    );
  });

  it("keeps the column inside the bounds when the nodes crowd an edge", () => {
    check(
      [31, 33, 35, 36, 40].map((y) => ({ x: 400, y })),
      "left",
    );
    check(
      [655, 650, 659, 640, 645].map((y) => ({ x: 400, y })),
      "right",
    );
  });

  it("uncrosses leaders that a plain height order would cross", () => {
    // Two nodes close in height, the higher one far from the column: in height order their leaders cross.
    check(
      [
        { x: 480, y: 300 },
        { x: 310, y: 304 },
        { x: 470, y: 296 },
        { x: 320, y: 301 },
        { x: 450, y: 310 },
      ],
      "left",
    );
  });

  it("holds its rules for many random sets of five with labels of mixed heights, on either side", () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let round = 0; round < 300; round += 1) {
      const nodes = Array.from({ length: 5 }, () => ({ x: inner.left + random() * 200, y: inner.top + random() * 580 }));
      const sizes = nodes.map(() => ({ width: 40 + random() * 136, height: random() < 0.5 ? 15 : 30 }));
      check(nodes, round % 2 === 0 ? "left" : "right", { sizes });
    }
  });

  // The same labels as the widths narrow: two lines, then three at 7rem.
  const narrower = named.map((size) => ({ width: Math.min(size.width, 140), height: 30 }));
  const narrowest = named.map((size) => ({ width: Math.min(size.width, 112), height: 45 }));
  const widths = [named, narrower, narrowest];
  /** Text ending where it leaves exactly `room` pixels for the column: 14 off the helix and 16 off the text. */
  const textLeaving = (room: number): Rect => ({ left: -380, top: 200, right: inner.left - 14 - 16 - room, bottom: 620 });
  const spread = [100, 220, 340, 460, 580].map((y) => ({ x: 400, y }));
  const placeIn = (text: Rect, area: Rect = bounds) =>
    placeTags({ nodes: spread, helix: inner, bounds: area, side: "left", layouts: widths, text });

  it("keeps the column clear of the text", () => {
    const text = textLeaving(200);
    const { tags, layout } = placeIn(text);
    expect(layout).toBe(0);
    for (const tag of tags) {
      expect(intersects(tag.rect, grow(text, 16))).toBe(false);
    }
  });

  it("narrows the names, down to three lines at the narrowest width, before it gives up on them", () => {
    expect(placeIn(textLeaving(156)).layout).toBe(1);
    const { tags, layout } = placeIn(textLeaving(112));
    expect(layout).toBe(2);
    expect(tags).toHaveLength(5);
    for (const tag of tags) {
      expect(tag.rect.bottom - tag.rect.top).toBe(45);
    }
    check(spread, "left", { sizes: narrowest, text: textLeaving(112) });
  });

  it("places no tags at all when there is less room than the narrowest width needs", () => {
    const { tags, layout, column } = placeIn(textLeaving(111));
    expect(layout).toBeNull();
    expect(tags).toEqual([]);
    expect(column.right - column.left).toBe(0);
    expect(column.bottom - column.top).toBe(0);
  });

  it("does not let text that is not level with the column narrow it", () => {
    const below = { ...textLeaving(50), top: 700, bottom: 900 };
    expect(placeIn(below, { ...bounds, bottom: 900 }).layout).toBe(0);
  });

  it("lets the card treat the column as part of the helix", () => {
    const nodes = [200, 260, 320, 380, 440].map((y) => ({ x: 400, y }));
    const { column } = placeTags({ nodes, helix: inner, bounds, side: "right", layouts: [small] });
    const silhouette = union(inner, column);
    for (const anchorY of [200, 320, 440]) {
      const place = placeCard({ anchor: { x: 400, y: anchorY }, silhouette, text, bounds, size });
      expect(intersects(cardRect(place), column)).toBe(false);
      expect(intersects(cardRect(place), inner)).toBe(false);
    }
  });
});

describe("segmentsCross", () => {
  it("finds a crossing inside both segments, and not touching ends or parallels", () => {
    expect(segmentsCross({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 10, y: 0 })).toBe(true);
    expect(segmentsCross({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 0, y: 5 }, { x: 10, y: 5 })).toBe(false);
    expect(segmentsCross({ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 10 }, { x: 20, y: 0 })).toBe(false);
  });
});

describe("rect helpers", () => {
  it("bound points and grow rectangles", () => {
    expect(
      boundsOf([
        { x: 1, y: 5 },
        { x: -2, y: 3 },
      ]),
    ).toEqual({ left: -2, top: 3, right: 1, bottom: 5 });
    expect(grow({ left: 0, top: 0, right: 10, bottom: 10 }, 2, 1)).toEqual({ left: -2, top: -1, right: 12, bottom: 11 });
    expect(union({ left: 0, top: 5, right: 10, bottom: 10 }, { left: -3, top: 6, right: 4, bottom: 12 })).toEqual({
      left: -3,
      top: 5,
      right: 10,
      bottom: 12,
    });
  });
});

describe("panelPlacement", () => {
  const base = { visibleTop: 0, heroHeight: 900, panelHeight: 280, bottomMargin: 160 };

  it("stays lower right when the rung is clear of it", () => {
    expect(panelPlacement({ ...base, tipY: 200 })).toEqual({ top: 460, slot: "lower" });
    expect(panelPlacement({ ...base, tipY: null }).slot).toBe("lower");
  });

  it("moves to the upper right, below the fixed header, when the rung is behind it", () => {
    expect(panelPlacement({ ...base, tipY: 600 })).toEqual({ top: HEADER_CLEARANCE, slot: "upper" });
    // Scrolled into the client state, the upper slot follows what is visible.
    expect(panelPlacement({ ...base, visibleTop: 198, tipY: 600 })).toEqual({ top: 198 + HEADER_CLEARANCE, slot: "upper" });
  });
});

describe("cardLines", () => {
  const text: CardText = {
    importance: (value) => `${value} years on average`,
    value: (value) => `Value: ${value}`,
    raises: (value) => `Raises the estimate by ${value.toFixed(1)} years`,
    lowers: (value) => `Lowers the estimate by ${value.toFixed(1)} years`,
    none: (signed) => `Contribution: ${signed.toFixed(1)} years`,
  };

  it("shows only the mean contribution in the global state, never the client's figures", () => {
    expect(cardLines({ importance: 0.69, contribution: -0.3, value: 0.92 }, "global", text)).toEqual(["0.69 years on average"]);
  });

  it("shows the client's value and their contribution by its direction in the client state", () => {
    expect(cardLines({ importance: 0.69, contribution: 0.34, value: 0.92 }, "client", text)).toEqual([
      "Value: 0.92",
      "Raises the estimate by 0.3 years",
    ]);
    expect(cardLines({ importance: 0.69, contribution: -0.26, value: 3 }, "client", text)).toEqual([
      "Value: 3",
      "Lowers the estimate by 0.3 years",
    ]);
    expect(cardLines({ importance: 0.1, contribution: 0.04, value: null }, "client", text)).toEqual(["Contribution: 0.0 years"]);
  });

  it("falls back to the mean contribution when there is no demo client", () => {
    expect(cardLines({ importance: 0.2, contribution: null, value: null }, "client", text)).toEqual(["0.2 years on average"]);
  });
});
