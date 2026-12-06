import { getLocale, getTranslations, setRequestLocale } from "next-intl/server";

import { ApiUnavailable } from "@/components/api-unavailable";
import { buildHelixModel, compactModel } from "@/components/landing/helix-data";
import { Hero } from "@/components/landing/hero";
import { InputList } from "@/components/landing/input-list";
import { Arrow } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import { Reveal } from "@/components/ui/reveal";
import { Link } from "@/i18n/navigation";
import { getHelixClient } from "@/lib/api/landing";
import { loadOrOutage } from "@/lib/api/outage";
import { getMeta, getPopulation } from "@/lib/api/server";
import { errorStatOf } from "@/lib/error-stat";
import { featureLabel, heroFeatures, indexFeatures } from "@/lib/features";
import { formatNumber, formatSigned } from "@/lib/format";
import { servedCalibration } from "@/lib/interval";
import { heldoutBaseline, includesZero } from "@/lib/method";
import { RouteMessages } from "@/i18n/route-messages";

/** Rebuild from the API at most every five minutes, also after a build that could not reach it. */
export const revalidate = 300;

export default async function LandingPage({ params }: PageProps<"/[locale]">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("landing");
  const activeLocale = await getLocale();

  // Built ahead and refreshed in the background: at run time a failure keeps the last good page.
  const data = await loadOrOutage(() => Promise.all([getMeta(), getPopulation()]), "cached");
  if (!data) {
    return <ApiUnavailable />;
  }
  const [meta, population] = data;
  // Separate from the fetch above: a build without it shows global importance only.
  const helixModel = buildHelixModel(population.global_importance, await getHelixClient(meta));
  const heldout = meta.heldout;
  const features = indexFeatures(meta);
  const topFive = population.global_importance.slice(0, 5);

  // A typical error, not a bound, so it carries no ±; the range that 9 in 10 scans fall in is named beside it.
  const range = servedCalibration(meta)?.served.half_width ?? 0;
  const baseline = heldoutBaseline(meta);
  const numbers = [
    {
      key: "error",
      value: formatNumber(heldout.mae.mean, activeLocale),
      unit: t("numbers.years"),
      detail: t("numbers.error.detail", {
        low: formatNumber(heldout.mae.ci_lower, activeLocale, 2),
        high: formatNumber(heldout.mae.ci_upper, activeLocale, 2),
        range: formatNumber(range, activeLocale),
      }),
    },
    // R² against the average for everyone from the training data; an API from before it was published leaves it out.
    ...(baseline
      ? [
          {
            key: "r2" as const,
            value: formatSigned(baseline.r2_vs_baseline.mean, activeLocale, 2),
            unit: "R²",
            detail: t("numbers.r2.detail", {
              better: baseline.splits_better_mae,
              splits: baseline.splits,
              includesZero: includesZero(baseline.r2_vs_baseline.ci_lower),
            }),
          },
        ]
      : []),
    {
      key: "sample",
      value: String(meta.study.n_scans),
      unit: t("numbers.scans"),
      detail: t("numbers.sample.detail", { groups: meta.study.n_groups ?? 0, unknown: meta.study.n_rows_without_client_id ?? 0 }),
    },
  ] as const;

  const paths = [
    { href: "/report", key: "report" },
    { href: "/method", key: "method" },
    { href: "/population", key: "population" },
  ] as const;

  return (
    <RouteMessages route="home">
      <Hero
        catalogue={heroFeatures(meta, activeLocale)}
        errorStat={errorStatOf(meta)}
        scans={meta.study.n_scans}
        model={compactModel(helixModel)}
      />

      {/* ── Detail on request: the limits, then the five inputs ───────────── */}
      <div className="container-page grid gap-4 py-16 md:py-20">
        <section aria-labelledby="numbers-title">
          <Disclosure id="numbers-title" eyebrow={t("numbers.eyebrow")} title={t("numbers.title")}>
            <div className="grid gap-x-10 gap-y-10 pt-8 md:grid-cols-3">
              {numbers.map((item) => (
                <div key={item.key} className="border-line-strong border-t pt-5">
                  <p className="tabular text-ink text-[clamp(2.5rem,5vw,3.75rem)] leading-none font-light tracking-tight">
                    {item.value}
                    <span className="text-muted ml-2 text-lg">{item.unit}</span>
                  </p>
                  <h3 className="display-sm mt-4">{t(`numbers.${item.key}.title`)}</h3>
                  <p className="text-muted mt-2">{item.detail}</p>
                </div>
              ))}
            </div>
          </Disclosure>
        </section>

        <section aria-labelledby="top-title">
          <Disclosure id="top-title" title={t("top.title")}>
            <p className="text-muted pt-5 text-sm">{t("top.note", { scans: meta.study.n_scans })}</p>
            <ol className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-5">
              {topFive.map((entry, index) => (
                <li key={entry.feature}>
                  <Link
                    href={`/population?color=${entry.feature}`}
                    className="group hover:bg-keylime/60 block rounded-[14px] px-3 py-3 transition-colors duration-200"
                  >
                    <span className="tabular flex items-baseline justify-between gap-3 text-sm">
                      <span className="text-muted">{String(index + 1).padStart(2, "0")}</span>
                      <span className="text-ink font-medium">{formatNumber(entry.mean_abs_shap, activeLocale, 2)}</span>
                    </span>
                    <span className="text-text mt-1 block text-[0.9375rem]">
                      {featureLabel(features.get(entry.feature), entry.feature, activeLocale)}
                    </span>
                    <span className="bg-line mt-2.5 block h-1 rounded-full">
                      <span
                        className="bg-ink block h-full rounded-full"
                        style={{ width: `${(entry.mean_abs_shap / (topFive[0]?.mean_abs_shap ?? 1)) * 100}%` }}
                      />
                    </span>
                  </Link>
                </li>
              ))}
            </ol>
            <InputList model={helixModel} features={features} locale={activeLocale} scans={meta.study.n_scans} />
          </Disclosure>
        </section>
      </div>

      {/* ── Where to go next ──────────────────────────────────────────────── */}
      <section aria-labelledby="paths-title" className="container-page pb-16 md:pb-24">
        <h2 id="paths-title" className="sr-only">
          {t("paths.title")}
        </h2>
        <ul className="border-line bg-line grid gap-px overflow-hidden rounded-[14px] border md:grid-cols-3">
          {paths.map((path, index) => (
            <Reveal as="li" key={path.key} delay={index * 0.06} className="bg-paper">
              <Link href={path.href} className="group hover:bg-keylime/50 flex h-full flex-col p-7 transition-colors duration-300 md:p-9">
                <p className="tabular eyebrow">{String(index + 1).padStart(2, "0")}</p>
                <h3 className="display-md mt-8">{t(`paths.${path.key}.title`)}</h3>
                <p className="text-muted mt-3">{t(`paths.${path.key}.body`)}</p>
                <span className="text-ink mt-auto inline-flex items-center gap-2 pt-8 text-sm font-medium">
                  {t(`paths.${path.key}.cta`)} <Arrow />
                </span>
              </Link>
            </Reveal>
          ))}
        </ul>
      </section>
    </RouteMessages>
  );
}
