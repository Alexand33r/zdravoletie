import { describe, expect, it } from "vitest";

import { clientLabel, formatDate, formatNumber, formatOrdinal, formatSigned, formatValue } from "@/lib/format";

describe("formatSigned", () => {
  it("always shows a sign except at zero", () => {
    expect(formatSigned(2.34, "en")).toBe("+2.3");
    expect(formatSigned(-0.44, "en")).toBe("−0.4");
    expect(formatSigned(0.04, "en")).toBe("0.0");
    expect(formatSigned(-0.04, "en")).toBe("0.0");
  });

  it("uses a decimal comma in Bulgarian", () => {
    expect(formatSigned(2.34, "bg", 2)).toBe("+2,34");
  });
});

describe("formatNumber", () => {
  it("uses a typographic minus and never prints negative zero", () => {
    expect(formatNumber(-0.47, "en", 2)).toBe("−0.47");
    expect(formatNumber(-0.001, "en", 2)).toBe("0.00");
  });
});

describe("formatValue", () => {
  it("derives decimals from the input step", () => {
    expect(formatValue(84, "en", 0.5)).toBe("84.0");
    expect(formatValue(0.8372, "en", 0.01)).toBe("0.84");
    expect(formatValue(3, "en", 1)).toBe("3");
  });

  it("falls back to sensible decimals without a step", () => {
    expect(formatValue(120, "en")).toBe("120");
    expect(formatValue(120.26, "en")).toBe("120.3");
    expect(formatValue(1.234, "en")).toBe("1.23");
  });
});

describe("dates, ordinals and labels", () => {
  it("formats ISO dates without shifting the day across time zones", () => {
    expect(formatDate("2025-09-18", "en")).toBe("18 September 2025");
    expect(formatDate("2025-09-18", "en", "short")).toContain("2025");
  });

  it("formats ordinals", () => {
    expect([1, 2, 3, 4, 11, 22, 53].map((value) => formatOrdinal(value, "en"))).toEqual([
      "1st",
      "2nd",
      "3rd",
      "4th",
      "11th",
      "22nd",
      "53rd",
    ]);
    expect(formatOrdinal(53, "bg")).toBe("53.");
  });

  it("pads client numbers", () => {
    expect(clientLabel(7)).toBe("007");
    expect(clientLabel(53)).toBe("053");
  });
});
