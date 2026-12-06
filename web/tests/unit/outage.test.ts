import { notFound } from "next/navigation";
import { PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER } from "next/constants";
import { describe, expect, it } from "vitest";

import { loadOrOutage } from "@/lib/api/outage";

const down = () => Promise.reject(new Error("API down"));

describe("loadOrOutage", () => {
  it("passes the API's answer through, whatever the page", async () => {
    for (const rendering of ["cached", "per-request"] as const) {
      await expect(loadOrOutage(() => Promise.resolve({ ok: 1 }), rendering, PHASE_PRODUCTION_SERVER)).resolves.toEqual({ ok: 1 });
    }
  });

  it("lets the build of a cached page show the outage note, since there is no good copy to keep", async () => {
    await expect(loadOrOutage(down, "cached", PHASE_PRODUCTION_BUILD)).resolves.toBeNull();
  });

  it("fails a cached page's refresh at run time, so Next keeps the last good copy", async () => {
    await expect(loadOrOutage(down, "cached", PHASE_PRODUCTION_SERVER)).rejects.toThrow("API down");
    await expect(loadOrOutage(down, "cached", undefined)).rejects.toThrow("API down");
  });

  it("lets a page rendered per visit show the outage note, since nothing is saved", async () => {
    await expect(loadOrOutage(down, "per-request", PHASE_PRODUCTION_SERVER)).resolves.toBeNull();
  });

  it("never swallows Next's own control flow", async () => {
    const missing = () => Promise.resolve().then(() => notFound());
    await expect(loadOrOutage(missing, "per-request", PHASE_PRODUCTION_SERVER)).rejects.toThrow();
    await expect(loadOrOutage(missing, "cached", PHASE_PRODUCTION_BUILD)).rejects.toThrow();
  });
});
