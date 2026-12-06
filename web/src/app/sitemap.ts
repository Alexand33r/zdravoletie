import type { MetadataRoute } from "next";

import { routing } from "@/i18n/routing";
import { INDEXED_PATHS, languageAlternates, pageUrl } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  return INDEXED_PATHS.flatMap((path) =>
    routing.locales.map((locale) => ({
      url: pageUrl(locale, path),
      alternates: { languages: languageAlternates(path) },
    })),
  );
}
