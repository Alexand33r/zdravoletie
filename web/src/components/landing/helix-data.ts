/**
 * What the landing helix shows, worked out from API data. Pure, so the server
 * page, the scene and the tests share it.
 *
 * Two states:
 *  - global: every input's mean absolute contribution over the study scans;
 *  - client: one synthetic demo client's signed contributions on their latest scan.
 *
 * Both are in years and share one scale, so a rung's length can be compared
 * across the morph from one state to the other.
 */

export type ImportanceEntry = { feature: string; mean_abs_shap: number };

/** One input of the demo client's latest scan. */
export type ClientInput = { feature: string; value: number; shap: number };

/** The demo client, reduced to what the landing page draws and lists. */
export type HelixClient = { clientId: string; number: number; inputs: ClientInput[] };

export type ClientCandidate = { client_id: string; number: number; latest_gap: number };

type ScanLike = { scanned_on: string | null; prediction: { attributions: readonly ClientInput[] } };
type ClientDetailLike = { client_id: string; number: number; scans: readonly ScanLike[] };

/** One input as the helix draws it. Lengths are fractions of the shared scale, 0 to 1. */
export type HelixDatum = {
  feature: string;
  /** 0 for the input with the largest mean contribution. */
  rank: number;
  /** Mean absolute contribution over the study scans, in years. */
  importance: number;
  /** importance / scale. */
  globalLength: number;
  /** The demo client's contribution in years, signed; null without a demo client. */
  contribution: number | null;
  /** contribution / scale, signed; null without a demo client. */
  clientLength: number | null;
  /** The demo client's value of this input, in its own unit. */
  value: number | null;
};

export type HelixModel = {
  /** Years that map to a full half-rung: the larger of the top importance and the largest |contribution|. */
  scale: number;
  data: HelixDatum[];
  client: HelixClient | null;
};

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/**
 * The demo client shown on the landing page: the one whose latest predicted
 * gap is closest to the median latest gap of all clients, so the picture shows
 * a typical client rather than an extreme one. Ties go to the lowest display
 * number. The same data and salt give the same client on every build.
 */
export function pickDemoClient(clients: readonly ClientCandidate[]): ClientCandidate | null {
  const usable = clients.filter((client) => Number.isFinite(client.latest_gap));
  if (usable.length === 0) {
    return null;
  }
  const middle = median(usable.map((client) => client.latest_gap));
  let best: ClientCandidate | null = null;
  for (const client of usable) {
    const distance = Math.abs(client.latest_gap - middle);
    const bestDistance = best ? Math.abs(best.latest_gap - middle) : Infinity;
    if (distance < bestDistance || (distance === bestDistance && best !== null && client.number < best.number)) {
      best = client;
    }
  }
  return best;
}

/** The latest scan by date. Undated scans count as older than dated ones; among equals the later one in the list wins. */
export function latestScan<T extends { scanned_on: string | null }>(scans: readonly T[]): T | undefined {
  let latest: T | undefined;
  for (const scan of scans) {
    if (latest === undefined || (scan.scanned_on ?? "") >= (latest.scanned_on ?? "")) {
      latest = scan;
    }
  }
  return latest;
}

/** The latest scan's attributions, or null when the client has no scan with any. */
export function toHelixClient(detail: ClientDetailLike): HelixClient | null {
  const scan = latestScan(detail.scans);
  const inputs = scan?.prediction.attributions.map(({ feature, value, shap }) => ({ feature, value, shap })) ?? [];
  return inputs.length > 0 ? { clientId: detail.client_id, number: detail.number, inputs } : null;
}

/** The second state exists only for the synthetic demo data, and only when the client data arrived. */
export function demoClientFor(datasetKind: string, client: HelixClient | null | undefined): HelixClient | null {
  return datasetKind === "synthetic_demo" && client && client.inputs.length > 0 ? client : null;
}

/** One scale in years for both states, so lengths compare across the morph. */
export function helixScale(ranking: readonly ImportanceEntry[], client: HelixClient | null): number {
  let scale = 0;
  for (const entry of ranking) {
    scale = Math.max(scale, entry.mean_abs_shap);
  }
  for (const input of client?.inputs ?? []) {
    scale = Math.max(scale, Math.abs(input.shap));
  }
  return scale > 0 && Number.isFinite(scale) ? scale : 1;
}

/** Every input in global rank order, with both states on the shared scale. */
export function buildHelixModel(ranking: readonly ImportanceEntry[], client: HelixClient | null): HelixModel {
  const scale = helixScale(ranking, client);
  const byFeature = new Map(client?.inputs.map((input) => [input.feature, input]));
  const data = [...ranking]
    .sort((a, b) => b.mean_abs_shap - a.mean_abs_shap)
    .map((entry, rank): HelixDatum => {
      const input = client ? byFeature.get(entry.feature) : undefined;
      const contribution = client ? (input?.shap ?? 0) : null;
      return {
        feature: entry.feature,
        rank,
        importance: entry.mean_abs_shap,
        globalLength: entry.mean_abs_shap / scale,
        contribution,
        clientLength: contribution === null ? null : contribution / scale,
        value: input?.value ?? null,
      };
    });
  return { scale, data, client };
}

/**
 * Every feature in the demo client's order: by the absolute size of their
 * contribution, largest first, either sign, and by global rank among equals.
 * Empty without a demo client.
 */
export function clientRanking(data: readonly HelixDatum[]): string[] {
  return data
    .filter((datum) => datum.contribution !== null)
    .sort((a, b) => Math.abs(b.contribution!) - Math.abs(a.contribution!) || a.rank - b.rank)
    .map((datum) => datum.feature);
}

/** Features of the demo client's largest contributions by absolute size, largest first. */
export function clientTopFeatures(data: readonly HelixDatum[], count: number): string[] {
  return clientRanking(data).slice(0, count);
}

const round = (value: number) => Math.round(value * 1e4) / 1e4;
const roundOrNull = (value: number | null) => (value === null ? null : round(value));

/**
 * The model as the browser gets it: figures to four decimals, which is more than
 * any label prints, and without the client's raw inputs, which the per-input
 * figures already carry.
 */
export function compactModel(model: HelixModel): HelixModel {
  return {
    scale: round(model.scale),
    data: model.data.map((datum) => ({
      ...datum,
      importance: round(datum.importance),
      globalLength: round(datum.globalLength),
      contribution: roundOrNull(datum.contribution),
      clientLength: roundOrNull(datum.clientLength),
      value: roundOrNull(datum.value),
    })),
    client: model.client && { ...model.client, inputs: [] },
  };
}
