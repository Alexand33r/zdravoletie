/**
 * The API's machine stops when nobody has used it for a while and starts again
 * on the next request. Until it is up, the hosting proxy answers for it, or
 * nothing answers at all. Those answers are retried here, so the first visitor
 * after a quiet spell waits instead of seeing an error.
 */

/** Long enough for a cold start, short enough that a real outage is reported within a minute. */
const WAKE_ATTEMPTS = 10;
const WAKE_DELAY_MS = 4000;

/** Set by the API on every response it produces (api/origin.py). */
const API_HEADER = "X-Zdravoletie-Api";

/**
 * True for an answer that came from in front of the API rather than from it.
 * The API has 502 and 503 answers of its own (the vendor did not answer, the
 * model is busy); those carry its header and are for the caller to handle.
 */
export function isWaking(response: Response): boolean {
  return [502, 503, 504].includes(response.status) && !response.headers.has(API_HEADER);
}

function isAbort(cause: unknown): boolean {
  return cause instanceof DOMException && cause.name === "AbortError";
}

function pause(milliseconds: number, signal?: AbortSignal | null): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    function abort() {
      clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    }
    signal?.addEventListener("abort", abort, { once: true });
  });
}

type Options = {
  signal?: AbortSignal | null;
  attempts?: number;
  delayMs?: number;
  /** Also retry when no answer arrives at all. Off where a refused connection means nothing is there to wake. */
  retryErrors?: boolean;
};

/**
 * Runs `request` until the API itself answers. `responseOf` picks the HTTP
 * response out of whatever the request resolves to. The last answer or error
 * is passed on unchanged when the attempts run out.
 */
export async function whileWaking<T>(
  request: () => Promise<T>,
  responseOf: (result: T) => Response,
  { signal, attempts = WAKE_ATTEMPTS, delayMs = WAKE_DELAY_MS, retryErrors = true }: Options = {},
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const last = attempt >= attempts;
    try {
      const result = await request();
      if (last || !isWaking(responseOf(result))) {
        return result;
      }
    } catch (cause) {
      if (last || !retryErrors || isAbort(cause)) {
        throw cause;
      }
    }
    await pause(delayMs, signal);
  }
}
