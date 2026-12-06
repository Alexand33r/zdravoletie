"use client";

import { useMutation } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";

import { ExportDialog } from "@/components/report/export-dialog";
import { ScanReport } from "@/components/report/scan-report";
import { forgetScenario } from "@/components/report/what-if-panel";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { predict } from "@/lib/api/client";
import type { Meta, PredictResponse, Scan, ScanInput } from "@/lib/api/types";
import { featureLabel, indexFeatures } from "@/lib/features";
import { scrollBehavior } from "@/lib/scroll";
import { removeSession, useSessionValue, writeSession } from "@/lib/session-store";
import { useErrorText } from "@/lib/use-error-text";

import { CsvUpload } from "./csv-upload";
import { ManualForm } from "./manual-form";

type Source = "manual" | "csv";
/** Where a scored scan came from. Kept as data so its label follows the language of the page. */
type Origin = { kind: "manual" } | { kind: "csv"; row: number; file: string };
type Result = { scan: Scan; response: PredictResponse; origin: Origin; serial: number };

const MODE_KEY = "scan:mode";
const RESULT_KEY = "scan:result";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** The stored result was written by this page, so its shape is checked only as far as rendering needs. */
function hasPrediction(value: unknown): boolean {
  return isRecord(value) && isRecord(value.prediction) && Array.isArray(value.prediction.attributions);
}

const resultSchema = z.object({
  serial: z.number().int().positive(),
  origin: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("manual") }),
    z.object({ kind: z.literal("csv"), row: z.number().int().positive(), file: z.string() }),
  ]),
  scan: z.custom<Scan>((value) => hasPrediction(value) && isRecord(value) && typeof value.scan_id === "string" && isRecord(value.features)),
  response: z.custom<PredictResponse>(
    (value) => hasPrediction(value) && isRecord(value) && Array.isArray(value.completed) && Array.isArray(value.warnings),
  ),
});

function parseResult(value: unknown): Result | null {
  const result = resultSchema.safeParse(value);
  return result.success ? result.data : null;
}

function parseMode(value: unknown): Source | null {
  return value === "manual" || value === "csv" ? value : null;
}

/** A stored-scan-shaped object for a scan that only exists in this browser tab. */
function toScan(input: ScanInput, response: PredictResponse, serial: number): Scan {
  const features: Record<string, number | null> = {};
  for (const attribution of response.prediction.attributions) {
    features[attribution.feature] = attribution.imputed ? null : attribution.value;
  }
  // Engineered inputs are computed by the API and must not be sent back to it.
  for (const name of ["sex_encoded", "muscle_fat_ratio", "upper_lower_muscle_ratio", "trunk_limb_fat_ratio", "aggregated_postural_index"]) {
    delete features[name];
  }
  return {
    scan_id: `new-${serial}`,
    scanned_on: null,
    age: input.age ?? null,
    sex: input.sex,
    features,
    reported_gap: null,
    prediction: response.prediction,
  };
}

export function NewScan({ meta }: { meta: Meta }) {
  const t = useTranslations("scan");
  const locale = useLocale();
  const errorText = useErrorText();
  const features = indexFeatures(meta);

  // What is chosen or scored here wins; otherwise what this tab remembers, so a
  // language switch, which remounts the page, does not throw the work away.
  const rememberedMode = useSessionValue(MODE_KEY, parseMode);
  const [pickedMode, setPickedMode] = useState<Source | null>(null);
  const source = pickedMode ?? rememberedMode ?? "manual";

  const remembered = useSessionValue(RESULT_KEY, parseResult);
  // undefined: nothing scored or cleared here yet. null: cleared here.
  const [scored, setScored] = useState<Result | null | undefined>(undefined);
  const result = scored === undefined ? remembered : scored;
  const nextSerial = (result?.serial ?? 0) + 1;

  const resultSection = useRef<HTMLElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  /** Set when a result has just come back, as opposed to one restored from the tab's memory. */
  const justScored = useRef(false);

  const mutation = useMutation({
    mutationFn: ({ input }: { input: ScanInput; origin: Origin; serial: number }) => predict(input),
    onSuccess: (response, { input, origin, serial }) => {
      const next: Result = { scan: toScan(input, response, serial), response, origin, serial };
      // The id can repeat after a cleared result, so a scenario kept under it belongs to another scan.
      forgetScenario(next.scan.scan_id);
      writeSession(RESULT_KEY, next);
      justScored.current = true;
      setScored(next);
    },
  });

  useEffect(() => {
    if (!scored || !justScored.current) {
      return;
    }
    justScored.current = false;
    // Bring the result to the reader, and put keyboard and screen reader focus on its heading.
    resultSection.current?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    resultHeading.current?.focus({ preventScroll: true });
  }, [scored]);

  function clear() {
    if (result) {
      forgetScenario(result.scan.scan_id);
    }
    removeSession(RESULT_KEY);
    setScored(null);
  }

  const error = mutation.isError ? t("errors.predict", { message: errorText(mutation.error) }) : null;
  const label = !result ? "" : result.origin.kind === "manual" ? t("manualLabel") : t("csv.rowLabel", result.origin);

  return (
    <div className="container-page">
      <Segmented
        label={t("sourceLabel")}
        value={source}
        onChange={(next) => {
          setPickedMode(next);
          writeSession(MODE_KEY, next);
          mutation.reset();
        }}
        options={[
          { value: "manual", label: t("source.manual") },
          { value: "csv", label: t("source.csv") },
        ]}
      />

      <div className="mt-6">
        {source === "manual" ? (
          <ManualForm
            meta={meta}
            pending={mutation.isPending}
            error={error}
            onSubmit={(input) => mutation.mutate({ input, origin: { kind: "manual" }, serial: nextSerial })}
          />
        ) : (
          <CsvUpload
            meta={meta}
            pending={mutation.isPending}
            error={error}
            onSubmit={(input, row, file) => mutation.mutate({ input, origin: { kind: "csv", row, file }, serial: nextSerial })}
          />
        )}
      </div>

      {result && (
        // The section itself does not move, so scrolling to it lands where it will be once the fade has finished.
        <section key={result.serial} ref={resultSection} aria-labelledby="result-title" className="scroll-mt-4 pt-16">
          <motion.div
            initial={{ opacity: 0, y: 28 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="eyebrow">{t("result.eyebrow")}</p>
                <h2 id="result-title" ref={resultHeading} tabIndex={-1} className="display-lg mt-2">
                  {t("result.title")}
                </h2>
                <p className="text-muted mt-3">{label}</p>
              </div>
              <div className="no-print flex flex-wrap gap-3">
                <Button variant="ghost" onClick={clear}>
                  {t("result.clear")}
                </Button>
                <ExportDialog
                  key={`${result.serial}-${locale}`}
                  scan={result.scan}
                  defaultLabel={label}
                  fileName="zdravoletie_report_new_scan.pdf"
                />
              </div>
            </div>

            <ul className="text-muted mt-6 space-y-1.5 text-sm">
              <li>{t("result.imputed", { count: result.response.prediction.imputed.length, total: meta.model.n_features })}</li>
              {result.response.completed.length > 0 && (
                <li>
                  {t("result.completed", {
                    inputs: result.response.completed.map((name) => featureLabel(features.get(name), name, locale)).join(", "),
                  })}
                </li>
              )}
              {result.response.warnings.length > 0 && (
                <li className="text-raise">
                  {t("result.warnings", {
                    inputs: result.response.warnings
                      .map((warning) => featureLabel(features.get(warning.feature), warning.feature, locale))
                      .join(", "),
                  })}
                </li>
              )}
            </ul>

            <div className="mt-8">
              <ScanReport key={result.scan.scan_id} scan={result.scan} meta={meta} warnings={result.response.warnings} />
            </div>
          </motion.div>
        </section>
      )}
    </div>
  );
}
