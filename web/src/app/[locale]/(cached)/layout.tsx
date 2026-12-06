import { SiteFrame, siteMetadata } from "@/components/layout/site-frame";

/** Pages built ahead and refreshed in the background: an API failure keeps the last good copy. */
export async function generateMetadata({ params }: LayoutProps<"/[locale]">) {
  return siteMetadata((await params).locale, "cached");
}

export default function CachedLayout({ children }: LayoutProps<"/[locale]">) {
  return <SiteFrame rendering="cached">{children}</SiteFrame>;
}
