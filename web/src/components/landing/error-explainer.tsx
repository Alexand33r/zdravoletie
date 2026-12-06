"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import { IntervalChart, type IntervalRow, type IntervalSeries } from "@/components/charts/interval-chart";
import { Arrow } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { errorAxisDomain, type ErrorStat } from "@/lib/error-stat";
import { formatNumber } from "@/lib/format";

/**
 * How the hero's typical error is measured: the model against the average for
 * everyone on one axis, then the four facts behind the number. Loaded the first
 * time the reader asks for it, so the chart costs the landing page nothing until then.
 */
export default function ErrorExplainer({ stat, titleId }: { stat: ErrorStat; titleId: string }) {
  const t = useTranslations("landing.hero.measure");
  const locale = useLocale();
  const format = (value: number) => formatNumber(value, locale, 1);
  const { mae, baseline } = stat;

  const rows: IntervalRow[] = useMemo(
    () => [
      { key: "model", label: t("model"), emphasised: true, estimates: { value: mae } },
      ...(baseline ? [{ key: "everyone", label: t("everyone"), estimates: { value: baseline.mae } }] : []),
    ],
    [t, mae, baseline],
  );
  const series: IntervalSeries[] = [{ key: "value", label: t("axis"), color: "var(--color-ink)", shape: "circle" }];
  const domain = useMemo(() => errorAxisDomain(stat), [stat]);
  const described = (key: "chartModel" | "chartEveryone", estimate: ErrorStat["mae"]) =>
    t(key, { mean: format(estimate.mean), low: format(estimate.ciLower), high: format(estimate.ciUpper) });

  return (
    <>
      <h2 id={titleId} className="display-sm">
        {t("title")}
      </h2>
      <div className="mt-4">
        <IntervalChart
          rows={rows}
          series={series}
          format={format}
          domain={domain}
          labels={{
            title: t("chartTitle"),
            description: [described("chartModel", mae), ...(baseline ? [described("chartEveryone", baseline.mae)] : [])].join(" "),
            axis: t("axis"),
            interval: (low, high) => t("interval", { low, high }),
          }}
        />
      </div>
      <div data-error-lines className="text-muted mt-3 grid gap-2 text-sm leading-relaxed">
        <p>{t("trained", { splits: stat.splits })}</p>
        <p>{t("misses", { mae: format(mae.mean) })}</p>
        {baseline && (
          <p>
            {t("baseline", {
              baseline: format(baseline.mae.mean),
              better: baseline.better,
              splits: baseline.splits,
              includesZero: baseline.includesZero,
            })}
          </p>
        )}
        {stat.range !== null && <p>{t("bound", { range: format(stat.range) })}</p>}
      </div>
      <Link
        href="/method#headline-title"
        className="text-ink hover:text-muted mt-4 inline-flex items-center gap-2 text-sm font-medium underline underline-offset-4"
      >
        {t("open")} <Arrow />
      </Link>
    </>
  );
}
