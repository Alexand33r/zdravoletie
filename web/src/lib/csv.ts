import type { ScanInput, Sex } from "./api/types";

export type CsvRow = Record<string, unknown>;

const FEMALE = new Set(["f", "female", "ж", "жена", "0"]);
const MALE = new Set(["m", "male", "м", "мъж", "1"]);

export function parseSex(value: unknown): Sex | null {
  const text = String(value ?? "")
    .trim()
    .toLowerCase();
  if (FEMALE.has(text)) {
    return "F";
  }
  if (MALE.has(text)) {
    return "M";
  }
  return null;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Turn one parsed CSV row into a request body. Only columns that are model
 * inputs are read; everything else in the row is left behind in the browser.
 */
export function rowToScanInput(row: CsvRow, modelInputs: readonly string[]): { input: ScanInput | null; problem: "sex" | null } {
  const sex = parseSex(row.sex) ?? (row.sex_encoded !== undefined ? parseSex(row.sex_encoded) : null);
  if (!sex) {
    return { input: null, problem: "sex" };
  }
  const features: Record<string, number | null> = {};
  for (const name of modelInputs) {
    if (name in row) {
      features[name] = toNumber(row[name]);
    }
  }
  const age = toNumber(row.age);
  return { input: { sex, age: age !== null && age >= 0 && age <= 120 ? age : undefined, features }, problem: null };
}

export function templateCsv(modelInputs: readonly string[]): string {
  return `${["sex", "age", ...modelInputs].join(",")}\n`;
}

/** What papaparse reports for a row or a quote. Only the fields read here. */
export type CsvParseIssue = { code: string; row?: number };

export type CsvProblem = { kind: "fields"; rows: number[] } | { kind: "quotes"; row: number };

/**
 * The parse errors that make a file unsafe to score. A row with too few or too
 * many values has shifted columns, and a broken quote can swallow several
 * rows; in both cases numbers may sit under the wrong header. Row numbers are
 * one-based and count data rows, as the preview does.
 */
export function blockingParseProblem(issues: readonly CsvParseIssue[]): CsvProblem | null {
  const quote = issues.find((issue) => issue.code === "MissingQuotes" || issue.code === "InvalidQuotes");
  if (quote) {
    return { kind: "quotes", row: (quote.row ?? 0) + 1 };
  }
  const rows = issues
    .filter((issue) => issue.code === "TooFewFields" || issue.code === "TooManyFields")
    .map((issue) => (issue.row ?? 0) + 1);
  return rows.length > 0 ? { kind: "fields", rows: [...new Set(rows)].sort((a, b) => a - b) } : null;
}
