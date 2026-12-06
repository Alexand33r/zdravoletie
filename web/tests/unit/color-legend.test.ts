import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ColorLegend } from "@/components/charts/color-legend";
import { colorScaleFor } from "@/lib/color-scale";
import { sentinelOf, sentinelText } from "@/lib/features";
import { formatValue } from "@/lib/format";

const labels = { missing: "not measured", atMost: (value: string) => value, atLeast: (value: string) => value };
const meanings = {
  notMeasured: (value: string) => `${value} (scanner: not measured)`,
  notComputed: (value: string) => `${value} (scanner: not computed)`,
};

function legend(name: string, values: number[], hasMissing: boolean): string {
  return renderToStaticMarkup(
    createElement(ColorLegend, {
      scale: colorScaleFor(values, 1)!,
      title: name,
      format: (value: number) => sentinelText(name, value, formatValue(value, "en", 1), meanings),
      hasMissing,
      labels,
    }),
  );
}

describe("the colour legend", () => {
  it("has a swatch for scans without a value only when there are some", () => {
    expect(legend("balance", [1, 2, 3], true)).toContain("data-missing");
    const without = legend("balance", [1, 2, 3], false);
    expect(without).not.toContain("data-missing");
  });

  it("names the values that stand for no measurement", () => {
    expect(legend("sportLevel", [-1, 2, 3], false)).toContain("−1 (scanner: not computed)");
    expect(legend("sportSafeRisk", [-1, 2], false)).toContain("−1 (scanner: not computed)");
    expect(legend("bloodOxygen", [0, 99], false)).toContain("0 (scanner: not measured)");
  });

  it("leaves the same number alone on another input, and other values on these", () => {
    expect(sentinelOf("postureRisk", -1)).toBeNull();
    expect(sentinelOf("sportLevel", 0)).toBeNull();
    expect(legend("postureRisk", [-1, 0], false)).not.toContain("not computed");
    expect(legend("bloodOxygen", [97, 99], false)).not.toContain("not measured");
  });
});
