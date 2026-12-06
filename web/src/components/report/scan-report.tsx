"use client";

import { AnimatePresence, motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useRef, useState } from "react";

import { BodyMap } from "@/components/charts/body-map";
import { GapDial } from "@/components/charts/gap-dial";
import { ShapWaterfall } from "@/components/charts/shap-waterfall";
import { AnimatedNumber } from "@/components/ui/animated-number";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import type { Meta, RangeWarning, Scan, ScenarioResponse } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { BODY_REGIONS, drawnRegions, featureLabel, indexFeatures, unitLabel, type BodyRegion } from "@/lib/features";
import { formatNumber, formatSigned, formatValue } from "@/lib/format";
import { percent, rangeOf, servedCalibration } from "@/lib/interval";
import { farOutside } from "@/lib/study-range";
import { buildWaterfall, OTHER_KEY, rankAttributions, sumBy, topAttributions, type WaterfallRow } from "@/lib/shap";

import { InputsTable } from "./inputs-table";
import { WhatIfPanel, type WhatIfHandle } from "./what-if-panel";

const TOP_OPTIONS = ["8", "12", "20"] as const;
const HEADLINE_DRIVERS = 3;
type TopOption = (typeof TOP_OPTIONS)[number];

type ScanReportProps = {
  scan: Scan;
  meta: Meta;
  /** The inputs of this scan outside the study's range, where the page was told of them. */
  warnings?: readonly RangeWarning[];
};

/**
 * The body of a report for one scan. The estimate with its error band and the
 * three largest contributions are on the page. The full waterfall with the
 * body map and the table of all inputs open on request, and the scenario
 * controls slide in as a sheet. Mount with `key={scan.scan_id}` so state
 * resets per scan.
 */
export function ScanReport({ scan, meta, warnings }: ScanReportProps) {
  const t = useTranslations("report");
  const regions = useTranslations("regions");
  const locale = useLocale();

  const [scenario, setScenario] = useState<ScenarioResponse | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const [hoveredRegion, setHoveredRegion] = useState<BodyRegion | null>(null);
  const [top, setTop] = useState<TopOption>("12");
  const [sheetOpen, setSheetOpen] = useState(false);
  const whatIf = useRef<WhatIfHandle>(null);
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  const features = useMemo(() => indexFeatures(meta), [meta]);
  const prediction = scenario?.scenario ?? scan.prediction;
  const errorBand = meta.heldout.mae.mean;

  const rows = useMemo(
    () => buildWaterfall(prediction.attributions, prediction.base_value, Number(top), pinnedKey ? [pinnedKey] : []),
    [prediction, top, pinnedKey],
  );

  const regionsOf = useCallback((feature: string) => drawnRegions(features.get(feature)?.region ?? "whole"), [features]);
  const regionTotals = useMemo(() => sumBy(prediction.attributions, regionsOf), [prediction, regionsOf]);
  const wholeBodyTotal = useMemo(
    () => prediction.attributions.filter((a) => regionsOf(a.feature).length === 0).reduce((sum, a) => sum + a.shap, 0),
    [prediction, regionsOf],
  );

  const focusKey = pinnedKey ?? activeKey;
  const outlined = useMemo(() => new Set<BodyRegion>(focusKey ? regionsOf(focusKey) : []), [focusKey, regionsOf]);
  const emphasised = useMemo(() => {
    if (hoveredRegion === null) {
      return null;
    }
    return new Set(prediction.attributions.filter((a) => regionsOf(a.feature).includes(hoveredRegion)).map((a) => a.feature));
  }, [hoveredRegion, prediction, regionsOf]);

  const signed = useCallback((value: number, digits?: number) => formatSigned(value, locale, digits), [locale]);
  const labelOf = useCallback((name: string) => featureLabel(features.get(name), name, locale), [features, locale]);
  const valueText = useCallback(
    (name: string, value: number) => {
      const feature = features.get(name);
      if (name === "sex_encoded") {
        return value >= 0.5 ? t("sex.M") : t("sex.F");
      }
      const unit = unitLabel(feature?.unit ?? "", locale);
      return `${formatValue(value, locale, feature?.range?.step)}${unit ? ` ${unit}` : ""}`;
    },
    [features, locale, t],
  );
  const valueOf = useCallback(
    (row: WaterfallRow) => (row.key === OTHER_KEY || row.value === undefined ? null : valueText(row.key, row.value)),
    [valueText],
  );
  const headlineDrivers = useMemo(() => topAttributions(prediction.attributions, HEADLINE_DRIVERS), [prediction]);
  const largestDriver = Math.abs(headlineDrivers[0]?.shap ?? 0) || 1;

  const gap = prediction.age_gap;
  const direction = Math.abs(gap) < 0.25 ? "level" : gap > 0 ? "above" : "below";
  const regionTop = useMemo(() => {
    if (hoveredRegion === null) {
      return [];
    }
    return rankAttributions(prediction.attributions.filter((a) => regionsOf(a.feature).includes(hoveredRegion))).slice(0, 4);
  }, [hoveredRegion, prediction, regionsOf]);
  const rankedRegions = useMemo(
    () =>
      BODY_REGIONS.map((region) => ({ region, total: regionTotals.get(region) ?? 0 })).sort(
        (a, b) => Math.abs(b.total) - Math.abs(a.total),
      ),
    [regionTotals],
  );
  const dialFormat = useCallback((value: number) => formatSigned(value, locale), [locale]);
  // An API from before intervals sends none: the dial then keeps the typical-error band.
  const offered = rangeOf(prediction);
  // The warnings that count are those of what the dial shows: the scenario's while one is active.
  const far = offered ? farOutside(scenario?.warnings ?? warnings ?? []) : [];
  // Far outside the study the interval was never measured, so it is not offered.
  const range = far.length > 0 ? null : offered;
  const calibration = servedCalibration(meta);

  return (
    <>
      {/* ── Estimate and the inputs behind it ─────────────────────────────── */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <section aria-labelledby="estimate-title" className="card @container flex flex-col p-6 sm:p-8">
          <h2 id="estimate-title" className="display-md max-w-xl">
            {t(`headline.${direction}`, { years: formatNumber(Math.abs(gap), locale) })}
          </h2>
          <p className="text-muted mt-3 max-w-xl text-sm leading-relaxed">{t("headline.caveat")}</p>

          {/* The figures sit beside the dial only where they keep a readable width; otherwise they go under it. */}
          <div className="mt-6 grid flex-1 items-center gap-x-10 gap-y-6 @[40rem]:grid-cols-[minmax(0,21rem)_minmax(16rem,1fr)]">
            <div className="relative mx-auto w-full max-w-[21rem]">
              <GapDial
                value={gap}
                baseline={scenario ? scan.prediction.age_gap : undefined}
                bandHalfWidth={range ? (range.high - range.low) / 2 : errorBand}
                title={t("dial.title")}
                description={
                  range
                    ? t("dial.rangeDescription", {
                        gap: formatSigned(gap, locale),
                        low: formatSigned(range.low, locale),
                        high: formatSigned(range.high, locale),
                      })
                    : t("dial.description", {
                        gap: formatSigned(gap, locale),
                        low: formatSigned(gap - errorBand, locale),
                        high: formatSigned(gap + errorBand, locale),
                      })
                }
                tickLabel={(tick) => formatSigned(tick, locale, 0)}
                className="w-full"
              />
              <div className="pointer-events-none absolute inset-x-0 top-[40%] text-center">
                <AnimatedNumber
                  value={gap}
                  format={dialFormat}
                  className="tabular text-ink block text-[3.5rem] leading-none font-light tracking-tight"
                />
                <span className="text-muted mt-1 block text-sm">{t("dial.unit")}</span>
              </div>
              <div className="text-faint -mt-1 flex justify-between px-6 text-[0.6875rem]">
                <span>{t("dial.younger")}</span>
                <span>{t("dial.older")}</span>
              </div>
            </div>

            <dl className="grid grid-cols-2 gap-x-6 gap-y-6 text-sm">
              <Fact
                label={t("facts.bodyAge")}
                hint={
                  scan.age === null
                    ? undefined
                    : range?.bodyLow != null && range.bodyHigh != null
                      ? t("facts.bodyAgeRangeHint", {
                          age: formatNumber(scan.age, locale, 0),
                          low: formatNumber(range.bodyLow, locale),
                          high: formatNumber(range.bodyHigh, locale),
                        })
                      : t("facts.bodyAgeHint", { age: formatNumber(scan.age, locale, 0) })
                }
              >
                {prediction.body_age !== null ? formatNumber(prediction.body_age, locale) : t("facts.unknown")}
              </Fact>
              <Fact label={t("facts.percentile")} hint={t("facts.percentileHint", { count: meta.dataset.n_scans })}>
                {formatNumber(prediction.percentile, locale, 0)}%
              </Fact>
              <Fact label={t("facts.error")} hint={t("facts.errorHint")}>
                {formatNumber(errorBand, locale)} {t("yearsShort")}
              </Fact>
              <Fact label={t("facts.imputed")} hint={t("facts.imputedHint", { total: meta.model.n_features })}>
                {prediction.imputed.length}
              </Fact>
            </dl>
          </div>

          <ul className="border-line text-muted mt-6 flex flex-wrap gap-x-5 gap-y-1.5 border-t pt-4 text-xs leading-relaxed">
            <li data-range={range ? "interval" : "typical-error"}>
              <LegendSwatch className="bg-sage mr-1.5" />
              {range
                ? t("dial.rangeLegend", { low: formatSigned(range.low, locale), high: formatSigned(range.high, locale) })
                : t("dial.bandLegend", { error: formatNumber(errorBand, locale) })}
            </li>
            {scenario && (
              <li>
                <span aria-hidden="true" className="border-muted mr-1.5 inline-block size-2.5 rounded-full border-[1.5px] align-middle" />
                {t("dial.baselineLegend")}
              </li>
            )}
          </ul>
          {offered && far.length > 0 && (
            <p className="text-raise mt-2 text-xs leading-relaxed">
              {t("dial.farOutside", { inputs: far.map((warning) => labelOf(warning.feature)).join(", "), level: percent(offered.level) })}
            </p>
          )}
          {range && calibration && (
            <p className="text-muted mt-2 text-xs leading-relaxed">
              {t("dial.rangeNote", {
                coverage: percent(calibration.served.coverage),
                coded: percent(calibration.served.coverage_coded_clients),
              })}
            </p>
          )}
        </section>

        <section aria-labelledby="top-drivers-title" className="card flex flex-col p-6 sm:p-8">
          <p className="eyebrow">{t("drivers.eyebrow")}</p>
          <h2 id="top-drivers-title" className="display-sm mt-1.5">
            {t("top.title")}
          </h2>
          <ol className="mt-6 space-y-5">
            {headlineDrivers.map((attribution) => (
              <li key={attribution.feature}>
                <p className="flex items-baseline justify-between gap-4 text-sm">
                  <span className="text-ink">{labelOf(attribution.feature)}</span>
                  <span className="tabular text-ink font-semibold whitespace-nowrap">
                    {formatSigned(attribution.shap, locale, 2)} {t("yearsShort")}
                  </span>
                </p>
                <p className="tabular text-muted mt-0.5 text-xs">
                  {valueText(attribution.feature, attribution.value)}
                  {attribution.imputed && <span className="bg-line ml-2 rounded-full px-2 py-0.5">{t("drivers.imputed")}</span>}
                </p>
                <span aria-hidden="true" className="bg-line mt-2 block h-1 rounded-full">
                  <span
                    className={cn("block h-full rounded-full", attribution.shap > 0 ? "bg-raise" : "bg-lower")}
                    style={{ width: `${(Math.abs(attribution.shap) / largestDriver) * 100}%` }}
                  />
                </span>
              </li>
            ))}
          </ol>
          <p className="text-muted mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs">
            <span>
              <LegendSwatch className="bg-raise mr-1.5" />
              {t("drivers.raises")}
            </span>
            <span>
              <LegendSwatch className="bg-lower mr-1.5" />
              {t("drivers.lowers")}
            </span>
          </p>

          <div className="no-print mt-auto pt-6">
            <div className="border-line flex flex-wrap items-center gap-x-4 gap-y-3 border-t pt-5">
              <Button variant="secondary" aria-haspopup="dialog" onClick={() => setSheetOpen(true)}>
                {t("whatIf.open")}
              </Button>
              {/* The dial above may be showing a scenario with the sheet closed. Say so, and offer the way back. */}
              <p aria-live="polite" className="text-ink flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
                {scenario && (
                  <>
                    <span>{t("whatIf.active")}</span>
                    <Button variant="outline" size="sm" onClick={() => whatIf.current?.reset()}>
                      {t("whatIf.restore")}
                    </Button>
                  </>
                )}
              </p>
            </div>
          </div>
        </section>
      </div>

      <Sheet open={sheetOpen} onClose={closeSheet} labelledBy="what-if-title" closeLabel={t("whatIf.close")} className="bg-keylime">
        <WhatIfPanel ref={whatIf} scan={scan} features={features} defaultControls={meta.scenario_controls} onScenario={setScenario} />
      </Sheet>

      {/* ── Detail on request ─────────────────────────────────────────────── */}
      <div className="mt-6 grid gap-4">
        <section aria-labelledby="breakdown-title">
          <Disclosure id="breakdown-title" eyebrow={t("drivers.eyebrow")} title={t("drivers.full")}>
            <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4 pt-6">
              <div className="max-w-2xl">
                <h3 id="drivers-title" className="display-sm">
                  {scenario ? t("drivers.titleScenario") : t("drivers.title")}
                </h3>
                <p className="text-muted mt-3">{t("drivers.lede")}</p>
              </div>
              <Segmented
                label={t("drivers.showTop")}
                size="sm"
                value={top}
                onChange={setTop}
                options={TOP_OPTIONS.map((option) => ({ value: option, label: t("drivers.top", { count: Number(option) }) }))}
                className="no-print"
              />
            </div>

            <div className="mt-8 grid gap-x-8 gap-y-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
              <div className="min-w-0">
                <ShapWaterfall
                  rows={rows}
                  baseValue={prediction.base_value}
                  prediction={prediction.age_gap}
                  labelOf={labelOf}
                  valueOf={valueOf}
                  formatSigned={signed}
                  activeKey={activeKey}
                  pinnedKey={pinnedKey}
                  emphasised={emphasised}
                  onActiveChange={setActiveKey}
                  onPin={(key) => setPinnedKey((current) => (current === key ? null : key))}
                  labels={{
                    base: t("drivers.base"),
                    estimate: scenario ? t("drivers.estimateScenario") : t("drivers.estimate"),
                    raises: t("drivers.raises"),
                    lowers: t("drivers.lowers"),
                    imputed: t("drivers.imputed"),
                    other: (count) => t("drivers.other", { count }),
                    years: t("yearsShort"),
                    axis: t("drivers.axis"),
                    pinHint: t("drivers.pinHint"),
                  }}
                />
              </div>

              <aside
                aria-labelledby="body-title"
                className="border-line flex flex-col border-t pt-7 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-8"
              >
                <h3 id="body-title" className="eyebrow">
                  {t("body.title")}
                </h3>
                <BodyMap
                  totals={regionTotals}
                  outlined={outlined}
                  hovered={hoveredRegion}
                  onHover={setHoveredRegion}
                  regionLabel={(region) => regions(region)}
                  describe={(_, total) => `${formatSigned(total, locale, 2)} ${t("yearsShort")}`}
                  title={t("body.chartTitle")}
                  className="mx-auto mt-4 h-72 w-auto lg:h-80"
                />
                <div className="mt-5 min-h-[7.5rem] text-sm">
                  <AnimatePresence mode="wait" initial={false}>
                    {hoveredRegion ? (
                      <motion.div
                        key={hoveredRegion}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.18 }}
                      >
                        <p className="flex items-baseline justify-between gap-3">
                          <span className="text-ink font-medium">{regions(hoveredRegion)}</span>
                          <span className="tabular font-semibold">{formatSigned(regionTotals.get(hoveredRegion) ?? 0, locale, 2)}</span>
                        </p>
                        <ul className="text-muted mt-2 space-y-1">
                          {regionTop.map((attribution) => (
                            <li key={attribution.feature} className="flex justify-between gap-3">
                              <span className="truncate">{labelOf(attribution.feature)}</span>
                              <span className="tabular">{formatSigned(attribution.shap, locale, 2)}</span>
                            </li>
                          ))}
                        </ul>
                      </motion.div>
                    ) : (
                      <motion.div
                        key="default"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.18 }}
                      >
                        <ul className="space-y-1">
                          {rankedRegions.slice(0, 3).map(({ region, total }) => (
                            <li key={region} className="flex justify-between gap-3">
                              <span>{regions(region)}</span>
                              <span className="tabular font-medium">{formatSigned(total, locale, 2)}</span>
                            </li>
                          ))}
                          <li className="border-line text-muted flex justify-between gap-3 border-t pt-1.5">
                            <span>{t("body.whole")}</span>
                            <span className="tabular">{formatSigned(wholeBodyTotal, locale, 2)}</span>
                          </li>
                        </ul>
                        <p className="text-faint mt-3 text-xs">{t("body.hint")}</p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </aside>
            </div>
          </Disclosure>
        </section>

        <section aria-labelledby="inputs-title">
          <Disclosure id="inputs-title" eyebrow={t("inputs.eyebrow")} title={t("inputs.title", { count: meta.model.n_features })}>
            <p className={cn("text-muted pt-5 text-sm", scenario && "text-raise")}>
              {scenario ? t("inputs.scenarioNote") : t("inputs.note")}
            </p>
            <InputsTable attributions={prediction.attributions} features={features} />
          </Disclosure>
        </section>
      </div>
    </>
  );
}

function Fact({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted text-xs">{label}</dt>
      <dd className="tabular text-ink mt-0.5 text-xl font-light">{children}</dd>
      {hint && <dd className="text-faint mt-0.5 text-xs">{hint}</dd>}
    </div>
  );
}

function LegendSwatch({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("inline-block h-2 w-5 rounded-full align-middle", className)} />;
}
