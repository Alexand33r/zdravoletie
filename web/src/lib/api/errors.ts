export class ApiError extends Error {
  /** HTTP status, or 0 when no response arrived at all. */
  readonly status: number;
  /** Seconds the API asked the caller to wait, from Retry-After. */
  readonly retryAfter: number | null;

  constructor(status: number, message: string, retryAfter: number | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/** What went wrong, at the level a reader can act on. Each kind has a translated message. */
export type ErrorKind = "network" | "tooLarge" | "invalid" | "rateLimited" | "busy" | "server" | "other";

export function errorKind(error: unknown): ErrorKind {
  if (!(error instanceof ApiError) || error.status === 0) {
    return "network";
  }
  switch (error.status) {
    case 413:
      return "tooLarge";
    case 422:
      return "invalid";
    case 429:
      return "rateLimited";
    case 503:
      return "busy";
    default:
      return error.status >= 500 ? "server" : "other";
  }
}

/** A request the caller got wrong is not worth sending again unchanged. */
export function isRetryable(error: unknown): boolean {
  const kind = errorKind(error);
  return kind === "network" || kind === "server";
}

/** Retry-After as whole seconds. The API sends delta seconds, never a date. */
export function retryAfterSeconds(headers: Headers): number | null {
  const seconds = Number(headers.get("Retry-After"));
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : null;
}

/** FastAPI puts a string or a list of validation issues in `detail`. */
export function describeErrorBody(body: unknown, fallback: string): string {
  if (typeof body !== "object" || body === null || !("detail" in body)) {
    return fallback;
  }
  const detail = (body as { detail: unknown }).detail;
  if (typeof detail === "string") {
    return detail;
  }
  if (Array.isArray(detail)) {
    const messages = detail
      .map((issue) => (typeof issue === "object" && issue !== null && "msg" in issue ? String(issue.msg) : null))
      .filter((message): message is string => message !== null);
    if (messages.length > 0) {
      return messages.join("; ");
    }
  }
  return fallback;
}
