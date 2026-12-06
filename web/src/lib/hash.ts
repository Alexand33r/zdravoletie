/**
 * The element id a URL hash points at, or null when it points at none.
 * A text fragment (`#:~:text=`) names words on the page, not an element.
 */
export function hashTargetId(hash: string): string | null {
  const raw = (hash.startsWith("#") ? hash.slice(1) : hash).split(":~:")[0]!;
  if (raw === "") {
    return null;
  }
  try {
    return decodeURIComponent(raw);
  } catch {
    // A stray percent sign: the id is what was typed.
    return raw;
  }
}
