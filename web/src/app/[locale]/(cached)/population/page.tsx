import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ApiUnavailable } from "@/components/api-unavailable";
import { PageIntro } from "@/components/layout/page-intro";
import { PopulationExplorer } from "@/components/population/population-explorer";
import { loadOrOutage } from "@/lib/api/outage";
import { getClients, getMeta, getPopulation } from "@/lib/api/server";
import { RouteMessages } from "@/i18n/route-messages";

/** Rebuild from the API at most every five minutes, also after a build that could not reach it. */
export const revalidate = 300;

export async function generateMetadata({ params }: PageProps<"/[locale]/population">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "population" });
  // The counts are the API's; only the build does without them (see loadOrOutage).
  const data = await loadOrOutage(() => Promise.all([getPopulation(), getMeta()]), "cached");
  if (!data) {
    return { title: t("metaTitle") };
  }
  const [population, meta] = data;
  return {
    title: t("metaTitle"),
    description: t(meta.dataset.kind === "synthetic_demo" ? "lede" : "ledePrivate", {
      scans: population.dataset.n_scans,
      clients: population.dataset.n_clients,
    }),
  };
}

export default async function PopulationPage({ params }: PageProps<"/[locale]/population">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("population");

  // Built ahead and refreshed in the background: at run time a failure keeps the last good page.
  const data = await loadOrOutage(() => Promise.all([getPopulation(), getClients(), getMeta()]), "cached");
  if (!data) {
    return <ApiUnavailable />;
  }
  const [population, clients, meta] = data;

  return (
    <RouteMessages route="population">
      <PageIntro
        eyebrow={t("eyebrow")}
        title={t("title")}
        lede={t(meta.dataset.kind === "synthetic_demo" ? "lede" : "ledePrivate", {
          scans: population.dataset.n_scans,
          clients: population.dataset.n_clients,
        })}
      />
      <PopulationExplorer population={population} clients={clients} meta={meta} />
    </RouteMessages>
  );
}
