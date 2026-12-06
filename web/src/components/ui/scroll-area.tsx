import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

type ScrollAreaProps = {
  /** Names the region for assistive technology. Use the caption of the table inside. */
  label: string;
  children: ReactNode;
  className?: string;
};

/**
 * Horizontal scroll container for wide tables. It is focusable so that
 * keyboard users can scroll it with the arrow keys when it overflows.
 */
export function ScrollArea({ label, children, className }: ScrollAreaProps) {
  return (
    <div role="region" aria-label={label} tabIndex={0} className={cn("scroll-x", className)}>
      {children}
    </div>
  );
}
