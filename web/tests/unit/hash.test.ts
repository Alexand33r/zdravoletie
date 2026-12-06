import { describe, expect, it } from "vitest";

import { hashTargetId } from "@/lib/hash";

describe("hashTargetId", () => {
  it("reads the id with or without the leading mark", () => {
    expect(hashTargetId("#inputs-title")).toBe("inputs-title");
    expect(hashTargetId("inputs-title")).toBe("inputs-title");
  });

  it("has no target for an empty hash", () => {
    expect(hashTargetId("")).toBeNull();
    expect(hashTargetId("#")).toBeNull();
  });

  it("decodes an id written in Cyrillic", () => {
    expect(hashTargetId("#%D0%B3%D1%80%D0%B0%D0%BD%D0%B8%D1%86%D0%B8")).toBe("граници");
  });

  it("keeps a malformed escape as it was typed", () => {
    expect(hashTargetId("#50%")).toBe("50%");
  });

  it("leaves a text fragment out of the id", () => {
    expect(hashTargetId("#:~:text=typical%20error")).toBeNull();
    expect(hashTargetId("#limits-title:~:text=error")).toBe("limits-title");
  });
});
