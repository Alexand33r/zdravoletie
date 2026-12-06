"use client";

import { useSyncExternalStore } from "react";

const noSubscription = () => () => {};

/**
 * A query-string value as it was when the page loaded. Null on the server and
 * during hydration, so the page can be prerendered without a Suspense boundary.
 */
export function useInitialQueryParam(name: string): string | null {
  return useSyncExternalStore(
    noSubscription,
    () => new URLSearchParams(window.location.search).get(name),
    () => null,
  );
}
