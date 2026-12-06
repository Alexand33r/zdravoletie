import { SiteFrame, siteMetadata } from "@/components/layout/site-frame";

/** Pages rendered for each visit and never saved: an API failure shows the outage note. */
export async function generateMetadata({ params }: LayoutProps<"/[locale]">) {
  return siteMetadata((await params).locale, "per-request");
}

export default function PerRequestLayout({ children }: LayoutProps<"/[locale]">) {
  return <SiteFrame rendering="per-request">{children}</SiteFrame>;
}
