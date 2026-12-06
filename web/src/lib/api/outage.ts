import { unstable_rethrow } from "next/navigation";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

/**
 * How a page is served, which decides what it may do when the API does not answer.
 *
 * - "cached": built ahead and refreshed in the background (ISR). A refresh that
 *   renders the outage note would be saved over the last good copy, so at run
 *   time the error is thrown again: Next then keeps serving the good copy. A
 *   page with no copy yet (a report id the build did not render) answers 500
 *   with the error page ([locale]/error.tsx) and is not saved, so it renders
 *   properly once the API answers. Only the build, with no copy to keep, shows
 *   the note.
 * - "per-request": rendered for each visit and never saved, so the note is safe.
 */
export type Rendering = "cached" | "per-request";

/**
 * Loads what a page needs from the API. Resolves to null where the caller
 * shows its outage note; rethrows where the render has to fail instead.
 * `phase` is Next's, and only a parameter so the rule can be tested.
 */
export async function loadOrOutage<T>(load: () => Promise<T>, rendering: Rendering, phase = process.env.NEXT_PHASE): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    // Next's own control flow (not found, dynamic rendering) passes straight through.
    unstable_rethrow(error);
    if (rendering === "per-request" || phase === PHASE_PRODUCTION_BUILD) {
      return null;
    }
    throw error;
  }
}
