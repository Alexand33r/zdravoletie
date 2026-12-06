"use client";

import { useEffect } from "react";

import { warmApi } from "@/lib/warm-api";

/** Wakes the API once the page has painted and the browser is idle. Renders nothing. */
export function WarmApi() {
  useEffect(() => {
    if (typeof window.requestIdleCallback === "function") {
      const request = window.requestIdleCallback(warmApi, { timeout: 2000 });
      return () => window.cancelIdleCallback(request);
    }
    const timer = window.setTimeout(warmApi, 200);
    return () => window.clearTimeout(timer);
  }, []);
  return null;
}
