import "server-only";

import createClient from "openapi-fetch";

import { ApiError, describeErrorBody } from "./errors";
import type { paths } from "./schema";
import type { ClientDetail, ClientSummary, Experiments, Meta, Population } from "./types";
import { whileWaking } from "./wake";

const API_URL = (process.env.API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

/** Seconds a server-rendered page may reuse an API response. The API data only
 *  changes on deploy. */
const REVALIDATE_SECONDS = 300;

const client = createClient<paths>({ baseUrl: API_URL });
/** On a developer's machine a refused connection means the API is not running, and waiting will not start it. */
const LOCAL_API = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(API_URL);

const cached = { next: { revalidate: REVALIDATE_SECONDS } } as const;

type Answer<T> = { data?: T; error?: unknown; response: Response };

/** A page built or refreshed while the API is asleep waits for it, so it is not saved in its error state. */
function awake<T>(request: () => Promise<Answer<T>>): Promise<Answer<T>> {
  return whileWaking(request, (answer) => answer.response, { retryErrors: !LOCAL_API });
}

function unwrap<T>(result: { data?: T; error?: unknown; response: Response }, what: string): T {
  if (result.data === undefined) {
    throw new ApiError(result.response.status, describeErrorBody(result.error, `Could not load ${what}`));
  }
  return result.data;
}

export async function getMeta(): Promise<Meta> {
  return unwrap(await awake(() => client.GET("/meta", cached)), "model metadata");
}

export async function getPopulation(): Promise<Population> {
  return unwrap(await awake(() => client.GET("/population", cached)), "the population");
}

export async function getClients(): Promise<ClientSummary[]> {
  return unwrap(await awake(() => client.GET("/clients", cached)), "the client list");
}

/** Returns null for an id the API does not know. */
export async function getClient(clientId: string): Promise<ClientDetail | null> {
  const result = await awake(() => client.GET("/clients/{client_id}", { params: { path: { client_id: clientId } }, ...cached }));
  if (result.response.status === 404) {
    return null;
  }
  return unwrap(result, "the client");
}

export async function getExperiments(): Promise<Experiments> {
  return unwrap(await awake(() => client.GET("/experiments", cached)), "the experiment results");
}
