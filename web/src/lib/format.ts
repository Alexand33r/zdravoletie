/** Number and date formatting shared by server and client components. */

const MINUS = "−";

const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** Intl formatters are costly to construct and these are called once per table cell, so they are cached. */
function formatter(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}|${options.minimumFractionDigits ?? ""}|${options.maximumFractionDigits ?? ""}`;
  let cached = numberFormats.get(key);
  if (!cached) {
    cached = new Intl.NumberFormat(locale === "bg" ? "bg-BG" : "en-GB", options);
    numberFormats.set(key, cached);
  }
  return cached;
}

/** Plain number with a typographic minus sign. */
export function formatNumber(value: number, locale: string, digits = 1): string {
  const text = formatter(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(value));
  const isZero = Number(Math.abs(value).toFixed(digits)) === 0;
  return value < 0 && !isZero ? `${MINUS}${text}` : text;
}

/** Always signed: +2.3, −0.4, 0.0. Used for age gaps and SHAP values. */
export function formatSigned(value: number, locale: string, digits = 1): string {
  const text = formatter(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(value));
  const rounded = Number(Math.abs(value).toFixed(digits));
  if (rounded === 0) {
    return text;
  }
  return `${value < 0 ? MINUS : "+"}${text}`;
}

/** The decimals a step of this size needs, at most four. */
export function stepDigits(step: number): number {
  return Math.min(4, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)));
}

/** A feature value with as many decimals as its step needs. */
export function formatValue(value: number, locale: string, step?: number): string {
  let digits = 2;
  if (step !== undefined && step > 0) {
    digits = stepDigits(step);
  } else if (Number.isInteger(value)) {
    digits = 0;
  } else if (Math.abs(value) >= 100) {
    digits = 1;
  }
  return formatNumber(value, locale, digits);
}

export function formatDate(isoDate: string, locale: string, style: "long" | "short" = "long"): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  const key = `${locale}|${style}`;
  let cached = dateFormats.get(key);
  if (!cached) {
    cached = new Intl.DateTimeFormat(locale === "bg" ? "bg-BG" : "en-GB", {
      day: "numeric",
      month: style === "long" ? "long" : "short",
      year: "numeric",
      timeZone: "UTC",
    });
    dateFormats.set(key, cached);
  }
  return cached.format(date);
}

/** 1st, 2nd, 23rd in English; "23-ти" style is avoided in Bulgarian in favour of "23." */
export function formatOrdinal(value: number, locale: string): string {
  const rounded = Math.round(value);
  if (locale === "bg") {
    return `${rounded}.`;
  }
  const rule = new Intl.PluralRules("en-GB", { type: "ordinal" }).select(rounded);
  const suffix = { one: "st", two: "nd", few: "rd", other: "th", zero: "th", many: "th" }[rule];
  return `${rounded}${suffix}`;
}

export function clientLabel(number: number): string {
  return String(number).padStart(3, "0");
}
