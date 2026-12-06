"use client";

import { Slider as RadixSlider } from "radix-ui";

import { cn } from "@/lib/cn";

type SliderProps = {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  /** A reference value drawn as a tick on the track, e.g. the measured value. */
  marker?: number;
  label: string;
  valueText?: string;
  disabled?: boolean;
  className?: string;
};

export function Slider({ value, min, max, step, onChange, onCommit, marker, label, valueText, disabled, className }: SliderProps) {
  const markerPosition = marker === undefined ? null : ((Math.min(max, Math.max(min, marker)) - min) / (max - min)) * 100;
  return (
    <RadixSlider.Root
      className={cn("relative flex h-8 w-full touch-none items-center select-none", className)}
      value={[value]}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onValueChange={(values) => onChange(values[0] ?? value)}
      onValueCommit={(values) => onCommit?.(values[0] ?? value)}
    >
      <RadixSlider.Track className="bg-line-strong relative h-[3px] grow rounded-full">
        <RadixSlider.Range className="bg-ink absolute h-full rounded-full" />
        {markerPosition !== null && (
          <span aria-hidden="true" className="bg-muted absolute top-1/2 h-3 w-px -translate-y-1/2" style={{ left: `${markerPosition}%` }} />
        )}
      </RadixSlider.Track>
      <RadixSlider.Thumb
        aria-label={label}
        aria-valuetext={valueText}
        className={cn(
          "border-ink bg-paper block size-5 rounded-full border-[1.5px]",
          "transition-transform duration-150 ease-out hover:scale-110 focus-visible:scale-110",
          "data-[disabled]:border-line-strong",
        )}
      />
    </RadixSlider.Root>
  );
}
