import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { ClientReport } from "@/components/report/client-report";
import { RouteMessages } from "@/i18n/route-messages";
import { loadOrOutage } from "@/lib/api/outage";
import { getClient, getClients, getMeta } from "@/lib/api/server";
import { clientLabel } from "@/lib/format";

/** Rebuild from the API at most every five minutes, also after a build that could not reach it. */
export const revalidate = 300;

type Props = PageProps<"/[locale]/report/[clientId]">;

/** Set once the API did not answer, so the next language does not wait through the same retries. */
let unreachable = false;

/**
 * Builds every demo client's report ahead of time, so a first visit does not
 * wait for a sleeping API. Only the synthetic demo data is built in; anything
 * else, and any client added later, is rendered on its first visit.
 */
export async function generateStaticParams() {
  if (unreachable) {
    return [];
  }
  try {
    const [meta, clients] = await Promise.all([getMeta(), getClients()]);
    return meta.dataset.kind === "synthetic_demo" ? clients.map((client) => ({ clientId: client.client_id })) : [];
  } catch (cause) {
    unreachable = true;
    console.warn(`Reports are not pre-rendered: the API could not be reached (${String(cause)}). They render on first visit.`);
    return [];
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, clientId } = await params;
  const t = await getTranslations({ locale, namespace: "report" });
  // The client's number is the API's; only the build does without it (see loadOrOutage).
  const client = await loadOrOutage(() => getClient(clientId), "cached");
  if (client) {
    return { title: `${t("client")} ${clientLabel(client.number)}`, robots: { index: false } };
  }
  return { title: t("eyebrow"), robots: { index: false } };
}

/** The client's latest scan. A link with ?scan= is served by (per-request)/report/[clientId]/scan/[scanId] instead (next.config.ts). */
export default async function ReportPage({ params }: Props) {
  const { locale, clientId } = await params;
  setRequestLocale(locale);

  return (
    <RouteMessages route="clientReport">
      <ClientReport clientId={clientId} scanId={null} rendering="cached" />
    </RouteMessages>
  );
}
