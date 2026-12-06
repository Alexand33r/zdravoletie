"use client";

import { motion } from "motion/react";
import { useId } from "react";

import { cn } from "@/lib/cn";

type Option<T extends string> = { value: T; label: string };

type SegmentedProps<T extends string> = {
  options: readonly Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  size?: "md" | "sm";
  className?: string;
};

/** A row of mutually exclusive choices with a pill that slides to the active one. */
export function Segmented<T extends string>({ options, value, onChange, label, size = "md", className }: SegmentedProps<T>) {
  const groupId = useId();
  return (
    <div role="radiogroup" aria-label={label} className={cn("bg-keylime inline-flex rounded-full p-1", className)}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "relative rounded-full font-medium transition-colors duration-200",
              size === "md" ? "h-9 px-4 text-sm" : "h-7 px-3 text-[0.8125rem]",
              active ? "text-paper" : "text-ink hover:text-ink-deep",
            )}
          >
            {active && (
              <motion.span
                layoutId={`segmented-${groupId}`}
                className="bg-ink absolute inset-0 rounded-full"
                transition={{ type: "spring", stiffness: 420, damping: 36 }}
              />
            )}
            <span className="relative">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
