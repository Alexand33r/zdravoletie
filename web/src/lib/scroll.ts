/** Smooth scrolling for readers who have not asked for less motion. A scripted scroll ignores the CSS rule, so it is checked here. */
export function scrollBehavior(): ScrollBehavior {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}
