/**
 * The API's machine stops when idle and takes twenty to thirty seconds to
 * start. A page that is likely to call it sends one cheap request early, so
 * it is up, or on its way, by the time the reader does something.
 */
const KEY = "zdravoletie:v1:api-warmed";

let sent = false;

/** Once per browser session; once per page load where storage is blocked. Nothing waits for it and nothing reports it. */
export function warmApi(): void {
  if (sent) {
    return;
  }
  sent = true;
  try {
    if (window.sessionStorage.getItem(KEY)) {
      return;
    }
    window.sessionStorage.setItem(KEY, "1");
  } catch {
    // Blocked storage: the flag above still keeps it to one per page load.
  }
  // The same same-origin path every other browser call takes (next.config.ts).
  fetch("/api/healthz", { cache: "no-store" }).catch(() => {});
}
