import { describe, expect, it } from "vitest";

import bg from "@/messages/bg.json";
import en from "@/messages/en.json";

describe("study counts in the messages", () => {
  it.each([
    ["en", en],
    ["bg", bg],
  ])("%s takes the scan and client counts from the API, never as typed figures", (_, messages) => {
    expect(JSON.stringify(messages)).not.toMatch(/(?<![\d.,])(158|53)(?![\d.,%])/);
  });
});
