"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** Width given on paper to an element that has none on screen: it fits inside a card on A4 and Letter. */
const PRINT_WIDTH = 560;

/**
 * Width and height of an element, kept current with a ResizeObserver. An
 * element inside a closed expander has no width, but the expander prints open,
 * so before printing it is given one, at once, for its chart to be drawn.
 */
export function useElementSize<T extends HTMLElement>(): [React.RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const node = ref.current;
    if (!node) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) {
        setSize((previous) =>
          previous.width === box.width && previous.height === box.height ? previous : { width: box.width, height: box.height },
        );
      }
    });
    observer.observe(node);
    function beforePrint() {
      flushSync(() => setSize((previous) => (previous.width === 0 ? { ...previous, width: PRINT_WIDTH } : previous)));
    }
    window.addEventListener("beforeprint", beforePrint);
    return () => {
      observer.disconnect();
      window.removeEventListener("beforeprint", beforePrint);
    };
  }, []);

  return [ref, size];
}
