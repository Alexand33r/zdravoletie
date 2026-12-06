"use client";

import { useMutation } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import Papa from "papaparse";
import { useMemo, useRef, useState, type DragEvent } from "react";

import { Button } from "@/components/ui/button";
import { checkColumns } from "@/lib/api/client";
import type { ColumnCheck, Meta, ScanInput } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { ScrollArea } from "@/components/ui/scroll-area";
import { blockingParseProblem, rowToScanInput, templateCsv, type CsvRow } from "@/lib/csv";
import { featureLabel, indexFeatures } from "@/lib/features";
import { formatValue } from "@/lib/format";
import { useErrorText } from "@/lib/use-error-text";

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 2000;
const PREVIEW_ROWS = 8;
const PREVIEW_COLUMNS = 7;
/** How many row numbers a "these rows are malformed" message names before it stops. */
const NAMED_ROWS = 5;

type Parsed = { fileName: string; rows: CsvRow[]; columns: string[] };

type CsvUploadProps = {
  meta: Meta;
  pending: boolean;
  error: string | null;
  /** `row` is one-based, `file` is the name of the uploaded file. */
  onSubmit: (input: ScanInput, row: number, file: string) => void;
};

export function CsvUpload({ meta, pending, error, onSubmit }: CsvUploadProps) {
  const t = useTranslations("scan.csv");
  const manual = useTranslations("scan.manual");
  const locale = useLocale();
  const errorText = useErrorText();
  const inputRef = useRef<HTMLInputElement>(null);
  const features = useMemo(() => indexFeatures(meta), [meta]);
  const modelInputs = useMemo(() => meta.features.filter((feature) => !feature.derived).map((feature) => feature.name), [meta]);

  const [dragging, setDragging] = useState(false);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [check, setCheck] = useState<ColumnCheck | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [rowIndex, setRowIndex] = useState(0);
  /** The row number as typed, while it is being typed. Null shows the chosen row. */
  const [rowText, setRowText] = useState<string | null>(null);

  const columnCheck = useMutation({ mutationFn: (columns: string[]) => checkColumns(columns) });

  function reset() {
    setParsed(null);
    setCheck(null);
    setProblem(null);
    setRowIndex(0);
    setRowText(null);
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  function chooseRow(index: number) {
    setRowIndex(index);
    setRowText(null);
  }

  function read(file: File) {
    reset();
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setProblem(t("errors.type"));
      return;
    }
    if (file.size > MAX_BYTES) {
      setProblem(t("errors.size"));
      return;
    }
    Papa.parse<CsvRow>(file, {
      header: true,
      dynamicTyping: true,
      skipEmptyLines: "greedy",
      complete: (result) => {
        const columns = (result.meta.fields ?? []).filter((name) => name.trim() !== "");
        if (columns.length === 0 || result.data.length === 0) {
          setProblem(t("errors.empty"));
          return;
        }
        if (result.data.length > MAX_ROWS) {
          setProblem(t("errors.rows", { max: MAX_ROWS }));
          return;
        }
        // A malformed row would put numbers under the wrong headers, so the file is refused, not guessed at.
        const malformed = blockingParseProblem(result.errors);
        if (malformed?.kind === "quotes") {
          setProblem(t("errors.quotes", { row: malformed.row }));
          return;
        }
        if (malformed) {
          const named = malformed.rows.slice(0, NAMED_ROWS).join(", ");
          setProblem(
            t("errors.fields", { count: malformed.rows.length, rows: named, more: Math.max(0, malformed.rows.length - NAMED_ROWS) }),
          );
          return;
        }
        setParsed({ fileName: file.name, rows: result.data, columns });
        // Callbacks given to this call run only for the latest file, so a slow answer for an earlier one cannot overwrite it.
        columnCheck.mutate(columns, {
          onSuccess: setCheck,
          onError: (failure) => setProblem(t("errors.check", { message: errorText(failure) })),
        });
      },
      error: () => setProblem(t("errors.parse")),
    });
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files[0];
    if (file) {
      read(file);
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([templateCsv(modelInputs)], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "scan_template.csv";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  const previewColumns = check ? check.recognised.slice(0, PREVIEW_COLUMNS) : [];
  // The first rows, and the chosen one after them when it lies further down, so the choice is always on screen.
  const leading = Math.min(PREVIEW_ROWS, parsed?.rows.length ?? 0);
  const previewRows = [...Array.from({ length: leading }, (_, index) => index), ...(rowIndex >= leading ? [rowIndex] : [])];
  const chosen = parsed?.rows[rowIndex];
  const converted = chosen ? rowToScanInput(chosen, modelInputs) : null;

  return (
    <div className="card p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="display-sm">{t("title")}</h2>
          <p className="text-muted mt-2 text-sm">{t("privacy")}</p>
        </div>
        <Button variant="outline" size="sm" onClick={downloadTemplate}>
          {t("template")}
        </Button>
      </div>

      <label
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "mt-6 flex cursor-pointer flex-col items-center justify-center rounded-[14px] border border-dashed px-6 py-12 text-center transition-colors duration-200",
          // The file input inside is visually hidden, so the drop zone wears its focus ring.
          "has-[:focus-visible]:outline-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-3",
          dragging ? "border-ink bg-keylime" : "border-line-strong bg-paper hover:border-ink hover:bg-keylime/40",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) {
              read(file);
            }
          }}
        />
        <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" className="text-ink">
          <path
            d="M12 16V4m0 0-4 4m4-4 4 4M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.500"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="text-ink mt-3">{parsed ? parsed.fileName : t("drop")}</span>
        <span className="text-muted mt-1 text-sm">{parsed ? t("replace") : t("limits")}</span>
      </label>

      {problem && (
        <p role="alert" className="bg-raise/10 text-raise mt-4 rounded-[14px] px-4 py-3 text-sm">
          {problem}
        </p>
      )}

      <AnimatePresence>
        {parsed && check && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            <dl className="tabular mt-8 grid gap-4 sm:grid-cols-4">
              <Count label={t("found.rows")} value={parsed.rows.length} />
              <Count label={t("found.recognised")} value={check.recognised.length} />
              <Count label={t("found.imputed")} value={check.imputed.length} />
              <Count label={t("found.ignored")} value={check.ignored.length} />
            </dl>

            {!check.ok && (
              <div role="alert" className="bg-raise/10 text-raise mt-6 rounded-[14px] px-4 py-3 text-sm">
                <p className="font-medium">{t("missingTitle")}</p>
                <p className="mt-1">
                  {check.missing_required.map((name) => `${featureLabel(features.get(name), name, locale)} (${name})`).join(", ")}
                </p>
              </div>
            )}

            <div className="mt-6 grid gap-4 text-sm md:grid-cols-2">
              {check.imputed.length > 0 && (
                <details className="border-line rounded-[14px] border px-4 py-3">
                  <summary className="text-ink">{t("imputedSummary", { count: check.imputed.length })}</summary>
                  <p className="text-muted mt-2 leading-relaxed">
                    {check.imputed.map((name) => featureLabel(features.get(name), name, locale)).join(", ")}
                  </p>
                </details>
              )}
              {check.ignored.length > 0 && (
                <details className="border-line rounded-[14px] border px-4 py-3">
                  <summary className="text-ink">{t("ignoredSummary", { count: check.ignored.length })}</summary>
                  <p className="text-muted mt-2 leading-relaxed break-words">{check.ignored.join(", ")}</p>
                </details>
              )}
            </div>

            {check.ok && (
              <>
                <h3 className="eyebrow mt-8">{t("pick")}</h3>
                <ScrollArea label={t("pick")} className="border-line mt-3 rounded-[14px] border">
                  <table className="tabular w-full min-w-[36rem] border-collapse text-sm">
                    <thead>
                      <tr className="text-muted text-left text-xs">
                        <th scope="col" className="px-4 py-2.5 font-medium">
                          {t("row")}
                        </th>
                        {previewColumns.map((name) => (
                          <th key={name} scope="col" className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                            {name === "sex" || name === "age" ? manual(name) : featureLabel(features.get(name), name, locale)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {previewRows.map((index, position) => {
                        const row = parsed.rows[index] ?? {};
                        return (
                          <tr
                            key={index}
                            onClick={() => chooseRow(index)}
                            className={cn(
                              "cursor-pointer border-t transition-colors",
                              // A heavier rule marks the jump from the first rows to a row further down the file.
                              position === leading && index > leading ? "border-line-strong border-t-2" : "border-line",
                              index === rowIndex ? "bg-keylime" : "hover:bg-keylime/40",
                            )}
                          >
                            <td className="px-4 py-2">
                              <label className="flex items-center gap-2.5">
                                <input
                                  type="radio"
                                  name="csv-row"
                                  checked={index === rowIndex}
                                  onChange={() => chooseRow(index)}
                                  className="accent-[var(--color-ink)]"
                                />
                                {index + 1}
                              </label>
                            </td>
                            {previewColumns.map((name) => {
                              const value = row[name];
                              return (
                                <td key={name} className="px-3 py-2 text-right whitespace-nowrap">
                                  {typeof value === "number"
                                    ? formatValue(value, locale)
                                    : value === null || value === undefined || value === ""
                                      ? ""
                                      : String(value)}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </ScrollArea>
                {parsed.rows.length > PREVIEW_ROWS && (
                  <label className="text-muted mt-3 flex items-center gap-3 text-sm">
                    {t("otherRow", { count: parsed.rows.length })}
                    <input
                      inputMode="numeric"
                      autoComplete="off"
                      value={rowText ?? String(rowIndex + 1)}
                      onChange={(event) => {
                        // The text is kept as typed, so the field can be emptied on the way to another number.
                        const text = event.target.value.replace(/\D/g, "");
                        const next = Number(text);
                        setRowText(text);
                        if (text !== "" && next >= 1 && next <= parsed.rows.length) {
                          setRowIndex(next - 1);
                        }
                      }}
                      onBlur={() => setRowText(null)}
                      className="tabular border-line-strong bg-paper text-text h-9 w-20 rounded-full border px-3"
                    />
                  </label>
                )}

                {converted?.problem === "sex" && <p className="text-raise mt-4 text-sm">{t("errors.sex")}</p>}
                {error && (
                  <p role="alert" className="bg-raise/10 text-raise mt-4 rounded-[14px] px-4 py-3 text-sm">
                    {error}
                  </p>
                )}

                <div className="mt-6 flex justify-end">
                  <Button
                    disabled={pending || !converted?.input}
                    onClick={() => converted?.input && onSubmit(converted.input, rowIndex + 1, parsed.fileName)}
                  >
                    {pending ? t("working") : t("submit", { row: rowIndex + 1 })}
                  </Button>
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-keylime rounded-[14px] px-4 py-3">
      <dt className="text-muted text-xs">{label}</dt>
      <dd className="text-ink mt-0.5 text-2xl font-light">{value}</dd>
    </div>
  );
}
