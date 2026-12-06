"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";

import { usePathname, useRouter } from "@/i18n/navigation";
import { routing, type Locale } from "@/i18n/routing";
import { cn } from "@/lib/cn";

const LABELS: Record<Locale, string> = { en: "EN", bg: "БГ" };

/** Switches language and keeps the current path and query string. */
export function LocaleSwitch({ className }: { className?: string }) {
  const t = useTranslations("nav");
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function switchTo(next: Locale) {
    if (next === locale) {
      return;
    }
    // Read at click time so the header does not need the query string to render.
    const query = window.location.search.replace(/^\?/, "");
    startTransition(() => {
      router.replace(query ? `${pathname}?${query}` : pathname, { locale: next, scroll: false });
    });
  }

  return (
    <div
      role="group"
      aria-label={t("language")}
      className={cn("inline-flex items-center text-[0.8125rem] font-medium", pending && "opacity-60", className)}
    >
      {routing.locales.map((code, index) => (
        <span key={code} className="inline-flex items-center">
          {index > 0 && (
            <span aria-hidden="true" className="mx-1.5 opacity-30">
              /
            </span>
          )}
          <button
            type="button"
            lang={code}
            aria-pressed={code === locale}
            onClick={() => switchTo(code)}
            className={cn(
              "grid h-8 min-w-8 place-items-center rounded-full px-1.5 transition-opacity",
              code === locale ? "opacity-100" : "opacity-70 hover:opacity-100",
            )}
          >
            {LABELS[code]}
          </button>
        </span>
      ))}
    </div>
  );
}
