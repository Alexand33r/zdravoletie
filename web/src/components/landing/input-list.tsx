import { getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import type { FeatureIndex } from "@/lib/features";
import { featureLabel, unitLabel } from "@/lib/features";
import { clientLabel, formatNumber, formatSigned, formatValue } from "@/lib/format";

import type { HelixModel } from "./helix-data";

type InputListProps = {
  model: HelixModel;
  features: FeatureIndex;
  locale: string;
  scans: number;
};

/**
 * Every input the helix draws, ranked, as text. It is what a screen reader gets
 * in place of the canvas, and what stays when there is no canvas at all. A plain
 * `<details>` so it works before hydration; a link to `#all-inputs` opens it.
 */
export async function InputList({ model, features, locale, scans }: InputListProps) {
  const t = await getTranslations("landing.list");
  const client = model.client;
  const name = client ? clientLabel(client.number) : "";
  const columns = client ? "grid-cols-[2rem_1fr_auto] sm:grid-cols-[2rem_1fr_6rem_8rem_6rem]" : "grid-cols-[2rem_1fr_auto]";

  return (
    <details id="all-inputs" className="group/list border-line mt-6 border-t pt-4">
      <summary className="text-ink hover:bg-keylime/60 inline-flex cursor-pointer list-none items-center gap-2 rounded-full px-3 py-2 text-sm font-medium transition-colors duration-200 [&::-webkit-details-marker]:hidden">
        <span aria-hidden="true" className="transition-transform duration-300 group-open/list:rotate-90">
          <svg viewBox="0 0 16 16" width="12" height="12">
            <path d="M6 3l5 5-5 5" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
        {t("summary")}
      </summary>

      <div className="max-w-3xl px-3 pt-3">
        <p className="text-muted text-sm">{t("note", { count: model.data.length, scans })}</p>
        {client && (
          <p className="text-muted mt-2 text-sm">
            {t("client", { client: name })}{" "}
            <Link href={`/report/${client.clientId}`} className="link-quiet text-ink font-medium">
              {t("open", { client: name })}
            </Link>
          </p>
        )}

        {/* Column names for sighted readers; each figure below carries its own for a screen reader. */}
        <div aria-hidden="true" className={`text-faint mt-5 grid items-end gap-x-4 pb-2 text-xs ${columns}`}>
          <span />
          <span />
          <span className="text-right">
            {t("importance")}
            {/* On a phone the client's figures sit on a second line, so both names stack here. */}
            {client && <span className="block sm:hidden">{t("contribution", { client: name })}</span>}
          </span>
          {client && <span className="text-right max-sm:hidden">{t("value")}</span>}
          {client && <span className="text-right max-sm:hidden">{t("contribution", { client: name })}</span>}
        </div>

        {/* Row layout is set once on the list rather than on each of the 88 rows, which keeps the markup small. */}
        <ol
          role="list"
          className={`border-line [&>li]:border-line border-t text-sm [&>li]:grid [&>li]:grid-cols-[2rem_1fr_auto] [&>li]:items-baseline [&>li]:gap-x-4 [&>li]:border-b [&>li]:py-2 [&>li>span]:whitespace-nowrap ${client ? "sm:[&>li]:grid-cols-[2rem_1fr_6rem_8rem_6rem]" : ""}`}
        >
          {model.data.map((datum) => {
            const feature = features.get(datum.feature);
            const unit = unitLabel(feature?.unit ?? "", locale);
            return (
              <li key={datum.feature}>
                <span className="tabular text-faint">{String(datum.rank + 1).padStart(2, "0")}</span>
                <span className="text-text min-w-0 !whitespace-normal">{featureLabel(feature, datum.feature, locale)}</span>
                <span className="tabular text-ink text-right">
                  <span className="sr-only">{t("srImportance")} </span>
                  {formatNumber(datum.importance, locale, 2)}
                </span>
                {client && datum.contribution !== null && (
                  <>
                    <span className="tabular text-muted max-sm:col-start-2 sm:text-right">
                      <span className="sr-only">{t("srValue", { client: name })} </span>
                      {datum.value === null ? "–" : formatValue(datum.value, locale, feature?.range?.step)}
                      {datum.value !== null && unit && ` ${unit}`}
                    </span>
                    <span className="tabular text-ink text-right">
                      <span className="sr-only">{t("srContribution", { client: name })} </span>
                      {formatSigned(datum.contribution, locale, 2)}
                    </span>
                  </>
                )}
              </li>
            );
          })}
        </ol>
        <p className="text-faint mt-3 text-xs">{t("unit")}</p>
      </div>
    </details>
  );
}
