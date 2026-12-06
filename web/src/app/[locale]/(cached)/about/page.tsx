import type { Metadata } from "next";
import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { Explainer } from "@/components/about/explainer";
import { ApiUnavailable } from "@/components/api-unavailable";
import { PageIntro } from "@/components/layout/page-intro";
import { Arrow, ButtonLink } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { loadOrOutage } from "@/lib/api/outage";
import { getMeta } from "@/lib/api/server";
import { formatNumber, formatSigned } from "@/lib/format";
import { servedCalibration } from "@/lib/interval";
import { heldoutBaseline, includesZero } from "@/lib/method";
import { RouteMessages } from "@/i18n/route-messages";

/** Rebuild from the API at most every five minutes, also after a build that could not reach it. */
export const revalidate = 300;

export async function generateMetadata({ params }: PageProps<"/[locale]/about">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "about" });
  return { title: t("metaTitle"), description: t("lede") };
}

/** What a reader has to know before trusting a number here. The rest are one click away. */
const ALL_FIRST_LIMITS = ["copy", "generalise", "advice"] as const;
const MORE_LIMITS = ["error", "sample", "circular", "encoding", "insample"] as const;

export default async function AboutPage({ params }: PageProps<"/[locale]/about">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("about");
  const activeLocale = await getLocale();

  // Built ahead and refreshed in the background: at run time a failure keeps the last good page.
  const meta = await loadOrOutage(getMeta, "cached");
  if (!meta) {
    return <ApiUnavailable />;
  }

  // R² against the average for everyone from the training data. An API from before it was published sends none,
  // and the limit built on it is then left out.
  const baseline = heldoutBaseline(meta);
  const FIRST_LIMITS = ALL_FIRST_LIMITS.filter((key) => key !== "generalise" || baseline);
  const values = {
    mae: formatNumber(meta.heldout.mae.mean, activeLocale, 2),
    maeLow: formatNumber(meta.heldout.mae.ci_lower, activeLocale, 2),
    maeHigh: formatNumber(meta.heldout.mae.ci_upper, activeLocale, 2),
    range: formatNumber(servedCalibration(meta)?.served.half_width ?? 0, activeLocale),
    r2: formatSigned(baseline?.r2_vs_baseline.mean ?? 0, activeLocale, 2),
    r2Low: formatSigned(baseline?.r2_vs_baseline.ci_lower ?? 0, activeLocale, 2),
    r2High: formatSigned(baseline?.r2_vs_baseline.ci_upper ?? 0, activeLocale, 2),
    includesZero: includesZero(baseline?.r2_vs_baseline.ci_lower ?? 0),
    better: baseline?.splits_better_mae ?? 0,
    hard: baseline?.unidentified_test_splits ?? 0,
    scans: meta.study.n_scans,
    groups: meta.study.n_groups ?? 0,
    unknown: meta.study.n_rows_without_client_id ?? 0,
    splits: meta.heldout.n_splits,
  };

  return (
    <RouteMessages route="about">
      <PageIntro eyebrow={t("eyebrow")} title={t("title")} lede={t("lede")} />

      <Explainer meta={meta} />

      {/* The limits are plain text on a plain background. Three are on the page and the rest open in place. */}
      <section aria-labelledby="limits-title" className="bg-keylime mt-16 py-20">
        <div className="container-page">
          <p className="eyebrow">{t("limits.eyebrow")}</p>
          <h2 id="limits-title" className="display-lg mt-3 max-w-3xl">
            {t("limits.title")}
          </h2>
          <ol className="mt-12 grid gap-x-12 gap-y-10 md:grid-cols-3">
            {FIRST_LIMITS.map((key, index) => (
              <li key={key} id={`limit-${key}`} className="border-sage border-t pt-5">
                <p className="tabular eyebrow">{String(index + 1).padStart(2, "0")}</p>
                <h3 className="display-sm mt-2">{t(`limits.${key}.title`, values)}</h3>
                <p className="text-text mt-3 text-[0.9375rem] leading-relaxed">{t(`limits.${key}.body`, values)}</p>
              </li>
            ))}
          </ol>
          <Disclosure
            id="all-limits-title"
            level={3}
            title={t("limits.all", { count: FIRST_LIMITS.length + MORE_LIMITS.length })}
            className="mt-12"
          >
            <ol start={FIRST_LIMITS.length + 1} className="grid gap-x-12 gap-y-10 pt-7 md:grid-cols-2">
              {MORE_LIMITS.map((key, index) => (
                <li key={key} id={`limit-${key}`} className="border-line-strong border-t pt-5">
                  <p className="tabular eyebrow">{String(FIRST_LIMITS.length + index + 1).padStart(2, "0")}</p>
                  <h4 className="display-sm mt-2">{t(`limits.${key}.title`, values)}</h4>
                  <p className="text-text mt-3 text-[0.9375rem] leading-relaxed">{t(`limits.${key}.body`, values)}</p>
                </li>
              ))}
            </ol>
          </Disclosure>
        </div>
      </section>

      <section aria-labelledby="data-title" className="container-page mt-20 grid gap-x-12 gap-y-10 lg:grid-cols-2">
        <div>
          <p className="eyebrow">{t("data.eyebrow")}</p>
          <h2 id="data-title" className="display-md mt-2">
            {t("data.title")}
          </h2>
          <p className="text-muted mt-4">{t("data.body")}</p>
        </div>
        <div>
          <p className="eyebrow">{t("origin.eyebrow")}</p>
          <h2 className="display-md mt-2">{t("origin.title")}</h2>
          <p className="text-muted mt-4">{t("origin.body")}</p>
          <ButtonLink href="/method" variant="secondary" className="group mt-6">
            {t("origin.cta")} <Arrow />
          </ButtonLink>
        </div>
      </section>
    </RouteMessages>
  );
}
