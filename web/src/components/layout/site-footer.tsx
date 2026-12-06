import { getLocale, getTranslations } from "next-intl/server";

import { Link } from "@/i18n/navigation";
import type { Meta } from "@/lib/api/types";
import { formatNumber } from "@/lib/format";

import { Wordmark } from "./wordmark";

const REPOSITORY_URL = "https://github.com/Alexand33r/zdravoletie";

export async function SiteFooter({ meta }: { meta: Meta | null }) {
  const t = await getTranslations("footer");
  const nav = await getTranslations("nav");
  const staff = await getTranslations("staff");
  const locale = await getLocale();

  return (
    <footer className="border-line bg-paper mt-24 border-t">
      <div className="container-page py-14">
        {/* The framing that must stay visible on every page. */}
        <p className="font-display text-ink max-w-3xl text-2xl leading-snug font-light md:text-[1.75rem]">{t("disclaimer")}</p>

        <div className="mt-12 grid gap-10 text-sm md:grid-cols-[1.2fr_1fr_1fr]">
          <div className="text-muted space-y-4">
            <Wordmark className="text-ink" />
            <p className="max-w-sm">{t("origin")}</p>
          </div>

          <nav aria-label={t("pages")} className="space-y-2">
            <p className="eyebrow mb-3">{t("pages")}</p>
            {(["report", "scan", "population", "method", "about"] as const).map((key) => (
              <Link key={key} href={`/${key}`} className="text-ink block hover:underline">
                {nav(key)}
              </Link>
            ))}
          </nav>

          <div className="space-y-2">
            <p className="eyebrow mb-3">{t("served")}</p>
            {meta ? (
              <dl className="tabular text-muted space-y-1.5">
                <div className="flex justify-between gap-6">
                  <dt>{t("model")}</dt>
                  <dd className="text-text">{meta.model.name}</dd>
                </div>
                <div className="flex justify-between gap-6">
                  <dt>{t("heldOutError")}</dt>
                  <dd className="text-text">
                    {formatNumber(meta.heldout.mae.mean, locale, 2)} {t("years")}
                  </dd>
                </div>
                <div className="flex justify-between gap-6">
                  <dt>{t("data")}</dt>
                  <dd className="text-text">{meta.dataset.kind === "synthetic_demo" ? t("synthetic") : t("clinic")}</dd>
                </div>
                <div className="flex justify-between gap-6">
                  <dt>{t("build")}</dt>
                  <dd className="text-text">{meta.git_sha}</dd>
                </div>
              </dl>
            ) : (
              <p className="text-muted">{t("apiDown")}</p>
            )}
            <a href={REPOSITORY_URL} className="link-quiet text-ink mt-3 inline-block" rel="noreferrer" target="_blank">
              {t("source")}
            </a>
          </div>
        </div>

        <p className="text-faint mt-12 flex flex-wrap justify-between gap-x-6 gap-y-2 text-xs">
          <span>{t("credit")}</span>
          <Link href="/staff" className="link-quiet">
            {staff("footerLink")}
          </Link>
        </p>
      </div>
    </footer>
  );
}
