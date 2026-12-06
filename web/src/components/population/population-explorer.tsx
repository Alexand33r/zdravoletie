"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { median } from "d3-array";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";

import { ColorLegend } from "@/components/charts/color-legend";
import { Histogram } from "@/components/charts/histogram";
import { ImportanceBars } from "@/components/charts/importance-bars";
import { Scatter, type Domain, type ScatterPoint, type SelectionMode } from "@/components/charts/scatter";
import { TooltipLabel, TooltipValue } from "@/components/charts/tooltip";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Segmented } from "@/components/ui/segmented";
import { Link, useRouter } from "@/i18n/navigation";
import { getFeatureColumn } from "@/lib/api/client";
import type { ClientSummary, Meta, Population } from "@/lib/api/types";
import { colorScaleFor } from "@/lib/color-scale";
import { ScrollArea } from "@/components/ui/scroll-area";
import { FEATURE_GROUPS, featureLabel, indexFeatures, sentinelOf, sentinelText, unitLabel } from "@/lib/features";
import { clientLabel, formatNumber, formatSigned, formatValue } from "@/lib/format";
import { binEdgeDigits } from "@/lib/histogram";
import { useInitialQueryParam } from "@/lib/use-query-param";

const IMPORTANCE_ROWS = 10;

type SexFilter = "all" | "F" | "M";

type PopulationExplorerProps = {
  population: Population;
  clients: readonly ClientSummary[];
  meta: Meta;
};

function padded(values: readonly number[], share = 0.06): Domain {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low || 1) * share;
  return [low - pad, high + pad];
}

export function PopulationExplorer({ population, clients, meta }: PopulationExplorerProps) {
  const t = useTranslations("population");
  const report = useTranslations("report");
  const groups = useTranslations("groups");
  const locale = useLocale();
  const router = useRouter();

  const features = useMemo(() => indexFeatures(meta), [meta]);
  // A choice made here wins; otherwise the input named in the link.
  const requestedColor = useInitialQueryParam("color") ?? "";
  const [pickedColor, setPickedColor] = useState<string | null>(null);
  const colorBy = pickedColor ?? (features.has(requestedColor) ? requestedColor : "");
  const [sex, setSex] = useState<SexFilter>("all");
  const [mode, setMode] = useState<SelectionMode>("brush");
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string> | null>(null);
  const [extent, setExtent] = useState<{ x: Domain; y: Domain } | null>(null);
  const [zoom, setZoom] = useState<{ x: Domain; y: Domain } | null>(null);
  const [hoveredBins, setHoveredBins] = useState<readonly number[] | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);

  const clientNumbers = useMemo(() => new Map(clients.map((client) => [client.client_id, client.number])), [clients]);
  const scans = useMemo(
    () => population.points.filter((point) => point.age !== null && (sex === "all" || point.sex === sex)),
    [population, sex],
  );
  const byId = useMemo(() => new Map(population.points.map((point) => [point.scan_id, point])), [population]);

  const column = useQuery({
    queryKey: ["feature-column", colorBy],
    queryFn: ({ signal }) => getFeatureColumn(colorBy, signal),
    enabled: colorBy !== "",
    // While the next input loads the points keep their colours, so they change once, not by way of uncoloured.
    placeholderData: keepPreviousData,
  });
  /** The input the points are coloured by right now: the one picked, or the one before it while that loads. */
  const shownColor = colorBy !== "" && column.data ? column.data.feature : "";
  const colorValues = useMemo(() => {
    if (!column.data || shownColor === "") {
      return null;
    }
    return new Map(column.data.scan_ids.map((id, index) => [id, column.data.values[index] ?? null]));
  }, [column.data, shownColor]);

  // From the whole column, so a colour means the same value whatever the sex filter shows.
  const colorStep = features.get(shownColor)?.range?.step;
  const colorScale = useMemo(() => {
    if (!colorValues) {
      return null;
    }
    return colorScaleFor(
      [...colorValues.values()].filter((value): value is number => value !== null),
      colorStep,
    );
  }, [colorValues, colorStep]);

  const fullDomain = useMemo(
    () => ({
      x: padded(population.points.flatMap((point) => (point.age === null ? [] : [point.age]))),
      y: padded(population.points.map((point) => point.predicted_gap)),
    }),
    [population],
  );
  const domain = zoom ?? fullDomain;

  const points: ScatterPoint[] = useMemo(
    () =>
      scans.map((scan) => {
        const value = colorValues?.get(scan.scan_id);
        return {
          id: scan.scan_id,
          x: scan.age ?? 0,
          y: scan.predicted_gap,
          color: colorScale && typeof value === "number" ? colorScale.colorOf(value) : undefined,
          hollow: colorScale !== null && typeof value !== "number",
          // Drawn from low to high, missing ones first, so the high values sit on top where points overlap.
          order: colorScale ? (typeof value === "number" ? value : -Infinity) : undefined,
        };
      }),
    [scans, colorValues, colorScale],
  );

  const visibleIds = useMemo(() => new Set(scans.map((scan) => scan.scan_id)), [scans]);
  const selection = useMemo(() => {
    if (!selectedIds) {
      return null;
    }
    const kept = new Set([...selectedIds].filter((id) => visibleIds.has(id)));
    return kept.size > 0 ? kept : null;
  }, [selectedIds, visibleIds]);

  const bins = useMemo(
    () =>
      population.histogram.map((bin, index) => {
        const last = index === population.histogram.length - 1;
        const inside = scans.filter(
          (scan) => scan.predicted_gap >= bin.x0 && (last ? scan.predicted_gap <= bin.x1 : scan.predicted_gap < bin.x1),
        );
        return {
          x0: bin.x0,
          x1: bin.x1,
          count: inside.length,
          selected: selection ? inside.filter((scan) => selection.has(scan.scan_id)).length : 0,
          ids: inside.map((scan) => scan.scan_id),
        };
      }),
    [population, scans, selection],
  );
  const idsIn = useCallback((indices: readonly number[]) => indices.flatMap((index) => bins[index]?.ids ?? []), [bins]);
  const highlighted = useMemo(() => (hoveredBins === null ? null : new Set(idsIn(hoveredBins))), [hoveredBins, idsIn]);
  const edgeDigits = useMemo(() => binEdgeDigits(population.histogram), [population]);

  const focus = selection ? scans.filter((scan) => selection.has(scan.scan_id)) : scans;
  const gaps = focus.map((scan) => scan.predicted_gap);
  const stats = {
    count: focus.length,
    mean: gaps.length ? gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length : 0,
    median: median(gaps) ?? 0,
    above: gaps.length ? (gaps.filter((gap) => gap > 0).length / gaps.length) * 100 : 0,
  };

  const colorFeature = shownColor ? features.get(shownColor) : undefined;
  const colorLabel = colorFeature ? featureLabel(colorFeature, shownColor, locale) : "";
  const colorUnit = colorFeature ? unitLabel(colorFeature.unit, locale) : "";

  /** A value of the colour input as printed: with its meaning where the number stands for no measurement. */
  const colorText = (value: number, step: number | undefined) =>
    sentinelText(shownColor, value, formatValue(value, locale, step), {
      notMeasured: (text) => t("sentinel.notMeasured", { value: text }),
      notComputed: (text) => t("sentinel.notComputed", { value: text }),
    });

  const pickColor = useCallback(
    (name: string) => {
      const next = name === colorBy ? "" : name;
      setPickedColor(next);
      const url = new URL(window.location.href);
      if (next) {
        url.searchParams.set("color", next);
      } else {
        url.searchParams.delete("color");
      }
      window.history.replaceState(null, "", url);
    },
    [colorBy],
  );

  const openScan = useCallback(
    (scanId: string) => {
      const point = byId.get(scanId);
      if (point) {
        router.push(`/report/${point.client_id}?scan=${point.scan_id}`);
      }
    },
    [byId, router],
  );

  const selectOptions = useMemo(
    () =>
      FEATURE_GROUPS.map((group) => ({ group, options: meta.features.filter((feature) => feature.group === group) })).filter(
        (entry) => entry.options.length > 0,
      ),
    [meta],
  );

  return (
    <div className="container-page">
      {/* One filter row scopes every chart below it. */}
      <div className="no-print flex flex-wrap items-end gap-x-6 gap-y-4">
        <label className="block text-sm">
          <span className="eyebrow mb-1.5 block">{t("colorBy")}</span>
          <select
            value={colorBy}
            onChange={(event) => pickColor(event.target.value)}
            className="border-line-strong bg-paper text-ink h-10 w-64 max-w-full appearance-none rounded-full border px-4"
          >
            <option value="">{t("colorNone")}</option>
            {selectOptions.map((entry) => (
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
        <div>
          <span className="eyebrow mb-1.5 block">{t("sex")}</span>
          <Segmented
            label={t("sex")}
            value={sex}
            onChange={setSex}
            options={[
              { value: "all", label: t("all") },
              { value: "F", label: report("sex.F") },
              { value: "M", label: report("sex.M") },
            ]}
          />
        </div>
        <Button
          variant="outline"
          size="sm"
          aria-expanded={toolsOpen}
          aria-controls="selection-tools"
          className="ml-auto"
          onClick={() => setToolsOpen((open) => !open)}
        >
          {t("tools")}
        </Button>
      </div>

      {/* Dragging on the chart selects without these. They open by themselves once there is a selection to act on. */}
      <div
        id="selection-tools"
        role="group"
        aria-label={t("tools")}
        hidden={!toolsOpen}
        className="no-print mt-4 flex flex-wrap items-end gap-x-6 gap-y-4"
      >
        {/* A finger cannot drag a selection box, so the choice of box is for pointers that can. */}
        <div className="hidden md:block pointer-coarse:hidden">
          <span className="eyebrow mb-1.5 block">{t("selectWith")}</span>
          <Segmented
            label={t("selectWith")}
            value={mode}
            onChange={setMode}
            options={[
              { value: "brush", label: t("brush") },
              { value: "lasso", label: t("lasso") },
            ]}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Zooming needs a dragged rectangle, which touch does not have. */}
          <Button
            variant="outline"
            size="sm"
            className="pointer-coarse:hidden"
            disabled={!extent || !selection}
            onClick={() => {
              if (extent) {
                setZoom(extent);
                setExtent(null);
              }
            }}
          >
            {t("zoomIn")}
          </Button>
          <Button variant="outline" size="sm" className="pointer-coarse:hidden" disabled={!zoom} onClick={() => setZoom(null)}>
            {t("zoomReset")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!selection}
            onClick={() => {
              setSelectedIds(null);
              setExtent(null);
            }}
          >
            {t("clear")}
          </Button>
        </div>
      </div>

      <section aria-labelledby="scatter-title" className="card mt-6 p-4 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 px-1">
          <h2 id="scatter-title" className="display-sm">
            {t("scatterTitle")}
          </h2>
          <p className="text-muted text-xs">
            <span className="pointer-coarse:hidden">{t("hint")}</span>
            <span className="hidden pointer-coarse:inline">{t("hintTouch")}</span>
          </p>
        </div>

        <div className="mt-3" style={{ opacity: column.isFetching ? 0.6 : 1, transition: "opacity 200ms ease" }}>
          <Scatter
            points={points}
            xDomain={domain.x}
            yDomain={domain.y}
            mode={mode}
            selected={selection}
            highlighted={highlighted}
            onSelect={(ids, area) => {
              setSelectedIds(ids.length > 0 ? new Set(ids) : null);
              setExtent(ids.length > 0 ? area : null);
              if (ids.length > 0) {
                setToolsOpen(true);
              }
            }}
            onOpen={openScan}
            formatX={(value) => formatNumber(value, locale, 0)}
            formatY={(value) => formatSigned(value, locale, 0)}
            labels={{ title: t("scatterTitle"), description: t("scatterDescription"), xAxis: t("xAxis"), yAxis: t("yAxis") }}
            renderTooltip={(id, touch) => {
              const point = byId.get(id);
              if (!point) {
                return null;
              }
              const value = colorValues?.get(id);
              return (
                <>
                  <TooltipValue>
                    {formatSigned(point.predicted_gap, locale)} {report("yearsShort")}
                  </TooltipValue>
                  <TooltipLabel>
                    {report("client")} {clientLabel(clientNumbers.get(point.client_id) ?? 0)}
                    {point.age !== null && ` · ${report("age", { age: formatNumber(point.age, locale, 0) })}`}
                  </TooltipLabel>
                  {colorFeature && (
                    <TooltipLabel>
                      {colorLabel}:{" "}
                      {typeof value !== "number"
                        ? t("missing")
                        : // A value that stands for no measurement is not an amount of anything, so it takes no unit.
                          `${colorText(value, colorStep)} ${sentinelOf(shownColor, value) ? "" : colorUnit}`.trim()}
                    </TooltipLabel>
                  )}
                  {touch && (
                    <Link href={`/report/${point.client_id}?scan=${point.scan_id}`} className="link-quiet text-ink mt-1 inline-block py-1">
                      {t("open")}
                    </Link>
                  )}
                </>
              );
            }}
          />
        </div>

        <div className="text-muted mt-2 flex min-h-6 flex-wrap items-center gap-x-4 gap-y-2 px-1 text-xs">
          {colorScale && colorFeature ? (
            <ColorLegend
              scale={colorScale}
              title={colorUnit ? `${colorLabel} (${colorUnit})` : colorLabel}
              format={(value) => colorText(value, colorStep)}
              hasMissing={points.some((point) => point.hollow)}
              labels={{ missing: t("missing"), atMost: (value) => t("atMost", { value }), atLeast: (value) => t("atLeast", { value }) }}
            />
          ) : column.isError ? (
            <span className="text-raise">{t("colorError")}</span>
          ) : (
            <span>{t("legendDefault", { count: scans.length })}</span>
          )}
        </div>
      </section>

      <section aria-labelledby="selection-title" className="card-tint mt-4 p-6" aria-live="polite">
        <h2 id="selection-title" className="eyebrow">
          {selection ? t("selectionTitle") : t("allTitle")}
        </h2>
        <dl className="tabular mt-4 grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-4">
          <Stat label={t("stat.count")}>{stats.count}</Stat>
          <Stat label={t("stat.mean")}>{formatSigned(stats.mean, locale)}</Stat>
          <Stat label={t("stat.median")}>{formatSigned(stats.median, locale)}</Stat>
          <Stat label={t("stat.above")}>{formatNumber(stats.above, locale, 0)}%</Stat>
        </dl>
      </section>

      {/* ── Detail on request ─────────────────────────────────────────────── */}
      <div className="mt-4 grid gap-4">
        <section aria-labelledby="histogram-title">
          <Disclosure id="histogram-title" title={t("histogramTitle")}>
            <div className="mx-auto max-w-2xl pt-6">
              <Histogram
                bins={bins}
                hasSelection={selection !== null}
                onHover={setHoveredBins}
                onPick={(indices) => {
                  const ids = idsIn(indices);
                  setSelectedIds(ids.length > 0 ? new Set(ids) : null);
                  setExtent(null);
                  if (ids.length > 0) {
                    setToolsOpen(true);
                  }
                }}
                formatX={(value) => formatSigned(value, locale, 0)}
                labels={{
                  title: t("histogramTitle"),
                  description: t("histogramDescription"),
                  xAxis: t("yAxis"),
                  range: (low, high) =>
                    t("binRange", { low: formatSigned(low, locale, edgeDigits), high: formatSigned(high, locale, edgeDigits) }),
                  count: (count) => t("scans", { count }),
                  selected: (count) => t("selected", { count }),
                }}
              />
            </div>
          </Disclosure>
        </section>

        <section aria-labelledby="importance-title">
          <Disclosure id="importance-title" eyebrow={t("importance.eyebrow")} title={t("importance.title")}>
            <div className="grid gap-x-12 gap-y-8 pt-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <div>
                <p className="text-muted">{t("importance.body", { count: meta.study.n_scans })}</p>
                <p className="text-muted mt-3">{t("importance.caveat")}</p>
              </div>
              <div className="min-w-0">
                <ImportanceBars
                  rows={population.global_importance.slice(0, IMPORTANCE_ROWS).map((row) => ({
                    key: row.feature,
                    label: featureLabel(features.get(row.feature), row.feature, locale),
                    value: row.mean_abs_shap,
                  }))}
                  activeKey={colorBy || null}
                  onPick={pickColor}
                  format={(value) => formatNumber(value, locale, 2)}
                  pickLabel={(label) => t("importance.pick", { label })}
                />
                <p className="text-faint mt-3 px-2 text-xs">{t("importance.unit")}</p>
              </div>
            </div>
          </Disclosure>
        </section>

        <section aria-labelledby="table-title">
          <Disclosure id="table-title" eyebrow={t("table.eyebrow")} title={t("table.title", { count: focus.length })} bodyClassName="pb-0">
            <ScrollArea label={t("table.title", { count: focus.length })} className="pb-7">
              <table className="tabular mt-4 w-full min-w-[28rem] border-collapse text-sm">
                <thead>
                  <tr className="text-muted text-left text-xs">
                    <th scope="col" className="py-2 pr-4 font-medium">
                      {report("client")}
                    </th>
                    <th scope="col" className="py-2 pr-4 font-medium">
                      {t("table.sex")}
                    </th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">
                      {t("xAxis")}
                    </th>
                    <th scope="col" className="py-2 pr-4 text-right font-medium">
                      {t("yAxis")}
                    </th>
                    {colorFeature && (
                      <th scope="col" className="py-2 text-right font-medium">
                        {colorLabel}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {[...focus]
                    .sort((a, b) => b.predicted_gap - a.predicted_gap)
                    .map((scan) => {
                      const value = colorValues?.get(scan.scan_id);
                      return (
                        <tr key={scan.scan_id} className="border-line border-t">
                          <th scope="row" className="py-2 pr-4 text-left font-normal">
                            <Link href={`/report/${scan.client_id}?scan=${scan.scan_id}`} className="link-quiet text-ink">
                              {clientLabel(clientNumbers.get(scan.client_id) ?? 0)}
                            </Link>
                          </th>
                          <td className="py-2 pr-4">{scan.sex ? report(`sex.${scan.sex}`) : ""}</td>
                          <td className="py-2 pr-4 text-right">{scan.age !== null ? formatNumber(scan.age, locale, 0) : ""}</td>
                          <td className="py-2 pr-4 text-right">{formatSigned(scan.predicted_gap, locale, 2)}</td>
                          {colorFeature && (
                            <td className="py-2 text-right">{typeof value === "number" ? colorText(value, colorStep) : t("missing")}</td>
                          )}
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </ScrollArea>
          </Disclosure>
        </section>
      </div>
    </div>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted text-xs">{label}</dt>
      <dd className="text-ink mt-0.5 text-[1.75rem] leading-none font-light">{children}</dd>
    </div>
  );
}
