import "server-only";

import { demoClientFor, pickDemoClient, toHelixClient, type HelixClient } from "@/components/landing/helix-data";

import { loadOrOutage } from "./outage";
import { getClient, getClients } from "./server";
import type { Meta } from "./types";

/**
 * The synthetic demo client the landing helix morphs into. Null when the API
 * serves anything but the synthetic demo data. A failure follows the rule for
 * cached pages (loadOrOutage): the build does without the client and shows
 * global importance only; at run time the render fails, so a refresh never
 * saves a landing page without the client over one that has it.
 */
export async function getHelixClient(meta: Meta): Promise<HelixClient | null> {
  if (meta.dataset.kind !== "synthetic_demo") {
    return null;
  }
  const loaded = await loadOrOutage(async () => {
    const picked = pickDemoClient(await getClients());
    return picked ? await getClient(picked.client_id) : null;
  }, "cached");
  return loaded ? demoClientFor(meta.dataset.kind, toHelixClient(loaded)) : null;
}
