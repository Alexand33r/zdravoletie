import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { ApiUnavailable } from "@/components/api-unavailable";
import { PageIntro } from "@/components/layout/page-intro";
import { MethodExplorer } from "@/components/method/method-explorer";
import { Arrow, ButtonLink } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { loadOrOutage } from "@/lib/api/outage";
import { getExperiments, getMeta } from "@/lib/api/server";
import { formatNumber } from "@/lib/format";
import { percent, servedCalibration } from "@/lib/interval";
import { RouteMessages } from "@/i18n/route-messages";

/** Rebuild from the API at most every five minutes, also after a build that could not reach it. */
export const revalidate = 300;

export async function generateMetadata({ params }: PageProps<"/[locale]/method">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "method" });
  return { title: t("metaTitle"), description: t("lede") };
}

const PROTOCOL = ["data", "target", "splits", "metrics", "tests", "seed"] as const;

export default async function MethodPage({ params }: PageProps<"/[locale]/method">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("method");
  const activeLocale = await getLocale();

  // Built ahead and refreshed in the background: at run time a failure keeps the last good page.
  const data = await loadOrOutage(() => Promise.all([getExperiments(), getMeta()]), "cached");
  if (!data) {
    return <ApiUnavailable />;
  }
  const [experiments, meta] = data;
  // An API from before intervals publishes no calibration; the section is then left out.
  const ranges = servedCalibration(meta);
  const narrower = ranges?.levels.find((level) => level.nominal < ranges.served.nominal);

  return (
    <RouteMessages route="method">
      <PageIntro eyebrow={t("eyebrow")} title={t("title")} lede={t("lede")} />

      <MethodExplorer experiments={experiments} scans={meta.study.n_scans} />

      <section aria-labelledby="protocol-title" className="container-page mt-4">
        <Disclosure id="protocol-title" title={t("protocol.title")}>
          <dl className="grid gap-x-10 gap-y-5 pt-6 sm:grid-cols-2 lg:grid-cols-3">
            {PROTOCOL.map((key) => (
              <div key={key}>
                <dt className="text-ink text-sm font-medium">{t(`protocol.${key}.label`)}</dt>
                <dd className="text-muted mt-1 text-sm leading-relaxed">
                  {t(`protocol.${key}.body`, {
                    scans: meta.study.n_scans,
                    groups: meta.study.n_groups ?? 0,
                    unknown: meta.study.n_rows_without_client_id ?? 0,
                    coded: (meta.study.n_groups ?? 1) - 1,
                    splits: experiments.n_splits,
                    held: Math.round(experiments.test_size * 100),
                    sklearn: meta.model.scikit_learn_version,
                    alpha: formatNumber(experiments.alpha, activeLocale, 2),
                  })}
                </dd>
              </div>
            ))}
          </dl>
        </Disclosure>
      </section>

      {ranges && (
        <section aria-labelledby="ranges-title" className="container-page mt-4">
          <Disclosure id="ranges-title" title={t("ranges.title")}>
            <div className="text-muted max-w-3xl space-y-3 pt-6 leading-relaxed">
              <p>{t("ranges.what", { half: formatNumber(ranges.served.half_width, activeLocale) })}</p>
              <p>
                {t("ranges.measured", {
                  coverage: percent(ranges.served.coverage),
                  low: percent(ranges.served.coverage_low),
                  high: percent(ranges.served.coverage_high),
                  coded: ranges.intervals.n_coded_clients,
                  codedCoverage: percent(ranges.served.coverage_coded_clients),
                  codedLow: percent(ranges.served.coverage_coded_clients_low),
                  codedHigh: percent(ranges.served.coverage_coded_clients_high),
                })}
              </p>
              {narrower && (
                <p>
                  {t("ranges.eighty", {
                    half: formatNumber(narrower.half_width, activeLocale),
                    coverage: percent(narrower.coverage),
                    coded: percent(narrower.coverage_coded_clients),
                  })}
                </p>
              )}
              <p>
                {t("ranges.wide", {
                  scans: ranges.intervals.n_scans,
                  baseline: formatNumber(ranges.intervals.average_for_everyone_width, activeLocale),
                  width: formatNumber(ranges.served.mean_width, activeLocale),
                })}
              </p>
              <p>{t("ranges.groups", { unknown: ranges.intervals.n_unidentified_scans })}</p>
              <p className="text-sm">{t("ranges.how")}</p>
            </div>
          </Disclosure>
        </section>
      )}

      <section aria-labelledby="next-title" className="container-page mt-24">
        <div className="border-line grid gap-x-12 gap-y-6 border-t pt-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
          <h2 id="next-title" className="display-md">
            {t("next.title")}
          </h2>
          <div>
            <p className="text-muted">{t("next.body")}</p>
            <ButtonLink href="/about" variant="secondary" className="group mt-6">
              {t("next.cta")} <Arrow />
            </ButtonLink>
          </div>
        </div>
      </section>
    </RouteMessages>
  );
}
