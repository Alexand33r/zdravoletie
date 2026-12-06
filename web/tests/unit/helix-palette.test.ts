import { describe, expect, it } from "vitest";

import { HELIX_PALETTE } from "@/components/landing/helix-palette";

/** WCAG relative luminance of a #rrggbb colour. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light! + 0.05) / (dark! + 0.05);
}

/** Hue in degrees, 0 to 360. */
function hue(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const span = max - Math.min(r, g, b);
  if (span === 0) {
    return 0;
  }
  const raw = max === r ? ((g - b) / span) % 6 : max === g ? (b - r) / span + 2 : (r - g) / span + 4;
  return (raw * 60 + 360) % 360;
}

describe("HELIX_PALETTE", () => {
  it("is plain #rrggbb strings", () => {
    for (const value of Object.values(HELIX_PALETTE)) {
      expect(value).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("gives every rung tone that carries a number at least 3:1 against both background stops", () => {
    for (const tone of ["neutral", "lit", "raise", "lower"] as const) {
      for (const background of [HELIX_PALETTE.backgroundLight, HELIX_PALETTE.backgroundDark]) {
        expect(contrast(HELIX_PALETTE[tone], background), `${tone} on ${background}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("keeps the lit rungs brighter than the rest, and the strands quieter than any rung", () => {
    expect(luminance(HELIX_PALETTE.lit)).toBeGreaterThan(luminance(HELIX_PALETTE.neutral));
    for (const tone of ["neutral", "lit", "raise", "lower"] as const) {
      expect(luminance(HELIX_PALETTE.strand)).toBeLessThan(luminance(HELIX_PALETTE[tone]));
    }
  });

  it("makes raise warm and lower cool, so they stay apart without red against green", () => {
    const raise = hue(HELIX_PALETTE.raise);
    const lower = hue(HELIX_PALETTE.lower);
    expect(raise).toBeGreaterThanOrEqual(15);
    expect(raise).toBeLessThanOrEqual(50);
    expect(lower).toBeGreaterThanOrEqual(190);
    expect(lower).toBeLessThanOrEqual(230);
    // Close in lightness, so neither direction looks more important than the other.
    expect(contrast(HELIX_PALETTE.raise, HELIX_PALETTE.lower)).toBeLessThan(1.2);
  });
});
