"use client";

import { useMemo, useSyncExternalStore } from "react";

/**
 * Work in progress that should survive a remount, such as the one a language
 * switch causes. It lives in sessionStorage: this tab only, gone when it closes.
 * Storage can be blocked or full, so every access is guarded and the page
 * simply forgets instead of failing.
 */
const PREFIX = "zdravoletie:v1:";

function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: unknown): void {
  try {
    window.sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Blocked or over quota: nothing to recover, the state stays in memory.
  }
}

export function removeSession(key: string): void {
  try {
    window.sessionStorage.removeItem(PREFIX + key);
  } catch {
    // Blocked storage has nothing to remove.
  }
}

const noSubscription = () => () => {};

/**
 * The stored value for a key, or null. Null on the server and during
 * hydration, so restoring never causes a mismatch. `parse` must be a stable
 * function that returns null for anything it does not recognise.
 */
export function useSessionValue<T>(key: string, parse: (value: unknown) => T | null): T | null {
  const raw = useSyncExternalStore(
    noSubscription,
    () => readSession(key),
    () => null,
  );
  return useMemo(() => {
    if (raw === null) {
      return null;
    }
    try {
      return parse(JSON.parse(raw));
    } catch {
      return null;
    }
  }, [raw, parse]);
}
