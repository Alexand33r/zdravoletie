import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientReport } from "@/components/report/client-report";
import { RouteMessages } from "@/i18n/route-messages";
import { loadOrOutage } from "@/lib/api/outage";
import { getClient } from "@/lib/api/server";
import { clientLabel } from "@/lib/format";

/**
 * A report opened on a named scan, so the first HTML already shows it. Readers
 * see /report/<client>?scan=<scan>; next.config.ts rewrites that here. It is
 * rendered on request, which leaves the plain report free to be pre-rendered.
 */
type Props = PageProps<"/[locale]/report/[clientId]/scan/[scanId]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, clientId } = await params;
  const t = await getTranslations({ locale, namespace: "report" });
  // The client's number is the API's; rendered per visit, so without the API it takes the generic title.
  const client = await loadOrOutage(() => getClient(clientId), "per-request");
  if (client) {
    return { title: `${t("client")} ${clientLabel(client.number)}`, robots: { index: false } };
  }
  return { title: t("eyebrow"), robots: { index: false } };
}

export default async function ScanReportPage({ params }: Props) {
  const { locale, clientId, scanId } = await params;
  setRequestLocale(locale);

  return (
    <RouteMessages route="clientReport">
      <ClientReport clientId={clientId} scanId={scanId} rendering="per-request" />
    </RouteMessages>
  );
}
