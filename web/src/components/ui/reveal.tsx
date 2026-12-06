"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

type RevealProps = {
  children: ReactNode;
  /** Seconds to wait after the element scrolls into view. */
  delay?: number;
  className?: string;
  as?: "div" | "section" | "li";
};

/**
 * Fades content up the first time it scrolls into view.
 *
 * The hidden state lives in CSS (globals.css) behind a media query that needs
 * both motion and scripting, and the markup is the same on the server and in
 * the browser. So with reduced motion, without JavaScript, or before
 * hydration finishes on a slow connection in an older browser, the content is
 * simply there.
 */
export function Reveal({ children, delay = 0, className, as: Component = "div" }: RevealProps) {
  const node = useRef<HTMLElement | null>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const element = node.current;
    if (!element) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShown(true);
          observer.disconnect();
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const style = delay > 0 ? ({ "--reveal-delay": `${delay}s` } as CSSProperties) : undefined;

  return (
    <Component
      ref={(element: HTMLElement | null) => {
        node.current = element;
      }}
      data-reveal={shown ? "shown" : "pending"}
      style={style}
      className={className}
    >
      {children}
    </Component>
  );
}
