import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isWaking, whileWaking } from "@/lib/api/wake";

function answer(status: number, headers: Record<string, string> = {}): Response {
  return new Response(null, { status, headers });
}

describe("waiting for the API to start", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("tells a proxy's answer from the API's own", () => {
    expect(isWaking(answer(502))).toBe(true);
    expect(isWaking(answer(504))).toBe(true);
    expect(isWaking(answer(503))).toBe(true);
    // The API's own 502 and 503 carry its header and are the caller's to handle.
    expect(isWaking(answer(503, { "X-Zdravoletie-Api": "2.0.0", "Retry-After": "2" }))).toBe(false);
    expect(isWaking(answer(502, { "X-Zdravoletie-Api": "2.0.0" }))).toBe(false);
    for (const status of [200, 401, 404, 422, 429, 500]) {
      expect(isWaking(answer(status))).toBe(false);
    }
  });

  it("retries until the API answers", async () => {
    const request = vi
      .fn<() => Promise<Response>>()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(answer(502))
      .mockResolvedValueOnce(answer(200));
    const result = whileWaking(request, (response) => response, { delayMs: 1000 });
    await vi.advanceTimersByTimeAsync(2000);
    expect((await result).status).toBe(200);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("does not repeat a request the API refused", async () => {
    const request = vi.fn<() => Promise<Response>>().mockResolvedValue(answer(401));
    expect((await whileWaking(request, (response) => response)).status).toBe(401);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("gives up after the attempts run out and passes the last answer on", async () => {
    const request = vi.fn<() => Promise<Response>>().mockResolvedValue(answer(502));
    const result = whileWaking(request, (response) => response, { attempts: 3, delayMs: 1000 });
    await vi.advanceTimersByTimeAsync(5000);
    expect((await result).status).toBe(502);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("stops waiting when the caller cancels", async () => {
    const controller = new AbortController();
    const request = vi.fn<() => Promise<Response>>().mockResolvedValue(answer(502));
    const result = whileWaking(request, (response) => response, { signal: controller.signal, delayMs: 1000 });
    const outcome = expect(result).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(100);
    controller.abort();
    await outcome;
    expect(request).toHaveBeenCalledTimes(1);
  });
});
