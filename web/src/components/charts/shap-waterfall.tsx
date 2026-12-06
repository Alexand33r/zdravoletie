"use client";

import { scaleLinear } from "@visx/scale";
import { motion } from "motion/react";
import { useMemo } from "react";

import { cn } from "@/lib/cn";
import { OTHER_KEY, waterfallExtent, type WaterfallRow } from "@/lib/shap";

import { LineKey } from "./tooltip";

export type WaterfallLabels = {
  base: string;
  estimate: string;
  raises: string;
  lowers: string;
  imputed: string;
  other: (count: number) => string;
  years: string;
  axis: string;
  pinHint: string;
};

type ShapWaterfallProps = {
  rows: readonly WaterfallRow[];
  baseValue: number;
  prediction: number;
  labelOf: (feature: string) => string;
  valueOf: (row: WaterfallRow) => string | null;
  formatSigned: (value: number, digits?: number) => string;
  labels: WaterfallLabels;
  /** Feature under the pointer or keyboard focus. */
  activeKey: string | null;
  pinnedKey: string | null;
  /** Features to keep at full strength while the rest dim (a hovered body region). */
  emphasised: ReadonlySet<string> | null;
  onActiveChange: (key: string | null) => void;
  onPin: (key: string) => void;
  className?: string;
};

const RAISE = "var(--color-raise)";
const LOWER = "var(--color-lower)";
const SPRING = { type: "spring", stiffness: 170, damping: 26 } as const;

/**
 * Horizontal waterfall from the model's average output to this scan's
 * estimate. Each bar is one input's SHAP contribution in years.
 */
export function ShapWaterfall({
  rows,
  baseValue,
  prediction,
  labelOf,
  valueOf,
  formatSigned,
  labels,
  activeKey,
  pinnedKey,
  emphasised,
  onActiveChange,
  onPin,
  className,
}: ShapWaterfallProps) {
  const { position, ticks } = useMemo(() => {
    const [low, high] = waterfallExtent(rows, baseValue);
    const padding = Math.max((high - low) * 0.08, 0.05);
    const scale = scaleLinear<number>({ domain: [low - padding, high + padding], range: [0, 100], nice: true });
    return { position: scale, ticks: scale.ticks(5) };
  }, [rows, baseValue]);

  const focusKey = pinnedKey ?? activeKey;

  return (
    <div className={cn("text-sm", className)}>
      <div className="text-muted mb-4 flex flex-wrap items-center gap-x-5 gap-y-1 text-[0.8125rem]">
        <span className="inline-flex items-center gap-2">
          <LineKey color={RAISE} /> {labels.raises}
        </span>
        <span className="inline-flex items-center gap-2">
          <LineKey color={LOWER} /> {labels.lowers}
        </span>
      </div>

      <div>
        <div className="relative">
          {/* Gridlines sit behind every row and share the bar column. */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-[4.25rem] left-0 sm:left-[44%]">
            {ticks.map((tick) => (
              <span
                key={tick}
                className={cn("absolute inset-y-0 w-px", tick === 0 ? "bg-line-strong" : "bg-line")}
                style={{ left: `${position(tick)}%` }}
              />
            ))}
          </div>

          <ol className="relative space-y-1">
            <AnchorRow label={labels.base} value={formatSigned(baseValue, 2)} years={labels.years} left={position(baseValue)} />

            {rows.map((row) => {
              const isOther = row.key === OTHER_KEY;
              const raises = row.shap >= 0;
              const left = Math.min(position(row.from), position(row.to));
              const width = Math.abs(position(row.to) - position(row.from));
              const dimmed = (focusKey !== null && focusKey !== row.key) || (emphasised !== null && !emphasised.has(row.key));
              const pinned = pinnedKey === row.key;
              const inputValue = valueOf(row);

              return (
                <motion.li key={row.key} layout="position" transition={SPRING}>
                  <button
                    type="button"
                    disabled={isOther}
                    aria-pressed={isOther ? undefined : pinned}
                    title={isOther ? undefined : labels.pinHint}
                    onPointerEnter={() => !isOther && onActiveChange(row.key)}
                    onPointerLeave={() => onActiveChange(null)}
                    onFocus={() => !isOther && onActiveChange(row.key)}
                    onBlur={() => onActiveChange(null)}
                    onClick={() => !isOther && onPin(row.key)}
                    className={cn(
                      "grid min-h-11 w-full grid-cols-[1fr_4.25rem] items-center gap-y-1 rounded-lg py-2 text-left transition-[opacity,background-color] duration-200",
                      "sm:grid-cols-[44%_1fr_4.25rem] sm:py-1.5",
                      dimmed ? "opacity-35" : "opacity-100",
                      pinned && "bg-keylime/70",
                      !isOther && "hover:bg-keylime/50",
                    )}
                  >
                    <span className="col-span-2 min-w-0 pr-4 pl-2 sm:col-span-1">
                      <span className={cn("block truncate", isOther ? "text-muted" : "text-text")}>
                        {isOther ? labels.other(row.count ?? 0) : labelOf(row.key)}
                      </span>
                      {inputValue && (
                        <span className="tabular text-muted block truncate text-xs">
                          {inputValue}
                          {row.imputed && (
                            <span className="bg-line ml-1.5 rounded-full px-1.5 py-px text-[0.6875rem]">{labels.imputed}</span>
                          )}
                        </span>
                      )}
                    </span>

                    <span className="relative block h-5">
                      <motion.span
                        className={cn("absolute top-1/2 h-3.5 -translate-y-1/2", raises ? "rounded-r-[4px]" : "rounded-l-[4px]")}
                        style={{ background: isOther ? "var(--color-faint)" : raises ? RAISE : LOWER, minWidth: 2 }}
                        initial={false}
                        animate={{ left: `${left}%`, width: `${width}%` }}
                        transition={SPRING}
                      />
                    </span>

                    <span className="tabular text-text pr-2 text-right text-[0.8125rem] font-medium">{formatSigned(row.shap, 2)}</span>
                  </button>
                </motion.li>
              );
            })}

            <AnchorRow
              label={labels.estimate}
              value={formatSigned(prediction, 2)}
              years={labels.years}
              left={position(prediction)}
              strong
            />
          </ol>
        </div>

        {/* Axis */}
        <div aria-hidden="true" className="relative mt-1 mr-[4.25rem] h-6 sm:ml-[44%]">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="tabular text-muted absolute top-1.5 -translate-x-1/2 text-[0.6875rem]"
              style={{ left: `${position(tick)}%` }}
            >
              {formatSigned(tick, Number.isInteger(tick) ? 0 : 1)}
            </span>
          ))}
        </div>
        <p className="text-faint mt-1 text-right text-[0.6875rem] sm:pr-[4.25rem]">{labels.axis}</p>
      </div>
    </div>
  );
}

function AnchorRow({
  label,
  value,
  years,
  left,
  strong = false,
}: {
  label: string;
  value: string;
  years: string;
  left: number;
  strong?: boolean;
}) {
  return (
    <li className="grid grid-cols-[1fr_4.25rem] items-center gap-y-1 py-2 sm:grid-cols-[44%_1fr_4.25rem] sm:py-1.5">
      <span className={cn("col-span-2 pr-4 pl-2 sm:col-span-1", strong ? "text-ink font-medium" : "text-muted")}>{label}</span>
      <span className="relative block h-5">
        <motion.span
          className={cn(
            "absolute top-1/2 block -translate-x-1/2 -translate-y-1/2 rounded-full",
            strong ? "bg-ink size-3" : "border-muted bg-paper size-2.5 border-[1.5px]",
          )}
          initial={false}
          animate={{ left: `${left}%` }}
          transition={SPRING}
        />
      </span>
      <span className={cn("tabular pr-2 text-right text-[0.8125rem]", strong ? "text-ink font-semibold" : "text-muted")}>
        {value}
        <span className="sr-only"> {years}</span>
      </span>
    </li>
  );
}
