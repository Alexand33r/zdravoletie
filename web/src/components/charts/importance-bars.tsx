"use client";

import { cn } from "@/lib/cn";

type ImportanceRow = { key: string; label: string; value: number };

type ImportanceBarsProps = {
  rows: readonly ImportanceRow[];
  activeKey: string | null;
  onPick: (key: string) => void;
  format: (value: number) => string;
  pickLabel: (label: string) => string;
};

/** Ranked bar list. One series, so every bar wears the same colour. */
export function ImportanceBars({ rows, activeKey, onPick, format, pickLabel }: ImportanceBarsProps) {
  const largest = Math.max(...rows.map((row) => row.value), 1e-9);
  return (
    <ol className="space-y-1">
      {rows.map((row) => {
        const active = row.key === activeKey;
        return (
          <li key={row.key}>
            <button
              type="button"
              aria-pressed={active}
              aria-label={pickLabel(row.label)}
              onClick={() => onPick(row.key)}
              className={cn(
                "group grid w-full grid-cols-[1fr_3rem] items-center gap-x-3 rounded-lg px-2 py-1.5 text-left text-sm transition-colors",
                active ? "bg-keylime" : "hover:bg-keylime/50",
              )}
            >
              <span className="min-w-0">
                <span className="text-text block truncate">{row.label}</span>
                <span
                  className="bg-ink mt-1 block h-1.5 rounded-r-[4px] transition-[width] duration-500"
                  style={{ width: `${(row.value / largest) * 100}%` }}
                />
              </span>
              <span className="tabular text-text text-right text-[0.8125rem] font-medium">{format(row.value)}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
