/** Horizontal extent of a label, in the same pixels as the chart it sits in. */
export type LabelBox = { id: string; start: number; end: number };

/**
 * Which labels fit on one line without touching. Labels are taken in the
 * order given, so the caller lists the ones that matter most first; each is
 * kept only if it clears every label already kept by at least `gap`.
 */
export function fitLabels(boxes: readonly LabelBox[], gap: number): Set<string> {
  const kept: LabelBox[] = [];
  for (const box of boxes) {
    if (kept.every((other) => box.start >= other.end + gap || box.end <= other.start - gap)) {
      kept.push(box);
    }
  }
  return new Set(kept.map((box) => box.id));
}
