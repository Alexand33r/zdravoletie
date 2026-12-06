import localFont from "next/font/local";

/**
 * Fonts are served from this site, not from a font CDN. The files come from
 * the fontsource packages; next/font adds preloading and a size-adjusted
 * fallback so text does not jump when the web font arrives.
 *
 * Latin and Cyrillic are separate families in one stack. The browser only
 * fetches the Cyrillic file when a page has Cyrillic text.
 */
const interLatin = localFont({
  src: "../../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  variable: "--font-inter-latin",
  weight: "100 900",
  display: "swap",
  adjustFontFallback: "Arial",
});

const interCyrillic = localFont({
  src: "../../node_modules/@fontsource-variable/inter/files/inter-cyrillic-wght-normal.woff2",
  variable: "--font-inter-cyrillic",
  weight: "100 900",
  display: "swap",
  preload: false,
  adjustFontFallback: "Arial",
});

const cormorantLatin = localFont({
  src: "../../node_modules/@fontsource-variable/cormorant-garamond/files/cormorant-garamond-latin-wght-normal.woff2",
  variable: "--font-cormorant-latin",
  weight: "300 700",
  display: "swap",
  adjustFontFallback: "Times New Roman",
});

const cormorantCyrillic = localFont({
  src: "../../node_modules/@fontsource-variable/cormorant-garamond/files/cormorant-garamond-cyrillic-wght-normal.woff2",
  variable: "--font-cormorant-cyrillic",
  weight: "300 700",
  display: "swap",
  preload: false,
  adjustFontFallback: "Times New Roman",
});

export const fontVariables = [interLatin, interCyrillic, cormorantLatin, cormorantCyrillic].map((font) => font.variable).join(" ");
