import type { FeatureMeta, Meta } from "./api/types";

export type FeatureIndex = ReadonlyMap<string, FeatureMeta>;

export function indexFeatures(meta: Meta): FeatureIndex {
  return new Map(meta.features.map((feature) => [feature.name, feature]));
}

/** What the landing hero needs to name an input and print its value, in one language: it all travels to the browser. */
export type HeroFeature = Pick<FeatureMeta, "name" | "unit" | "group" | "origin"> & {
  label: string;
  note: string | null;
  step: number | null;
};

export function heroFeatures(meta: Meta, locale: string): HeroFeature[] {
  return meta.features.map((feature) => ({
    name: feature.name,
    label: featureLabel(feature, feature.name, locale),
    note: featureNote(feature, locale),
    unit: feature.unit,
    group: feature.group,
    origin: feature.origin,
    step: feature.range?.step ?? null,
  }));
}

export function featureLabel(feature: FeatureMeta | undefined, name: string, locale: string): string {
  if (!feature) {
    return name;
  }
  return locale === "bg" ? feature.label.bg : feature.label.en;
}

export function featureNote(feature: FeatureMeta | undefined, locale: string): string | null {
  if (!feature?.note) {
    return null;
  }
  return locale === "bg" ? feature.note.bg : feature.note.en;
}

const UNITS_BG: Record<string, string> = {
  kg: "кг",
  cm: "см",
  kcal: "ккал",
  ms: "мс",
  ml: "мл",
  bpm: "уд./мин",
  "kg/m²": "кг/м²",
  grade: "степен",
};

/** Unit as shown next to a value. "grade" is spelled out only where asked. */
export function unitLabel(unit: string, locale: string, options: { showGrade?: boolean } = {}): string {
  if (unit === "grade" && !options.showGrade) {
    return "";
  }
  if (locale === "bg") {
    return UNITS_BG[unit] ?? unit;
  }
  return unit;
}

export const FEATURE_GROUPS = [
  "composition",
  "segmental_fat",
  "segmental_muscle",
  "dimensions",
  "bioimpedance",
  "posture",
  "fitness",
  "vitals",
  "anovator_targets",
  "engineered",
] as const;

export type FeatureGroup = (typeof FEATURE_GROUPS)[number];

export const BODY_REGIONS = ["head", "shoulders", "left_arm", "right_arm", "trunk", "waist", "hips", "left_leg", "right_leg"] as const;

export type BodyRegion = (typeof BODY_REGIONS)[number];

/** Catalog regions "arms", "legs" and "whole" spread over several drawn regions. */
export function drawnRegions(region: string): readonly BodyRegion[] {
  switch (region) {
    case "arms":
      return ["left_arm", "right_arm"];
    case "legs":
      return ["left_leg", "right_leg"];
    case "whole":
      return [];
    default:
      return (BODY_REGIONS as readonly string[]).includes(region) ? [region as BodyRegion] : [];
  }
}

/** A number the scanner writes in place of a measurement. The model still reads it as a number. */
export type SentinelMeaning = "notMeasured" | "notComputed";

const SENTINELS: Partial<Record<string, { value: number; meaning: SentinelMeaning }>> = {
  bloodOxygen: { value: 0, meaning: "notMeasured" },
  sportLevel: { value: -1, meaning: "notComputed" },
  sportSafeRisk: { value: -1, meaning: "notComputed" },
};

export function sentinelOf(name: string, value: number): SentinelMeaning | null {
  const sentinel = SENTINELS[name];
  return sentinel && sentinel.value === value ? sentinel.meaning : null;
}

/** The printed value of an input, with what it stands for when it stands for no measurement. */
export function sentinelText(
  name: string,
  value: number,
  text: string,
  meanings: Record<SentinelMeaning, (value: string) => string>,
): string {
  const meaning = sentinelOf(name, value);
  return meaning ? meanings[meaning](text) : text;
}
