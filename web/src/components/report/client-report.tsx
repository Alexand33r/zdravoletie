import { notFound } from "next/navigation";

import { ApiUnavailable } from "@/components/api-unavailable";
import { WarmApi } from "@/components/warm-api";
import { loadOrOutage, type Rendering } from "@/lib/api/outage";
import { getClient, getMeta } from "@/lib/api/server";

import { ReportView } from "./report-view";

/**
 * One client's report, for the pre-rendered page (cached) and for the page of
 * a link that names a scan (per request), which decides what an outage shows.
 */
export async function ClientReport({ clientId, scanId, rendering }: { clientId: string; scanId: string | null; rendering: Rendering }) {
  const data = await loadOrOutage(() => Promise.all([getClient(clientId), getMeta()]), rendering);
  if (!data) {
    return <ApiUnavailable />;
  }
  const [client, meta] = data;
  if (!client) {
    notFound();
  }

  return (
    <>
      <WarmApi />
      <ReportView client={client} meta={meta} initialScanId={scanId} />
    </>
  );
}
