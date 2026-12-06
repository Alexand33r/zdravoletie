import { describe, expect, it } from "vitest";

import { parseSex, rowToScanInput, templateCsv } from "@/lib/csv";

const INPUTS = ["fat", "muscle", "waist"];

describe("parseSex", () => {
  it("accepts the spellings found in exports", () => {
    expect(["F", "f", "female", "Ж", "0"].map(parseSex)).toEqual(["F", "F", "F", "F", "F"]);
    expect(["M", "male", "м", 1].map(parseSex)).toEqual(["M", "M", "M", "M"]);
    expect([undefined, "", "x"].map(parseSex)).toEqual([null, null, null]);
  });
});

describe("rowToScanInput", () => {
  it("reads only model inputs and never the identifying columns", () => {
    const { input, problem } = rowToScanInput(
      { sex: "F", age: 31, fat: 14.5, muscle: "47,9", waist: "", name: "Someone", email: "a@b.example", phone: "123" },
      INPUTS,
    );
    expect(problem).toBeNull();
    expect(input).toEqual({ sex: "F", age: 31, features: { fat: 14.5, muscle: 47.9, waist: null } });
    expect(JSON.stringify(input)).not.toContain("Someone");
  });

  it("reports a row without a usable sex", () => {
    expect(rowToScanInput({ fat: 14.5 }, INPUTS)).toEqual({ input: null, problem: "sex" });
  });

  it("drops an implausible age instead of failing", () => {
    expect(rowToScanInput({ sex: "M", age: 400, fat: 10 }, INPUTS).input?.age).toBeUndefined();
  });
});

describe("templateCsv", () => {
  it("lists sex, age and every model input", () => {
    expect(templateCsv(INPUTS)).toBe("sex,age,fat,muscle,waist\n");
  });
});
