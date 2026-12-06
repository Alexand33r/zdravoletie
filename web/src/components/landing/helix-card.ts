/** The lines of the helix card, which follow the state on show. Pure, so they can be tested. */

import type { HelixRung } from "./helix-geometry";

export type HelixState = "global" | "client";

export type CardText = {
  /** "0.69 years on average". */
  importance: (value: number) => string;
  /** The client's value of the input, already formatted with its unit. */
  value: (value: number) => string;
  /** The contribution in years, by its direction; `value` is the size, `signed` the signed figure. */
  raises: (value: number) => string;
  lowers: (value: number) => string;
  /** A contribution that rounds to zero at one decimal has no direction worth naming. */
  none: (signed: number) => string;
};

/**
 * Global state: the mean contribution only. Client state: the client's value
 * of the input and their contribution, worded by whether it raises or lowers
 * the estimate. Never a mix of the two.
 */
export function cardLines(rung: Pick<HelixRung, "importance" | "contribution" | "value">, state: HelixState, text: CardText): string[] {
  if (state === "global" || rung.contribution === null) {
    return [text.importance(rung.importance)];
  }
  const lines: string[] = [];
  if (rung.value !== null) {
    lines.push(text.value(rung.value));
  }
  const size = Math.abs(rung.contribution);
  if (Number(size.toFixed(1)) === 0) {
    lines.push(text.none(rung.contribution));
  } else {
    lines.push(rung.contribution > 0 ? text.raises(size) : text.lowers(size));
  }
  return lines;
}
