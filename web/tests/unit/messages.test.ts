import { describe, expect, it } from "vitest";

import bg from "@/messages/bg.json";
import en from "@/messages/en.json";

type Tree = { [key: string]: string | Tree };

function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const entries = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") {
      entries.set(path, value);
    } else {
      for (const [childPath, text] of flatten(value, path)) {
        entries.set(childPath, text);
      }
    }
  }
  return entries;
}

/** Names of the ICU arguments in a message, e.g. {count} and {count, plural, ...}. */
function argumentsOf(message: string): string[] {
  const names = new Set<string>();
  let depth = 0;
  let current = "";
  for (const character of message) {
    if (character === "{") {
      depth += 1;
      if (depth === 1) {
        current = "";
      }
    } else if (character === "}") {
      if (depth === 1) {
        names.add(current.split(",")[0]!.trim());
      }
      depth -= 1;
    } else if (depth === 1) {
      current += character;
    }
  }
  return [...names].filter((name) => /^[A-Za-z][A-Za-z0-9]*$/.test(name)).sort();
}

const english = flatten(en as Tree);
const bulgarian = flatten(bg as Tree);

describe("translations", () => {
  it("has the same keys in both languages", () => {
    expect([...bulgarian.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it("uses the same arguments in both languages", () => {
    for (const [key, message] of english) {
      expect(argumentsOf(bulgarian.get(key) ?? ""), key).toEqual(argumentsOf(message));
    }
  });

  it("leaves no English text in the Bulgarian file", () => {
    // Names, units and metric abbreviations are the same in both languages.
    const shared = new Set(["method.metric.MAE", "method.metric.RMSE", "method.metric.R2"]);
    const untranslated = [...english].filter(([key, message]) => !shared.has(key) && bulgarian.get(key) === message).map(([key]) => key);
    expect(untranslated).toEqual([]);
  });

  it("contains Cyrillic in every Bulgarian string", () => {
    const shared = new Set(["method.metric.MAE", "method.metric.RMSE", "method.metric.R2"]);
    const latinOnly = [...bulgarian].filter(([key, message]) => !shared.has(key) && !/[А-Яа-я]/.test(message)).map(([key]) => key);
    expect(latinOnly).toEqual([]);
  });

  it("has no em or en dashes and no emoji", () => {
    for (const [key, message] of [...english, ...bulgarian]) {
      expect(message, key).not.toMatch(/[–—]/);
      expect(message, key).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });
});
