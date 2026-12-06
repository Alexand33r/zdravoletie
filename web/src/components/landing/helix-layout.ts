/**
 * Screen-space layout of the helix's labels: the card for the rung being read
 * and the rank tags. Pure, so the placement rules can be tested without WebGL.
 * All values are pixels in one coordinate space, y pointing down.
 */

export type Point = { x: number; y: number };
export type Rect = { left: number; top: number; right: number; bottom: number };
export type Side = "left" | "right";

export function intersects(a: Rect, b: Rect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

export function grow(rect: Rect, x: number, y = x): Rect {
  return { left: rect.left - x, top: rect.top - y, right: rect.right + x, bottom: rect.bottom + y };
}

/** Smallest rectangle around a set of points. */
export function boundsOf(points: readonly Point[]): Rect {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const point of points) {
    left = Math.min(left, point.x);
    right = Math.max(right, point.x);
    top = Math.min(top, point.y);
    bottom = Math.max(bottom, point.y);
  }
  return { left, top, right, bottom };
}

export type CardPlacement = {
  /** Top-left corner of the card. */
  x: number;
  y: number;
  /** Width to give the card: its own, or narrower so it fits the room on its side. */
  width: number;
  side: Side;
  /** Whether the card is clear of the helix and the text. False only when neither side has room even when narrowed. */
  clear: boolean;
  /** Where the leader line meets the card. */
  joint: Point;
};

/**
 * The card beside the helix, in the free space on one side of its silhouette,
 * level with the rung it describes and clamped inside `bounds`. A side where
 * the card fits at its own width wins; otherwise it narrows to the room on a
 * side, down to `minWidth`, and its lines wrap. It keeps `previous` while that
 * side is as good as the other, so the card does not hop sides as the helix
 * turns. `silhouette` already includes the tags. `size` is the card's own size;
 * when it is narrowed it grows taller, which the next call sees.
 */
export function placeCard({
  anchor,
  silhouette,
  text,
  bounds,
  size,
  gap = 20,
  minWidth = 140,
  previous,
}: {
  anchor: Point;
  silhouette: Rect;
  text: Rect | null;
  bounds: Rect;
  size: { width: number; height: number };
  gap?: number;
  minWidth?: number;
  previous?: Side;
}): CardPlacement {
  const maxTop = Math.max(bounds.top, bounds.bottom - size.height);
  const y = Math.min(maxTop, Math.max(bounds.top, anchor.y - size.height / 2));
  const band = { top: y - gap, bottom: y + size.height + gap };
  // The text only limits a side where it sits level with the card.
  const textLevel = text !== null && text.top < band.bottom && band.top < text.bottom;
  const roomOf = (side: Side) =>
    side === "right"
      ? bounds.right - (silhouette.right + gap) - (textLevel && text!.left >= silhouette.right ? bounds.right - (text!.left - gap) : 0)
      : silhouette.left - gap - Math.max(bounds.left, textLevel && text!.right <= silhouette.left ? text!.right + gap : bounds.left);
  const widthOf = (side: Side) => Math.min(size.width, roomOf(side));
  const xOf = (side: Side, width: number) => (side === "right" ? silhouette.right + gap : silhouette.left - gap - width);
  const clearOf = (side: Side, width: number) => {
    const x = xOf(side, width);
    const rect = { left: x, top: y, right: x + width, bottom: y + size.height };
    return width >= minWidth && !(text && intersects(rect, grow(text, gap)));
  };

  const order: Side[] = previous === "left" ? ["left", "right"] : ["right", "left"];
  let side = order.find((candidate) => widthOf(candidate) >= size.width && clearOf(candidate, size.width));
  side ??= order.find((candidate) => clearOf(candidate, widthOf(candidate)));
  let width: number;
  let x: number;
  let clear = true;
  if (side) {
    width = widthOf(side);
    x = xOf(side, width);
  } else {
    // No side has room even narrowed. The right, away from the text, at the narrowest width, inside the bounds.
    clear = false;
    side = "right";
    width = Math.min(size.width, minWidth);
    x = Math.min(bounds.right - width, Math.max(bounds.left, xOf(side, width)));
  }
  const joint = {
    x: side === "right" ? x : x + width,
    y: Math.min(y + size.height - 10, Math.max(y + 10, anchor.y)),
  };
  return { x, y, width, side, clear, joint };
}

/** Smallest rectangle around two rectangles. */
export function union(a: Rect, b: Rect): Rect {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

/** Whether two segments cross at a point inside both. Touching ends do not count. */
export function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const turn = (p: Point, q: Point, r: Point) => Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

export type Size = { width: number; height: number };

export type TagPlacement = {
  /** The tag's box. Its edge facing the helix is where the label ends. */
  rect: Rect;
  /** Centre height of the tag. */
  y: number;
  /** Where its leader line leaves the tag, on the side facing the helix. */
  joint: Point;
};

/**
 * Centre heights for tags of the given heights, top to bottom in the order
 * given: each as near its wanted height as it can be, at least `gap` clear of
 * its neighbours, and inside `top` to `bottom` when they fit there. When they
 * do not fit they stack from the top and run past the bottom rather than overlap.
 */
function stack(wanted: readonly number[], heights: readonly number[], top: number, bottom: number, gap: number): number[] {
  const count = wanted.length;
  const need = (index: number) => (heights[index - 1]! + heights[index]!) / 2 + gap;
  const slots = wanted.map((y, index) => Math.min(bottom - heights[index]! / 2, Math.max(top + heights[index]! / 2, y)));
  for (let index = 1; index < count; index += 1) {
    slots[index] = Math.max(slots[index]!, slots[index - 1]! + need(index));
  }
  for (let index = count - 1; index >= 0; index -= 1) {
    const limit = index === count - 1 ? bottom - heights[index]! / 2 : slots[index + 1]! - need(index + 1);
    slots[index] = Math.min(slots[index]!, limit);
  }
  if (count > 0 && slots[0]! < top + heights[0]! / 2) {
    slots[0] = top + heights[0]! / 2;
    for (let index = 1; index < count; index += 1) {
      slots[index] = Math.max(slots[index]!, slots[index - 1]! + need(index));
    }
  }
  return slots;
}

/**
 * The rank tags, in one column beside the helix on `side`, each at its node's
 * height and joined to the node by a leader, with the label ending at the
 * leader. Tags that would come closer than `gap` are moved apart vertically,
 * by their own heights, as little as needed and inside `bounds`; none is ever
 * dropped. When two leaders would cross, their tags swap places in the column,
 * so it ends with none crossing.
 *
 * `layouts` are the tags' sizes in each way they can be drawn, most wanted
 * first (for example: names up to 11rem wide, then narrower). The first whose
 * widest tag fits between the helix and the text, where the text is level with
 * the column, is used. Returns one placement per node, in the order given, the
 * column's rectangle, which the card treats as part of the helix, and the index
 * of the layout used. When none fits, there are no tags and the layout is null.
 */
export function placeTags({
  nodes,
  helix,
  bounds,
  side,
  layouts,
  text = null,
  offset = 14,
  gap = 6,
  textGap = 16,
}: {
  /** The nodes the tags belong to, on screen. */
  nodes: readonly Point[];
  /** The helix silhouette without the tags. */
  helix: Rect;
  bounds: Rect;
  side: Side;
  /** One size per node for each way of drawing the tags. A size wider than any room rules its layout out. */
  layouts: readonly (readonly Size[])[];
  /** The hero text, which the column keeps clear of. */
  text?: Rect | null;
  /** Room between the helix and the near edge of the column. */
  offset?: number;
  /** Least clear space between two tags. */
  gap?: number;
  /** Least clear space between the column and the text. */
  textGap?: number;
}): { tags: TagPlacement[]; column: Rect; layout: number | null } {
  const edge = side === "left" ? helix.left - offset : helix.right + offset;
  const order = nodes.map((_, index) => index).sort((a, b) => nodes[a]!.y - nodes[b]!.y || a - b);

  /** Centre heights in slot order for one layout and one order of the nodes down the column. */
  const slotsFor = (sizes: readonly Size[], slotOrder: readonly number[]) =>
    stack(
      slotOrder.map((index) => nodes[index]!.y),
      slotOrder.map((index) => sizes[index]!.height),
      bounds.top,
      bounds.bottom,
      gap,
    );

  /** How wide the column may be under one layout: up to the text where it is level with the column, and the bounds. */
  const roomFor = (sizes: readonly Size[]) => {
    const slots = slotsFor(sizes, order);
    const span = {
      top: Math.min(...slots.map((y, slot) => y - sizes[order[slot]!]!.height / 2)),
      bottom: Math.max(...slots.map((y, slot) => y + sizes[order[slot]!]!.height / 2)),
    };
    const level = text !== null && text.top < span.bottom && span.top < text.bottom;
    return side === "left"
      ? edge - Math.max(bounds.left, level && text!.left < edge ? text!.right + textGap : -Infinity)
      : Math.min(bounds.right, level && text!.right > edge ? text!.left - textGap : Infinity) - edge;
  };

  const nothing = { left: edge, top: helix.top, right: edge, bottom: helix.top };
  const layout = layouts.findIndex((sizes) => Math.max(0, ...sizes.map((size) => size.width)) <= roomFor(sizes));
  if (layout < 0) {
    return { tags: [], column: nothing, layout: null };
  }
  const sizes = layouts[layout]!;

  // slotOrder[slot] is the node whose tag takes that slot; swap the two of any pair whose leaders cross.
  const slotOrder = [...order];
  let slots = slotsFor(sizes, slotOrder);
  const rectOf = (index: number): Rect => {
    const slot = slotOrder.indexOf(index);
    const { width, height } = sizes[index]!;
    const y = slots[slot]!;
    const left = side === "left" ? Math.max(bounds.left, edge - width) : Math.min(bounds.right - width, edge);
    return { left, right: left + width, top: y - height / 2, bottom: y + height / 2 };
  };
  const jointOf = (index: number): Point => {
    const rect = rectOf(index);
    return { x: side === "left" ? rect.right + 4 : rect.left - 4, y: (rect.top + rect.bottom) / 2 };
  };
  for (let pass = 0, swapped = true; swapped && pass < 50; pass += 1) {
    swapped = false;
    for (let a = 0; a < nodes.length && !swapped; a += 1) {
      for (let b = a + 1; b < nodes.length && !swapped; b += 1) {
        if (segmentsCross(jointOf(a), nodes[a]!, jointOf(b), nodes[b]!)) {
          const [slotA, slotB] = [slotOrder.indexOf(a), slotOrder.indexOf(b)];
          [slotOrder[slotA], slotOrder[slotB]] = [b, a];
          slots = slotsFor(sizes, slotOrder);
          swapped = true;
        }
      }
    }
  }

  const tags = nodes.map((_, index) => {
    const rect = rectOf(index);
    return { rect, y: (rect.top + rect.bottom) / 2, joint: jointOf(index) };
  });
  const column = tags.length === 0 ? nothing : tags.map((tag) => tag.rect).reduce(union);
  return { tags, column, layout };
}
