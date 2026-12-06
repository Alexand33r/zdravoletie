import type { RangeWarning } from "./api/types";

/**
 * How far past the study's p01 and p99 a value may lie before it counts as far,
 * as a share of the span between them. The same figure as RANGE_PADDING in
 * api/meta.py, which sets the slider ranges outside the guided form.
 */
export const STUDY_RANGE_PADDING = 0.25;

/**
 * The warnings whose value is also far outside the study's range. A warning only
 * says the value is outside p01 to p99, which many of the study's own scans are,
 * and the interval was measured on them. Beyond the padded range it was not, so
 * the site does not offer it there. Worked out from the study's percentiles, not
 * the metadata's input ranges: for the guided form's inputs those are the form's
 * limits, which say nothing about what the study saw.
 */
export function farOutside(warnings: readonly RangeWarning[]): RangeWarning[] {
  return warnings.filter(({ value, study_p01, study_p99 }) => {
    const padding = STUDY_RANGE_PADDING * Math.max(study_p99 - study_p01, 1e-9);
    return value < study_p01 - padding || value > study_p99 + padding;
  });
}
