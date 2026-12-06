import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ApiUnavailable } from "@/components/api-unavailable";
import { PageIntro } from "@/components/layout/page-intro";
import { NewScan } from "@/components/scan/new-scan";
import { WarmApi } from "@/components/warm-api";
import { loadOrOutage } from "@/lib/api/outage";
import { getMeta } from "@/lib/api/server";
import { RouteMessages } from "@/i18n/route-messages";

/** Rebuild from the API at most every five minutes, also after a build that could not reach it. */
export const revalidate = 300;

export async function generateMetadata({ params }: PageProps<"/[locale]/scan">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "scan" });
  return { title: t("metaTitle"), description: t("lede") };
}

export default async function ScanPage({ params }: PageProps<"/[locale]/scan">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("scan");

  // Built ahead and refreshed in the background: at run time a failure keeps the last good page.
  const meta = await loadOrOutage(getMeta, "cached");
  if (!meta) {
    return <ApiUnavailable />;
  }

  return (
    <RouteMessages route="scan">
      <PageIntro eyebrow={t("eyebrow")} title={t("title")} lede={t("lede")} />
      <NewScan meta={meta} />
      <WarmApi />
    </RouteMessages>
  );
}
