"use client";

import { animate, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";

type AnimatedNumberProps = {
  value: number;
  format: (value: number) => string;
  /** Count up from this value the first time the number is seen. */
  from?: number;
  duration?: number;
  /** Start as soon as the component mounts instead of waiting to scroll into view. */
  immediate?: boolean;
  className?: string;
};

/**
 * Shows a number and tweens to each new value. The text node is updated
 * directly so a moving slider does not re-render the tree on every frame.
 */
export function AnimatedNumber({ value, format, from, duration = 0.6, immediate = false, className }: AnimatedNumberProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef<number>(from ?? value);
  const reduced = useReducedMotion();
  const seen = useInView(ref, { once: true, margin: "0px 0px -10% 0px" });
  const inView = immediate || seen;

  useEffect(() => {
    const node = ref.current;
    if (!node) {
      return;
    }
    if (reduced || !inView) {
      if (reduced) {
        shown.current = value;
        node.textContent = format(value);
      }
      return;
    }
    const controls = animate(shown.current, value, {
      duration,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => {
        shown.current = latest;
        node.textContent = format(latest);
      },
    });
    return () => controls.stop();
  }, [value, format, duration, reduced, inView]);

  return (
    <span ref={ref} className={className}>
      {format(from ?? value)}
    </span>
  );
}
