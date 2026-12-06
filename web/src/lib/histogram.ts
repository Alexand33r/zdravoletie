export type Bin = { x0: number; x1: number; count: number; selected: number };

/** A drawn bar: one bin, or several neighbours merged, with the indices of the bins it stands for. */
export type Bar = Bin & { indices: number[] };

/**
 * Bars at least `minimumWidth` pixels wide, made by merging neighbouring bins.
 * A bar narrower than a fingertip cannot be picked reliably on a touch screen.
 *
 * Every bar spans the same number of bins, so heights stay comparable. When
 * the bins do not divide evenly, the last bar is completed with empty range
 * beyond the data, which assumes the bins are equally wide, as a histogram's are.
 */
export function mergeBins(bins: readonly Bin[], plotWidth: number, minimumWidth: number): Bar[] {
  const first = bins[0];
  if (!first) {
    return [];
  }
  let perBar = 1;
  while (perBar < bins.length && plotWidth / Math.ceil(bins.length / perBar) < minimumWidth) {
    perBar += 1;
  }
  const binWidth = first.x1 - first.x0;
  const bars: Bar[] = [];
  for (let start = 0; start < bins.length; start += perBar) {
    const group = bins.slice(start, start + perBar);
    const x0 = group[0]!.x0;
    bars.push({
      x0,
      x1: group.length === perBar ? group[group.length - 1]!.x1 : x0 + perBar * binWidth,
      count: group.reduce((sum, bin) => sum + bin.count, 0),
      selected: group.reduce((sum, bin) => sum + bin.selected, 0),
      indices: group.map((_, offset) => start + offset),
    });
  }
  return bars;
}

/** Decimals that tell neighbouring bin edges apart: one more than the first significant digit of the width. */
export function binEdgeDigits(bins: readonly Pick<Bin, "x0" | "x1">[]): number {
  const widths = bins.map((bin) => bin.x1 - bin.x0).filter((width) => width > 0);
  if (widths.length === 0) {
    return 0;
  }
  const narrowest = Math.min(...widths);
  return Math.min(3, Math.max(0, Math.ceil(-Math.log10(narrowest)) + 1));
}
