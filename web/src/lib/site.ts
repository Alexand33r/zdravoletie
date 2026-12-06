import { routing } from "@/i18n/routing";

/** Absolute address of the site, with no trailing slash. Read at build time. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

/** Pages a search engine may list, as paths without the locale. Reports and the staff area are left out. */
export const INDEXED_PATHS = ["", "/method", "/population", "/about"] as const;

/** The address of a page in one language. */
export function pageUrl(locale: string, path: string): string {
  return `${SITE_URL}/${locale}${path}`;
}

/** The same page in every language, keyed by language code, for hreflang links. */
export function languageAlternates(path: string): Record<string, string> {
  return Object.fromEntries(routing.locales.map((locale) => [locale, pageUrl(locale, path)]));
}
