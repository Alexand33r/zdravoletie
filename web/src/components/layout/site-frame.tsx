import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";

import { loadOrOutage, type Rendering } from "@/lib/api/outage";
import { getMeta } from "@/lib/api/server";

import { SiteFooter } from "./site-footer";

/**
 * The page body and the footer with the served model's facts. On a cached
 * page an API failure fails the render (see loadOrOutage), so a refresh never
 * saves a footer without them over a good one.
 */
export async function SiteFrame({ rendering, children }: { rendering: Rendering; children: ReactNode }) {
  const meta = await loadOrOutage(getMeta, rendering);
  return (
    <>
      <main id="main">{children}</main>
      <SiteFooter meta={meta} />
    </>
  );
}

/** The site description with the API's scan count, or without it where the rule above allows. */
export async function siteMetadata(locale: string, rendering: Rendering): Promise<Metadata> {
  const [t, meta] = await Promise.all([getTranslations({ locale, namespace: "meta" }), loadOrOutage(getMeta, rendering)]);
  if (!meta) {
    return {};
  }
  const description = `${t("description")} ${t("builtOn", { scans: meta.study.n_scans })}`;
  return { description, openGraph: { title: t("title"), description, type: "website", locale } };
}
