"use client";

import { useCallback, useSyncExternalStore } from "react";

/** Whether a CSS media query matches. False on the server and during hydration. */
export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (notify: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", notify);
      return () => media.removeEventListener("change", notify);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

const noSubscription = () => () => {};
let webgl: boolean | null = null;

function detectWebgl(): boolean {
  if (webgl === null) {
    try {
      const canvas = document.createElement("canvas");
      webgl = Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
    } catch {
      webgl = false;
    }
  }
  return webgl;
}

/** Whether the browser can create a WebGL context. False on the server and during hydration. */
export function useWebglAvailable(): boolean {
  return useSyncExternalStore(noSubscription, detectWebgl, () => false);
}

let idleReached = false;
const idleListeners = new Set<() => void>();

function subscribeIdle(notify: () => void): () => void {
  idleListeners.add(notify);
  if (!idleReached && idleListeners.size === 1) {
    const done = () => {
      idleReached = true;
      idleListeners.forEach((listener) => listener());
    };
    if ("requestIdleCallback" in window) {
      window.requestIdleCallback(done, { timeout: 2500 });
    } else {
      setTimeout(done, 1200);
    }
  }
  return () => idleListeners.delete(notify);
}

/** True once the browser has had an idle moment after load. Used to defer heavy, optional work. */
export function useIdle(): boolean {
  return useSyncExternalStore(
    subscribeIdle,
    () => idleReached,
    () => false,
  );
}
