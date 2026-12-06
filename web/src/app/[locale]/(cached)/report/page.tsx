import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ApiUnavailable } from "@/components/api-unavailable";
import { PageIntro } from "@/components/layout/page-intro";
import { ClientGrid } from "@/components/report/client-grid";
import { loadOrOutage } from "@/lib/api/outage";
import { getClients, getMeta } from "@/lib/api/server";
import { RouteMessages } from "@/i18n/route-messages";

/** Rebuild from the API at most every five minutes, also after a build that could not reach it. */
export const revalidate = 300;

export async function generateMetadata({ params }: PageProps<"/[locale]/report">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "report.list" });
  return { title: t("metaTitle"), description: t("metaDescription") };
}

export default async function ReportIndexPage({ params }: PageProps<"/[locale]/report">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("report.list");

  // Built ahead and refreshed in the background: at run time a failure keeps the last good page.
  const data = await loadOrOutage(() => Promise.all([getClients(), getMeta()]), "cached");
  if (!data) {
    return <ApiUnavailable />;
  }
  const [clients, meta] = data;

  return (
    <RouteMessages route="report">
      <PageIntro
        eyebrow={t("eyebrow")}
        title={t("title")}
        lede={meta.dataset.kind === "synthetic_demo" ? t("lede", { count: clients.length }) : t("ledePrivate")}
      />
      <div className="container-page">
        <ClientGrid clients={clients} />
      </div>
    </RouteMessages>
  );
}
