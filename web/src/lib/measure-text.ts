/**
 * Pixel width of a short string in the page's own typeface. Charts use it to
 * size their label column from the labels, which differ in length by language.
 */

let context: CanvasRenderingContext2D | null | undefined;
let family: string | undefined;
const cache = new Map<string, number>();

/** Average glyph width as a share of the font size, for where there is no canvas to ask. */
const ESTIMATED_GLYPH = 0.58;

function measuringContext(): CanvasRenderingContext2D | null {
  if (context === undefined) {
    context = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  }
  return context;
}

export function textWidth(text: string, size: number, weight = 400): number {
  const canvas = measuringContext();
  if (!canvas) {
    return text.length * size * ESTIMATED_GLYPH;
  }
  family ??= getComputedStyle(document.body).fontFamily;
  const key = `${weight}|${size}|${text}`;
  let width = cache.get(key);
  if (width === undefined) {
    canvas.font = `${weight} ${size}px ${family}`;
    width = canvas.measureText(text).width;
    cache.set(key, width);
  }
  return width;
}
