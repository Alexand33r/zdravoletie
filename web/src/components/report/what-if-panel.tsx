"use client";

import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useImperativeHandle, useMemo, useState, type Ref } from "react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { whatIf } from "@/lib/api/client";
import type { Scan, ScenarioResponse } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { FEATURE_GROUPS, featureLabel, unitLabel, type FeatureIndex } from "@/lib/features";
import { formatSigned, formatValue } from "@/lib/format";
import { controlRange, effectiveChanges, isNoChange } from "@/lib/scenario";
import { removeSession, useSessionValue, writeSession } from "@/lib/session-store";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { percent, rangeOf } from "@/lib/interval";
import { farOutside } from "@/lib/study-range";
import { useLasting } from "@/lib/use-lasting";
import { useErrorText } from "@/lib/use-error-text";

const DEBOUNCE_MS = 160;
/** An answer takes well under this once the API is up, so a longer wait means its machine is still starting. */
const WAKING_AFTER_MS = 3000;

/** What a reader has set up for one scan. Kept for the tab so a language switch does not undo it. */
type Setup = { changes: Record<string, number>; extra: string[] };
const UNTOUCHED: Setup = { changes: {}, extra: [] };
const setupSchema = z.object({ changes: z.record(z.string(), z.number()), extra: z.array(z.string()) });

function parseSetup(value: unknown): Setup | null {
  const result = setupSchema.safeParse(value);
  return result.success ? result.data : null;
}

function storageKey(scanId: string): string {
  return `what-if:${scanId}`;
}

/** Forget the scenario kept for a scan, for when its id is about to be reused or its result is cleared. */
export function forgetScenario(scanId: string): void {
  removeSession(storageKey(scanId));
}

/** What the page around the panel can ask of it without opening it. */
export type WhatIfHandle = { reset: () => void };

type WhatIfPanelProps = {
  /** Lets the report put every control back at the measured value from outside the panel. */
  ref?: Ref<WhatIfHandle>;
  scan: Scan;
  features: FeatureIndex;
  defaultControls: readonly string[];
  /** Called with the scenario, or null when every control is back at the measured value. */
  onScenario: (scenario: ScenarioResponse | null) => void;
  className?: string;
};

export function WhatIfPanel({ ref, scan, features, defaultControls, onScenario, className }: WhatIfPanelProps) {
  const t = useTranslations("report.whatIf");
  const groups = useTranslations("groups");
  const locale = useLocale();

  const errorText = useErrorText();

  // A change made here wins; otherwise what this tab remembers for the scan; otherwise nothing.
  const key = storageKey(scan.scan_id);
  const remembered = useSessionValue(key, parseSetup);
  const [edited, setEdited] = useState<Setup | null>(null);
  const { changes: allChanges, extra: extraControls } = edited ?? remembered ?? UNTOUCHED;
  // Each reset starts a new epoch, so nothing computed before it can be shown after it.
  const [epoch, setEpoch] = useState(0);

  const measured = scan.features;
  const adjustable = useMemo(
    () => (name: string) => typeof measured[name] === "number" && features.get(name)?.editable === true,
    [measured, features],
  );
  const controls = useMemo(() => [...defaultControls, ...extraControls].filter(adjustable), [defaultControls, extraControls, adjustable]);
  // Remembered values are only as good as the scan they were made for.
  const changes = useMemo(
    () => Object.fromEntries(Object.entries(allChanges).filter(([name]) => adjustable(name))),
    [allChanges, adjustable],
  );

  const active = useMemo(() => effectiveChanges(changes, measured), [changes, measured]);
  const request = useMemo(() => ({ changes: active, epoch }), [active, epoch]);
  const debounced = useDebouncedValue(request, DEBOUNCE_MS);
  const hasChanges = Object.keys(active).length > 0;
  const hasDebounced = debounced.epoch === epoch && Object.keys(debounced.changes).length > 0;

  const query = useQuery({
    queryKey: ["what-if", scan.scan_id, debounced.epoch, debounced.changes],
    queryFn: ({ signal }) =>
      whatIf({ sex: scan.sex ?? "M", age: scan.age ?? undefined, features: measured, changes: debounced.changes }, signal),
    enabled: hasDebounced,
    // The last answer stays up, dimmed, while the next one loads, but never across a reset.
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2] === debounced.epoch ? previous : undefined),
  });

  const scenario = hasChanges && hasDebounced ? (query.data ?? null) : null;
  // None from an API that predates intervals: the line is then left out.
  const offeredRange = scenario ? rangeOf(scenario.scenario) : null;
  // Every input of the scenario counts here, moved or not: far outside the study the range was never measured.
  const far = scenario ? farOutside(scenario.warnings) : [];
  const scenarioRange = far.length > 0 ? null : offeredRange;
  useEffect(() => {
    onScenario(scenario);
  }, [scenario, onScenario]);

  const addable = useMemo(() => {
    const taken = new Set(controls);
    return FEATURE_GROUPS.map((group) => ({
      group,
      options: [...features.values()].filter(
        (feature) => feature.group === group && feature.editable && !taken.has(feature.name) && typeof measured[feature.name] === "number",
      ),
    })).filter((entry) => entry.options.length > 0);
  }, [controls, features, measured]);

  function update(next: Setup) {
    // Sliding everything back to the measured values is a reset by hand.
    if (hasChanges && Object.keys(effectiveChanges(next.changes, measured)).length === 0) {
      setEpoch((current) => current + 1);
    }
    setEdited(next);
    writeSession(key, next);
  }

  function reset() {
    setEdited(UNTOUCHED);
    removeSession(key);
    setEpoch((current) => current + 1);
  }
  useImperativeHandle(ref, () => ({ reset }));

  const linked = scenario ? Object.entries(scenario.applied).filter(([name]) => !(name in active)) : [];
  // Only inputs the scenario moved are worth a warning, since the scan's own values are not the reader's doing,
  // unless one of those is why there is no range. The far ones are named first.
  const moved = scenario ? scenario.warnings.filter((warning) => warning.feature in scenario.applied) : [];
  const warnings = [...far, ...moved.filter((warning) => !far.includes(warning))];
  const pending = hasChanges && (query.isFetching || request !== debounced);
  const waking = useLasting(hasChanges && query.isFetching, WAKING_AFTER_MS);

  return (
    <div className={cn("px-6 pb-8 sm:px-7", className)}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="eyebrow">{t("eyebrow")}</p>
          <h2 id="what-if-title" className="display-sm mt-1.5">
            {t("title")}
          </h2>
        </div>
        <Button variant="outline" size="sm" onClick={reset} disabled={!hasChanges && extraControls.length === 0} className="bg-paper">
          {t("reset")}
        </Button>
      </div>

      <ul className="mt-6 space-y-5">
        {controls.map((name) => {
          const feature = features.get(name);
          const original = measured[name];
          if (!feature || typeof original !== "number") {
            return null;
          }
          const range = controlRange(feature, original);
          const value = changes[name] ?? original;
          const unit = unitLabel(feature.unit, locale);
          const label = featureLabel(feature, name, locale);
          const changed = Math.abs(value - original) > 1e-9;
          return (
            <li key={name}>
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-ink text-sm">
                  {label}
                  {unit && <span className="text-muted"> ({unit})</span>}
                </span>
                <span className="tabular text-sm whitespace-nowrap">
                  <span className={changed ? "text-muted" : "text-ink font-medium"}>{formatValue(original, locale, range.step)}</span>
                  {changed && (
                    <>
                      <span aria-hidden="true" className="text-faint mx-1.5">
                        →
                      </span>
                      <span className="text-ink font-semibold">{formatValue(value, locale, range.step)}</span>
                    </>
                  )}
                </span>
              </div>
              <Slider
                label={label}
                value={value}
                min={range.min}
                max={range.max}
                step={range.step}
                marker={original}
                valueText={`${formatValue(value, locale, range.step)} ${unit}`.trim()}
                onChange={(next) => update({ changes: { ...changes, [name]: next }, extra: extraControls })}
              />
            </li>
          );
        })}
      </ul>

      {addable.length > 0 && (
        <label className="mt-5 block text-sm">
          <span className="sr-only">{t("add")}</span>
          <select
            value=""
            onChange={(event) => {
              const name = event.target.value;
              if (name) {
                update({ changes, extra: [...extraControls, name] });
              }
            }}
            className="border-line-strong bg-paper text-ink h-10 w-full appearance-none rounded-full border px-4"
          >
            <option value="">{t("add")}</option>
            {addable.map((entry) => (
              <optgroup key={entry.group} label={groups(entry.group)}>
                {entry.options.map((feature) => (
                  <option key={feature.name} value={feature.name}>
                    {featureLabel(feature, feature.name, locale)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}

      <div className="border-sage mt-6 border-t pt-5" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          {query.isError && hasChanges ? (
            <motion.p key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-raise text-sm">
              {t("error", { message: errorText(query.error) })}
            </motion.p>
          ) : scenario ? (
            <motion.div
              key="result"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: pending && !waking ? 0.55 : 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25 }}
            >
              <p className="text-muted text-sm">{t("resultLabel")}</p>
              <p className="tabular mt-1 flex flex-wrap items-baseline gap-x-3">
                <span className="text-ink text-[2rem] leading-none font-light">
                  {formatSigned(scenario.scenario.age_gap, locale)}
                  <span className="text-muted ml-1.5 text-base">{t("years")}</span>
                </span>
                <span className="text-ink text-sm font-medium">
                  {isNoChange(scenario.delta) ? t("noChange") : t("delta", { delta: formatSigned(scenario.delta, locale) })}
                </span>
              </p>
              {scenarioRange && (
                <p className="text-ink mt-2 text-sm" data-scenario-range>
                  {t("range", { low: formatSigned(scenarioRange.low, locale), high: formatSigned(scenarioRange.high, locale) })}
                </p>
              )}
              {/* The machine can stop again while a tab stays open, so an earlier answer may be on show. */}
              {waking && <p className="text-ink mt-2 text-sm">{t("waking")}</p>}
              {isNoChange(scenario.delta) && <p className="text-muted mt-2 text-sm">{t("noChangeWhy")}</p>}
              {linked.length > 0 && (
                <p className="text-muted mt-3 text-sm">
                  {t("linked")}{" "}
                  {linked
                    .slice(0, 4)
                    .map(([name, value]) => `${featureLabel(features.get(name), name, locale)} ${formatValue(value, locale)}`)
                    .join(", ")}
                  {linked.length > 4 && ` ${t("more", { count: linked.length - 4 })}`}
                </p>
              )}
              {warnings.length > 0 && (
                <p className="text-raise mt-3 text-sm">
                  {t("outOfRange", {
                    inputs: warnings
                      .slice(0, 3)
                      .map((warning) => featureLabel(features.get(warning.feature), warning.feature, locale))
                      .join(", "),
                  })}
                  {offeredRange && far.length > 0 && ` ${t("rangeNotApplicable", { level: percent(offeredRange.level) })}`}
                </p>
              )}
            </motion.div>
          ) : (
            <motion.p key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-muted text-sm">
              {waking ? t("waking") : hasChanges ? t("computing") : t("idle")}
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      <p className="text-muted mt-5 text-xs leading-relaxed">{t("caveat")}</p>
    </div>
  );
}
