/**
 * Every colour of the landing helix: the WebGL scene, the static picture, the
 * phone band and the caption's legend. Plain hex strings with no three.js
 * import, so the static picture can use them on a phone, where three.js never
 * loads. The scene builds its colours from these.
 *
 * The rungs carry the picture, so their tones are bright enough to read on
 * the dark green: the neutral and lit rungs of the global view, and the raise
 * and lower tones of the client view, each reach at least 3:1 against both
 * background stops (tested). Raise and lower are warm against cool, not red
 * against green, so they stay apart for the common colour-vision deficiencies.
 * The strands stay quiet and darker, so the backbone does not compete.
 */
export const HELIX_PALETTE = {
  /** The hero background, from the light centre behind the helix to the edges. */
  backgroundLight: "#14501f",
  backgroundDark: "#0c2f10",
  /** The two strands. */
  strand: "#5a8f63",
  /** Rungs in the global view, and the five with the largest mean contribution. */
  neutral: "#8fc79a",
  lit: "#d4efd9",
  /** Rungs in the client view, for contributions that raise and that lower the estimate. */
  raise: "#f5ad6b",
  lower: "#86c3ef",
  /** Nodes at the tips of the lit rungs in the global view, and the rung being read. */
  node: "#fffefc",
  /** The far side of the helix, and the faded rungs, lean towards this, close to the background. */
  fog: "#103c18",
  /** Lights: a warm white key, a hemisphere from warm white above to the hero's ink below, and a cool rim. */
  keyLight: "#fffaf3",
  hemisphereSky: "#fbf6ee",
  hemisphereGround: "#0c2f10",
  rimLight: "#b6ced5",
} as const;

export type HelixPalette = typeof HELIX_PALETTE;
