"use client";

import { useEffect, useState } from "react";

/** True once `active` has stayed true for `milliseconds`, false again as soon as it is not. */
export function useLasting(active: boolean, milliseconds: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!active) {
      return;
    }
    const timer = window.setTimeout(() => setElapsed(true), milliseconds);
    return () => {
      window.clearTimeout(timer);
      setElapsed(false);
    };
  }, [active, milliseconds]);
  return active && elapsed;
}
