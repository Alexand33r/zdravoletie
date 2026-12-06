import type { FeatureMeta } from "./api/types";

export type ControlRange = { min: number; max: number; step: number };

const TARGET_STEPS = 80;

function niceStep(span: number): number {
  if (span <= 0) {
    return 1;
  }
  const raw = span / TARGET_STEPS;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  for (const multiple of [1, 2, 5, 10]) {
    if (raw <= multiple * magnitude) {
      return multiple * magnitude;
    }
  }
  return 10 * magnitude;
}

/**
 * Slider range for a scenario control, centred on the scan's own value.
 *
 * Half-width is half the 5th to 95th percentile spread of the study data, so
 * the slider covers plausible change for one person, not the whole population.
 * The grid is anchored at the current value so "no change" is always a stop.
 */
export function controlRange(feature: FeatureMeta, current: number): ControlRange {
  const bounds = feature.range;
  const spread = feature.study ? feature.study.p95 - feature.study.p05 : bounds ? (bounds.max - bounds.min) / 2 : Math.abs(current) || 1;
  const half = Math.max(spread / 2, 1e-6);
  const step = bounds?.integer ? 1 : niceStep(2 * half);
  const lowerBound = bounds ? Math.max(bounds.min, current - half) : current - half;
  const upperBound = bounds ? Math.min(bounds.max, current + half) : current + half;
  const stepsDown = Math.max(0, Math.floor((current - lowerBound) / step + 1e-9));
  const stepsUp = Math.max(0, Math.floor((upperBound - current) / step + 1e-9));
  return { min: roundTo(current - stepsDown * step, step), max: roundTo(current + stepsUp * step, step), step };
}

function roundTo(value: number, step: number): number {
  const digits = Math.max(0, Math.ceil(-Math.log10(step) + 1e-9)) + 6;
  return Number(value.toFixed(Math.min(digits, 12)));
}

/** Changes that differ from the measured value by at least half a step. */
export function effectiveChanges(
  changes: Readonly<Record<string, number>>,
  measured: Readonly<Record<string, number | null | undefined>>,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const [name, value] of Object.entries(changes)) {
    const original = measured[name];
    if (original === null || original === undefined || Math.abs(value - original) > 1e-9) {
      result[name] = value;
    }
  }
  return result;
}

/** A scenario that moves the estimate by less than this, in years, reads as "no change" (one decimal shows +0.0 below it). */
const NO_CHANGE_YEARS = 0.05;

export function isNoChange(delta: number): boolean {
  return Math.abs(delta) < NO_CHANGE_YEARS;
}
