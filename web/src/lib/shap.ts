import type { Attribution } from "./api/types";

export type WaterfallRow = {
  /** Feature name, or OTHER_KEY for the aggregated remainder. */
  key: string;
  shap: number;
  /** Running total before and after this contribution, in years. */
  from: number;
  to: number;
  /** Model input for a single feature; undefined for the remainder row. */
  value?: number;
  imputed: boolean;
  /** How many features the remainder row stands for. */
  count?: number;
};

export const OTHER_KEY = "__other__";

/** Features ordered by the size of their contribution, largest first. */
export function rankAttributions(attributions: readonly Attribution[]): Attribution[] {
  return [...attributions].sort((a, b) => Math.abs(b.shap) - Math.abs(a.shap));
}

/** The `count` largest contributions, largest first. */
export function topAttributions(attributions: readonly Attribution[], count: number): Attribution[] {
  return rankAttributions(attributions).slice(0, Math.max(0, count));
}

/**
 * Rows of a waterfall from the model's base value to the prediction: the `top`
 * largest contributions individually, everything else as one net row.
 *
 * `keep` pins features into the individual rows even when they are small, so a
 * row a reader is looking at does not disappear when a scenario reorders things.
 */
export function buildWaterfall(
  attributions: readonly Attribution[],
  baseValue: number,
  top: number,
  keep: readonly string[] = [],
): WaterfallRow[] {
  const ranked = rankAttributions(attributions);
  const chosen = new Set(ranked.slice(0, top).map((a) => a.feature));
  for (const name of keep) {
    chosen.add(name);
  }
  const shown = ranked.filter((a) => chosen.has(a.feature));
  const rest = ranked.filter((a) => !chosen.has(a.feature));

  const rows: WaterfallRow[] = [];
  let running = baseValue;
  for (const attribution of shown) {
    rows.push({
      key: attribution.feature,
      shap: attribution.shap,
      from: running,
      to: running + attribution.shap,
      value: attribution.value,
      imputed: attribution.imputed,
    });
    running += attribution.shap;
  }
  if (rest.length > 0) {
    const net = rest.reduce((sum, a) => sum + a.shap, 0);
    rows.push({ key: OTHER_KEY, shap: net, from: running, to: running + net, imputed: false, count: rest.length });
  }
  return rows;
}

/** Lowest and highest running total, including the base value. */
export function waterfallExtent(rows: readonly WaterfallRow[], baseValue: number): [number, number] {
  let low = baseValue;
  let high = baseValue;
  for (const row of rows) {
    low = Math.min(low, row.from, row.to);
    high = Math.max(high, row.from, row.to);
  }
  return [low, high];
}

/** Net contribution of the features mapped to each key. */
export function sumBy<K extends string>(attributions: readonly Attribution[], keysOf: (feature: string) => readonly K[]): Map<K, number> {
  const totals = new Map<K, number>();
  for (const attribution of attributions) {
    const keys = keysOf(attribution.feature);
    for (const key of keys) {
      // A feature drawn on two regions (both arms) is split between them.
      totals.set(key, (totals.get(key) ?? 0) + attribution.shap / keys.length);
    }
  }
  return totals;
}
