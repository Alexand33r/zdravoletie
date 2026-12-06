"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo } from "react";

import type { Attribution } from "@/lib/api/types";
import { FEATURE_GROUPS, featureLabel, featureNote, unitLabel, type FeatureIndex } from "@/lib/features";
import { formatSigned, formatValue } from "@/lib/format";
import { ScrollArea } from "@/components/ui/scroll-area";

type InputsTableProps = {
  attributions: readonly Attribution[];
  features: FeatureIndex;
};

/** Every model input with its value and contribution: the table twin of the waterfall. */
export function InputsTable({ attributions, features }: InputsTableProps) {
  const t = useTranslations("report.inputs");
  const groups = useTranslations("groups");
  const locale = useLocale();

  const grouped = useMemo(
    () =>
      FEATURE_GROUPS.map((group) => ({
        group,
        rows: attributions
          .filter((attribution) => features.get(attribution.feature)?.group === group)
          .sort((a, b) => Math.abs(b.shap) - Math.abs(a.shap)),
      })).filter((entry) => entry.rows.length > 0),
    [attributions, features],
  );

  return (
    <ScrollArea label={t("caption")}>
      <table className="w-full min-w-[34rem] border-collapse text-sm">
        <caption className="sr-only">{t("caption")}</caption>
        <thead>
          <tr className="text-muted text-left text-xs">
            <th scope="col" className="py-2 pr-4 font-medium">
              {t("input")}
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">
              {t("value")}
            </th>
            <th scope="col" className="py-2 pr-4 text-right font-medium">
              {t("contribution")}
            </th>
            <th scope="col" className="py-2 font-medium">
              {t("remarks")}
            </th>
          </tr>
        </thead>
        {grouped.map(({ group, rows }) => (
          <tbody key={group}>
            <tr>
              <th scope="colgroup" colSpan={4} className="eyebrow border-line border-t pt-5 pb-2 text-left">
                {groups(group)}
              </th>
            </tr>
            {rows.map((row) => {
              const feature = features.get(row.feature);
              const unit = unitLabel(feature?.unit ?? "", locale);
              const note = featureNote(feature, locale);
              return (
                <tr key={row.feature} className="border-line border-t align-baseline">
                  <th scope="row" className="text-text py-2 pr-4 text-left font-normal">
                    {featureLabel(feature, row.feature, locale)}
                  </th>
                  <td className="tabular py-2 pr-4 text-right whitespace-nowrap">
                    {formatValue(row.value, locale, feature?.range?.step)}
                    {unit && <span className="text-muted ml-1">{unit}</span>}
                  </td>
                  <td className="tabular py-2 pr-4 text-right whitespace-nowrap">{formatSigned(row.shap, locale, 3)}</td>
                  <td className="text-muted py-2 text-xs">
                    {row.imputed && <span className="bg-line mr-2 rounded-full px-2 py-0.5">{t("imputed")}</span>}
                    {note}
                  </td>
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
    </ScrollArea>
  );
}
