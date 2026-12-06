import createClient from "openapi-fetch";

import { ApiError, describeErrorBody, retryAfterSeconds } from "./errors";
import type { paths } from "./schema";
import type {
  ColumnCheck,
  FeatureColumn,
  LinkedScanResponse,
  PdfRequest,
  PredictResponse,
  ScanInput,
  ScenarioRequest,
  ScenarioResponse,
  StaffSession,
} from "./types";
import { whileWaking } from "./wake";

/** Same-origin path; next.config.ts rewrites it to the API. */
const client = createClient<paths>({ baseUrl: "/api" });

type Result<T> = { data?: T; error?: unknown; response: Response };

/**
 * The reader sees a translated sentence chosen by status. What the API or the
 * browser actually said goes to the console, where it helps whoever debugs it.
 */
function rejected(what: string, response: Response, body: unknown): ApiError {
  const detail = describeErrorBody(body, response.statusText);
  console.error(`${what} failed: ${response.status} ${detail}`);
  return new ApiError(response.status, detail, retryAfterSeconds(response.headers));
}

function unreachable(what: string, cause: unknown): unknown {
  // A request cancelled because its answer is no longer wanted is not a failure.
  if (cause instanceof DOMException && cause.name === "AbortError") {
    return cause;
  }
  console.error(`${what} failed: no response`, cause);
  return new ApiError(0, "no response");
}

async function send<T>(what: string, request: () => Promise<Result<T>>, signal?: AbortSignal): Promise<T> {
  let result: Result<T>;
  try {
    result = await whileWaking(request, (answer) => answer.response, { signal });
  } catch (cause) {
    throw unreachable(what, cause);
  }
  if (result.data === undefined) {
    throw rejected(what, result.response, result.error);
  }
  return result.data;
}

export function predict(body: ScanInput, signal?: AbortSignal): Promise<PredictResponse> {
  return send("POST /predict", () => client.POST("/predict", { body, signal }), signal);
}

export function whatIf(body: ScenarioRequest, signal?: AbortSignal): Promise<ScenarioResponse> {
  return send("POST /what-if", () => client.POST("/what-if", { body, signal }), signal);
}

export function checkColumns(columns: string[]): Promise<ColumnCheck> {
  return send("POST /uploads/check", () => client.POST("/uploads/check", { body: { columns } }));
}

export function getFeatureColumn(name: string, signal?: AbortSignal): Promise<FeatureColumn> {
  return send("GET /population/features", () => client.GET("/population/features/{name}", { params: { path: { name } }, signal }), signal);
}

export function getStaffSession(signal?: AbortSignal): Promise<StaffSession> {
  return send("GET /staff/session", () => client.GET("/staff/session", { signal }), signal);
}

export function staffLogin(password: string): Promise<StaffSession> {
  return send("POST /staff/login", () => client.POST("/staff/login", { body: { password } }));
}

export function staffLogout(): Promise<StaffSession> {
  return send("POST /staff/logout", () => client.POST("/staff/logout"));
}

export function scanFromLink(link: string): Promise<LinkedScanResponse> {
  return send("POST /staff/scan-from-link", () => client.POST("/staff/scan-from-link", { body: { link } }));
}

export async function exportPdf(body: PdfRequest): Promise<Blob> {
  const what = "POST /export-pdf";
  let response: Response;
  try {
    response = await whileWaking(
      () => fetch("/api/export-pdf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      (answer) => answer,
    );
  } catch (cause) {
    throw unreachable(what, cause);
  }
  if (!response.ok) {
    const errorBody: unknown = await response.json().catch(() => null);
    throw rejected(what, response, errorBody);
  }
  return response.blob();
}
