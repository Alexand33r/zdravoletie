import type { Metadata, Viewport } from "next";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";

import { SiteHeader } from "@/components/layout/site-header";
import { Providers } from "@/components/providers";
import { HashDisclosure } from "@/components/ui/hash-disclosure";
import { pickMessages, SHARED_MESSAGES, type MessageTree } from "@/i18n/client-messages";
import { routing } from "@/i18n/routing";
import { SITE_URL } from "@/lib/site";

import { fontVariables } from "../fonts";

import "../globals.css";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export const viewport: Viewport = {
  themeColor: "#fffefc",
  width: "device-width",
  initialScale: 1,
};

/** The site-wide metadata that needs no API; the layouts of the two route groups add the scan count. */
export async function generateMetadata({ params }: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: t("title"), template: `%s · Zdravoletie` },
    description: t("description"),
    alternates: { languages: { en: "/en", bg: "/bg" } },
    openGraph: { title: t("title"), description: t("description"), type: "website", locale },
  };
}

/**
 * Reads nothing from the API. The footer, which shows the served model, comes
 * from the layout of each route group (SiteFrame): (cached) for the pages saved
 * and refreshed in the background, (per-request) for the one rendered per visit.
 * What an API outage does differs between the two (lib/api/outage.ts).
 */
export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }
  setRequestLocale(locale);
  const [t, messages] = await Promise.all([getTranslations({ locale, namespace: "nav" }), getMessages({ locale })]);

  return (
    <html lang={locale} className={fontVariables}>
      <body>
        {/* Only what the header and the error boundary read; each page adds its own. */}
        <NextIntlClientProvider messages={pickMessages(messages as MessageTree, SHARED_MESSAGES)}>
          <Providers>
            <a
              href="#main"
              className="focus:bg-ink focus:text-paper sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:rounded-full focus:px-4 focus:py-2"
            >
              {t("skip")}
            </a>
            <SiteHeader />
            {children}
            <HashDisclosure />
          </Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
