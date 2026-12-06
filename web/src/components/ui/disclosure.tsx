import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

type DisclosureProps = {
  /** Id of the heading, so the surrounding section can name itself after it. */
  id: string;
  title: string;
  eyebrow?: string;
  /**
   * Short text beside the mark that says what opening shows, e.g. "Show the data". Hidden once open.
   * In a narrow card it goes on its own row under the title, so the title keeps the full width.
   */
  action?: string;
  /** Level of the heading inside the summary. */
  level?: 2 | 3;
  defaultOpen?: boolean;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
};

/**
 * One answer stays on the page and the detail opens on request. A native
 * `<details>` gives keyboard and screen reader support without script, and
 * it keeps working before the page has hydrated.
 */
export function Disclosure({
  id,
  title,
  eyebrow,
  action,
  level = 2,
  defaultOpen = false,
  className,
  bodyClassName,
  children,
}: DisclosureProps) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <details open={defaultOpen} className={cn("group card @container", className)}>
      <summary
        className={cn(
          "flex list-none gap-4 p-5 sm:p-7 [&::-webkit-details-marker]:hidden",
          action
            ? // Narrow and closed: title above, action and mark below. Open, there is no action, so title and mark share a row.
              "flex-col group-open:flex-row group-open:items-center group-open:justify-between @[32rem]:flex-row @[32rem]:items-center @[32rem]:justify-between"
            : "items-center justify-between",
        )}
      >
        <div className="min-w-0">
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <Heading id={id} className={cn("display-sm", eyebrow && "mt-1.5")}>
            {title}
          </Heading>
        </div>
        {/* On paper everything is open, so there is nothing to offer. */}
        <span className="no-print flex shrink-0 items-center justify-between gap-3">
          {action && <span className="text-ink text-sm font-medium group-open:hidden">{action}</span>}
          <span
            aria-hidden="true"
            className="border-line-strong text-ink ml-auto grid size-9 place-items-center rounded-full border transition-transform duration-300 group-open:rotate-45"
          >
            <svg viewBox="0 0 16 16" width="14" height="14">
              <path d="M8 2.500v11M2.500 8h11" stroke="currentColor" strokeWidth="1.500" strokeLinecap="round" />
            </svg>
          </span>
        </span>
      </summary>
      <div className={cn("border-line border-t px-5 pb-7 sm:px-7", bodyClassName)}>{children}</div>
    </details>
  );
}
