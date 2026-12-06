"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";

import { FoldStrip, type StripBaseline, type StripRow } from "@/components/charts/fold-strip";
import { IntervalChart, type IntervalRow, type IntervalSeries } from "@/components/charts/interval-chart";
import { Disclosure } from "@/components/ui/disclosure";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Segmented } from "@/components/ui/segmented";
import type { Experiments, ExperimentScoreRow, SignificanceRow } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { formatNumber, formatSigned } from "@/lib/format";
import { baselineFor, estimateOf, estimatesByModel, includesZero, type Estimate, type Metric } from "@/lib/method";

import { SummaryTable } from "./summary-table";

const MODEL_ORDER = ["RandomForest", "HistGradientBoosting", "GradientBoosting", "Ridge", "SVR"] as const;
type Model = (typeof MODEL_ORDER)[number];

function isModel(name: string): name is Model {
  return (MODEL_ORDER as readonly string[]).includes(name);
}

const REGIMES = ["RealOnly", "RealPlusSynth", "SynthOnly"] as const;
const GROUPS = ["G1_AnthroMetabolic", "G2_+Bioimpedance", "G3_+PosturalRisk", "G4_+JointAngles"] as const;
const THESIS_BEST = "HistGradientBoosting";

/** Inside an opened experiment: the reading on one side, its chart on the other. */
const SPLIT = "grid gap-x-12 gap-y-8 pt-7 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]";
const TABLE = "border-line mt-8 border-t pt-6";

function scoreOf(row: ExperimentScoreRow, metric: Metric): number {
  return metric === "MAE" ? row.mae : metric === "RMSE" ? row.rmse : row.r2;
}

function pairKey(a: string, b: string): string {
  return [a, b].sort().join("|");
}

export function MethodExplorer({
  experiments,
  scans,
}: {
  experiments: Experiments;
  /** Number of study scans, from the model metadata. */
  scans: number;
}) {
  const t = useTranslations("method");
  const locale = useLocale();
  const [metric, setMetric] = useState<Metric>("MAE");

  const digits = 2;
  const format = (value: number) => formatNumber(value, locale, digits);
  const smallest = formatNumber(0.001, locale, 3);
  const formatP = (value: number) => (value < 0.001 ? `<${smallest}` : formatNumber(value, locale, 3));
  /** "= 0.003" or "< 0.001", for use after a "p". */
  const comparedP = (value: number) => (value < 0.001 ? `< ${smallest}` : `= ${formatNumber(value, locale, 3)}`);
  /** A name the API sends that this page has no translation for is shown as it came. */
  const modelName = (name: string) => (isModel(name) ? t(`models.${name}`) : name);
  // The threshold comes with the data. It is printed with as many decimals as it has, at least two.
  const alpha = formatNumber(experiments.alpha, locale, Math.min(4, Math.max(2, (String(experiments.alpha).split(".")[1] ?? "").length)));
  const metricLabel = t(`metric.${metric}`);
  const comparison = experiments.model_comparison;
  const deployed = experiments.deployed_model;

  const stripRows: StripRow[] = useMemo(
    () =>
      MODEL_ORDER.map((model) => {
        const summary = estimateOf(comparison.summary, metric, (row) => row.model === model);
        return {
          key: model,
          label: t(`models.${model}`),
          tag: model === deployed ? t("tags.served") : model === THESIS_BEST ? t("tags.thesis") : undefined,
          emphasised: model === deployed,
          mean: summary?.mean ?? 0,
          ciLower: summary?.ciLower ?? 0,
          ciUpper: summary?.ciUpper ?? 0,
          values: comparison.scores
            .filter((row) => row.model === model)
            .map((row) => ({ split: row.split, value: scoreOf(row, metric), nTest: row.n_test })),
        };
      }),
    [comparison, metric, deployed, t],
  );

  const facts = useMemo(() => {
    const means = stripRows.map((row) => row.mean);
    const served = stripRows.find((row) => row.key === deployed);
    const servedValues = served?.values.map((entry) => entry.value) ?? [0];
    return {
      spread: Math.max(...means) - Math.min(...means),
      low: Math.min(...servedValues),
      high: Math.max(...servedValues),
    };
  }, [stripRows, deployed]);

  // The average for everyone, from each split's training part. An API from before it was published sends none.
  const baseline = useMemo(() => baselineFor(comparison.baseline, metric, deployed), [comparison, metric, deployed]);
  const baselineLabel = t("exp1.baseline");
  const stripBaseline: StripBaseline | undefined = baseline
    ? { mean: baseline.estimate.mean, bySplit: baseline.bySplit, label: baselineLabel }
    : undefined;

  const significance = useMemo(() => {
    const map = new Map<string, SignificanceRow>();
    for (const row of comparison.significance) {
      if (row.metric === metric) {
        map.set(pairKey(row.a, row.b), row);
      }
    }
    return map;
  }, [comparison, metric]);
  const significantPairs = [...significance.values()].filter((row) => row.significant);
  const servedVsThesisMae = comparison.significance.find(
    (row) => row.metric === "MAE" && pairKey(row.a, row.b) === pairKey(deployed, THESIS_BEST),
  );
  const mae = (model: string) => comparison.summary.find((row) => row.metric === "MAE" && row.model === model)?.mean ?? 0;

  const regimeSeries: IntervalSeries[] = [
    { key: "RealOnly", label: t("regimes.RealOnly"), color: "var(--color-ink)", shape: "circle" },
    { key: "RealPlusSynth", label: t("regimes.RealPlusSynth"), color: "var(--color-lower)", shape: "square" },
    { key: "SynthOnly", label: t("regimes.SynthOnly"), color: "var(--color-raise)", shape: "diamond" },
  ];
  const regimeRows: IntervalRow[] = MODEL_ORDER.map((model) => ({
    key: model,
    label: t(`models.${model}`),
    emphasised: model === deployed,
    estimates: Object.fromEntries(
      REGIMES.map((regime) => [
        regime,
        estimateOf(experiments.synthetic_ablation.summary, metric, (row) => row.model === model && row.regime === regime),
      ]),
    ),
  }));
  const regimeFindings = experiments.synthetic_ablation.significance.filter((row) => row.metric === metric && row.significant);
  const regimeTests = experiments.synthetic_ablation.significance.filter((row) => row.metric === metric).length;

  const groupSeries: IntervalSeries[] = [{ key: "value", label: metricLabel, color: "var(--color-ink)", shape: "circle" }];
  const groupRows: IntervalRow[] = GROUPS.map((group) => {
    const count = experiments.feature_ablation.summary.find((row) => row.group === group)?.n_features ?? 0;
    return {
      key: group,
      label: t(`groups.${group}`),
      sublabel: t("inputs", { count }),
      estimates: { value: estimateOf(experiments.feature_ablation.summary, metric, (row) => row.group === group) },
    };
  });
  const groupSignificant = experiments.feature_ablation.significance.filter((row) => row.metric === metric && row.significant).length;

  const intervalLabel = (low: string, high: string) => t("interval", { low, high });
  const cell = (estimate: Estimate) =>
    t("table.cell", { mean: format(estimate.mean), low: format(estimate.ciLower), high: format(estimate.ciUpper) });
  const tableNote = t("table.note");

  // The answer at the top of the page is always the error in years, whatever metric the experiments below show.
  const headlineRows: IntervalRow[] = estimatesByModel(comparison.summary, "MAE", MODEL_ORDER).map(({ model, estimate }) => ({
    key: model,
    label: t(`models.${model}`),
    sublabel: model === deployed ? t("tags.served") : model === THESIS_BEST ? t("tags.thesis") : undefined,
    emphasised: model === deployed,
    estimates: { value: estimate },
  }));
  const headlineSeries: IntervalSeries[] = [{ key: "value", label: t("metric.MAE"), color: "var(--color-ink)", shape: "circle" }];

  return (
    <div className="container-page">
      {/* ── The answer: error per model ──────────────────────────────────── */}
      <section aria-labelledby="headline-title" className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
        <div className="min-w-0">
          <h2 id="headline-title" className="display-md">
            {t("headline.title")}
          </h2>
          <p className="bg-keylime text-ink mt-6 rounded-[14px] px-5 py-4 text-sm leading-relaxed">
            {t("exp1.served", {
              served: formatNumber(mae(deployed), locale, 2),
              thesis: formatNumber(mae(THESIS_BEST), locale, 2),
              difference: formatNumber(Math.abs(mae(deployed) - mae(THESIS_BEST)), locale, 2),
              p: servedVsThesisMae ? comparedP(servedVsThesisMae.p_adjusted) : "",
              significant: String(servedVsThesisMae?.significant ?? false),
            })}
          </p>
        </div>
        <div className="card min-w-0 p-4 sm:p-6">
          <IntervalChart
            rows={headlineRows}
            series={headlineSeries}
            format={(value) => formatNumber(value, locale, 2)}
            labels={{
              title: t("headline.chartTitle"),
              description: t("headline.chartDescription"),
              axis: t("axis.MAE"),
              interval: intervalLabel,
            }}
          />
        </div>
      </section>

      <div className="bg-paper border-line sticky top-16 z-30 -mx-2 mt-14 flex flex-wrap items-center gap-3 border-b px-2 py-3">
        <span className="eyebrow">{t("metricLabel")}</span>
        <Segmented
          label={t("metricLabel")}
          value={metric}
          onChange={setMetric}
          size="sm"
          options={[
            { value: "MAE", label: "MAE" },
            { value: "RMSE", label: "RMSE" },
            { value: "R2", label: "R²" },
          ]}
        />
        <span className="text-muted text-sm">{t(`metricHelp.${metric}`)}</span>
      </div>

      {/* Each experiment is its finding. The chart and the table behind it open on request. */}
      <div className="mt-4 grid gap-4">
        {/* ── Experiment 1 ───────────────────────────────────────────────── */}
        <section aria-labelledby="exp1-title">
          <Disclosure id="exp1-title" eyebrow={t("exp1.eyebrow")} title={t("exp1.title")} action={t("showData")}>
            <div className={SPLIT}>
              <div className="min-w-0">
                <p className="text-muted">
                  {t(metric === "R2" ? "exp1.bodyR2" : "exp1.body", {
                    spread: format(facts.spread),
                    low: format(facts.low),
                    high: format(facts.high),
                    model: modelName(deployed),
                  })}
                </p>
                {baseline && (
                  <p className="text-muted mt-3">
                    {metric === "R2" && baseline.r2
                      ? t("exp1.baselineR2", {
                          model: modelName(deployed),
                          r2: formatSigned(baseline.r2.mean, locale, 2),
                          low: formatSigned(baseline.r2.ciLower, locale, 2),
                          high: formatSigned(baseline.r2.ciUpper, locale, 2),
                          includesZero: includesZero(baseline.r2.ciLower),
                          hard: baseline.unidentified,
                        })
                      : t("exp1.baselineError", {
                          model: modelName(deployed),
                          metric: metricLabel,
                          baseline: format(baseline.estimate.mean),
                          better: baseline.better ?? 0,
                          splits: baseline.splits,
                          hard: baseline.unidentified,
                        })}
                  </p>
                )}
                <p className="text-muted mt-3">{t("exp1.hover")}</p>
              </div>
              <div className="min-w-0">
                <FoldStrip
                  rows={stripRows}
                  reference={metric === "R2" ? { value: 0, label: t("exp1.zero") } : undefined}
                  baseline={stripBaseline}
                  format={format}
                  labels={{
                    title: t("exp1.chartTitle", { metric: metricLabel }),
                    description: baseline
                      ? `${t("exp1.chartDescription")} ${t("exp1.chartBaseline", { baseline: format(baseline.estimate.mean) })}`
                      : t("exp1.chartDescription"),
                    axis: t(`axis.${metric}`),
                    split: (split, nTest) => t("split", { split, count: nTest }),
                    mean: t("mean"),
                    legendFold: t("legend.fold"),
                    legendMean: t("legend.mean"),
                  }}
                />
              </div>
            </div>
            <div className={TABLE}>
              <SummaryTable
                caption={t("table.caption", { title: t("exp1.tableTitle", { metric: metricLabel }) })}
                rowHeader={t("table.model")}
                columns={[metricLabel]}
                rows={[
                  ...stripRows.map((row) => ({
                    key: row.key,
                    label: row.label,
                    sublabel: row.tag,
                    emphasised: row.emphasised,
                    estimates: [{ mean: row.mean, ciLower: row.ciLower, ciUpper: row.ciUpper }],
                  })),
                  ...(baseline ? [{ key: "baseline", label: baselineLabel, estimates: [baseline.estimate] }] : []),
                ]}
                cell={cell}
                note={tableNote}
              />
            </div>

            <div className={cn(SPLIT, "border-line mt-8 border-t")}>
              <div className="min-w-0">
                <p className="eyebrow">{t("sig.eyebrow")}</p>
                <h3 id="sig-title" className="display-sm mt-2">
                  {significantPairs.length === 0 ? t("sig.titleNone") : t("sig.titleSome", { count: significantPairs.length })}
                </h3>
                <p className="text-muted mt-4">{t("sig.body", { metric: metricLabel, alpha })}</p>
                {significantPairs.length > 0 && (
                  <ul className="text-text mt-3 space-y-1.5 text-sm">
                    {significantPairs.map((row) => (
                      <li key={pairKey(row.a, row.b)} className="flex gap-3">
                        <span aria-hidden="true" className="bg-ink mt-[0.6em] size-1 shrink-0 rounded-full" />
                        <span>{t("sig.pair", { a: modelName(row.a), b: modelName(row.b), p: comparedP(row.p_adjusted) })}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-muted mt-3">{t(significantPairs.length === 0 ? "sig.noteNone" : "sig.noteSome")}</p>
              </div>
              <div className="min-w-0">
                <ScrollArea label={t("sig.caption", { metric: metricLabel })}>
                  <table className="tabular w-full min-w-[26rem] border-separate border-spacing-1 text-sm">
                    <caption className="sr-only">{t("sig.caption", { metric: metricLabel })}</caption>
                    <thead>
                      <tr>
                        <td />
                        {MODEL_ORDER.slice(0, -1).map((model) => (
                          <th
                            key={model}
                            scope="col"
                            className="text-muted pb-1 text-center align-bottom text-xs leading-tight font-medium"
                          >
                            <abbr title={t(`models.${model}`)} className="no-underline">
                              {t(`modelsShort.${model}`)}
                            </abbr>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {MODEL_ORDER.slice(1).map((rowModel, rowIndex) => (
                        <tr key={rowModel}>
                          <th scope="row" className="text-muted pr-3 text-right text-xs font-medium whitespace-nowrap">
                            {t(`models.${rowModel}`)}
                          </th>
                          {MODEL_ORDER.slice(0, -1).map((columnModel, columnIndex) => {
                            if (columnIndex > rowIndex) {
                              return <td key={columnModel} />;
                            }
                            const cell = significance.get(pairKey(rowModel, columnModel));
                            return (
                              <td
                                key={columnModel}
                                title={
                                  cell
                                    ? t("sig.cell", {
                                        raw: formatP(cell.p_raw),
                                        adjusted: formatP(cell.p_adjusted),
                                        thesis: formatP(cell.thesis_p_adjusted),
                                      })
                                    : undefined
                                }
                                className={cn(
                                  "h-12 rounded-lg text-center",
                                  cell?.significant ? "bg-ink text-paper font-semibold" : "text-text bg-[#ecebe6]",
                                )}
                              >
                                {cell ? formatP(cell.p_adjusted) : ""}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="text-muted mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden="true" className="inline-block size-3 rounded bg-[#ecebe6]" /> {t("sig.legendNo")}
                    </span>
                    <span className="inline-flex items-center gap-2">
                      <span aria-hidden="true" className="bg-ink inline-block size-3 rounded" /> {t("sig.legendYes")}
                    </span>
                  </p>
                </ScrollArea>
              </div>
            </div>
          </Disclosure>
        </section>

        {/* ── Experiment 2 ───────────────────────────────────────────────── */}
        <section aria-labelledby="exp2-title">
          <Disclosure id="exp2-title" eyebrow={t("exp2.eyebrow")} title={t("exp2.title")} action={t("showData")}>
            <div className={SPLIT}>
              <div className="min-w-0">
                <p className="text-muted">{t("exp2.body")}</p>
                <p className="text-muted mt-3">
                  {t("exp2.findings", { count: regimeFindings.length, total: regimeTests, metric: metricLabel })}
                </p>
                {regimeFindings.length > 0 && (
                  <ul className="text-text mt-3 space-y-1.5 text-sm">
                    {regimeFindings.map((row) => (
                      <li key={`${row.model}-${row.a}-${row.b}`} className="flex gap-3">
                        <span aria-hidden="true" className="bg-ink mt-[0.6em] size-1 shrink-0 rounded-full" />
                        <span>
                          {modelName(row.model ?? "")}: {t(`regimes.${row.a}`)} / {t(`regimes.${row.b}`)}, p {comparedP(row.p_adjusted)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="bg-keylime text-ink mt-6 rounded-[14px] px-5 py-4 text-sm leading-relaxed">
                  <strong className="font-semibold">{t("exp2.caveatTitle")}</strong> {t("exp2.caveat", { scans })}
                </p>
              </div>
              <div className="min-w-0">
                <IntervalChart
                  rows={regimeRows}
                  series={regimeSeries}
                  format={format}
                  labels={{
                    title: t("exp2.chartTitle", { metric: metricLabel }),
                    description: t("exp2.chartDescription"),
                    axis: t(`axis.${metric}`),
                    interval: intervalLabel,
                  }}
                />
              </div>
            </div>
            <div className={TABLE}>
              <SummaryTable
                caption={t("table.caption", { title: t("exp2.chartTitle", { metric: metricLabel }) })}
                rowHeader={t("table.model")}
                columns={regimeSeries.map((series) => series.label)}
                rows={regimeRows.map((row) => ({
                  key: row.key,
                  label: row.label,
                  emphasised: row.emphasised,
                  estimates: REGIMES.map((regime) => row.estimates[regime]),
                }))}
                cell={cell}
                note={tableNote}
              />
            </div>
          </Disclosure>
        </section>

        {/* ── Experiment 3 ───────────────────────────────────────────────── */}
        <section aria-labelledby="exp3-title">
          <Disclosure id="exp3-title" eyebrow={t("exp3.eyebrow")} title={t("exp3.title")} action={t("showData")}>
            <div className={SPLIT}>
              <div className="min-w-0">
                <p className="text-muted">{t("exp3.body", { model: modelName(THESIS_BEST) })}</p>
                <p className="text-muted mt-3">{t("exp3.findings", { count: groupSignificant })}</p>
              </div>
              <div className="min-w-0">
                <IntervalChart
                  rows={groupRows}
                  series={groupSeries}
                  format={format}
                  labels={{
                    title: t("exp3.chartTitle", { metric: metricLabel }),
                    description: t("exp3.chartDescription"),
                    axis: t(`axis.${metric}`),
                    interval: intervalLabel,
                  }}
                />
              </div>
            </div>
            <div className={TABLE}>
              <SummaryTable
                caption={t("table.caption", { title: t("exp3.chartTitle", { metric: metricLabel }) })}
                rowHeader={t("table.group")}
                columns={[metricLabel]}
                rows={groupRows.map((row) => ({
                  key: row.key,
                  label: row.label,
                  sublabel: row.sublabel,
                  estimates: [row.estimates.value],
                }))}
                cell={cell}
                note={tableNote}
              />
            </div>
          </Disclosure>
        </section>
      </div>
    </div>
  );
}
