import { describe, expect, it } from "vitest";

import type { RangeWarning } from "@/lib/api/types";
import { farOutside, STUDY_RANGE_PADDING } from "@/lib/study-range";

/** Study p01 to p99 is 150 to 190, so a quarter of that span on each side gives 140 to 200. */
const warning = (value: number, study_p01 = 150, study_p99 = 190): RangeWarning => ({ feature: "armSpan", value, study_p01, study_p99 });

describe("farOutside", () => {
  it("pads the study's range by a quarter of its span", () => {
    expect(STUDY_RANGE_PADDING).toBe(0.25);
  });

  it.each([
    ["between the study's p99 and the padded end", 195],
    ["exactly at the upper padded end", 200],
    ["between the lower padded end and the study's p01", 145],
    ["exactly at the lower padded end", 140],
  ])("keeps nothing for a value %s", (_, value) => {
    expect(farOutside([warning(value)])).toEqual([]);
  });

  it.each([
    ["just beyond the upper padded end", 200.001],
    ["just beyond the lower padded end", 139.999],
  ])("keeps a warning for a value %s", (_, value) => {
    expect(farOutside([warning(value)])).toEqual([warning(value)]);
  });

  it("counts any other value as far when the study saw a single one", () => {
    expect(farOutside([warning(5, 5, 5)])).toEqual([]);
    expect(farOutside([warning(5.001, 5, 5), warning(4.999, 5, 5)])).toHaveLength(2);
  });

  it("returns only the far warnings, in the order given", () => {
    expect(farOutside([warning(260), warning(195), warning(100)]).map((item) => item.value)).toEqual([260, 100]);
  });
});
