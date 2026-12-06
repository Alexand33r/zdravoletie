import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ApiUnavailable } from "@/components/api-unavailable";
import { PageIntro } from "@/components/layout/page-intro";
import { StaffScan } from "@/components/staff/staff-scan";
import { loadOrOutage } from "@/lib/api/outage";
import { getMeta } from "@/lib/api/server";
import { RouteMessages } from "@/i18n/route-messages";

export const revalidate = 300;

export async function generateMetadata({ params }: PageProps<"/[locale]/staff">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "staff" });
  return { title: t("metaTitle"), robots: { index: false, follow: false } };
}

export default async function StaffPage({ params }: PageProps<"/[locale]/staff">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("staff");

  // Built ahead and refreshed in the background: at run time a failure keeps the last good page.
  const meta = await loadOrOutage(getMeta, "cached");
  if (!meta) {
    return <ApiUnavailable />;
  }

  return (
    <RouteMessages route="staff">
      <PageIntro eyebrow={t("eyebrow")} title={t("title")} lede={t("lede")} />
      <StaffScan meta={meta} />
    </RouteMessages>
  );
}
