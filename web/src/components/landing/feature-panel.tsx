"use client";

import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { type RefObject, useEffect, useRef } from "react";

import { Arrow } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { HeroFeature } from "@/lib/features";
import { formatNumber, formatSigned } from "@/lib/format";

import type { HelixRung } from "./helix-geometry";

type FeaturePanelProps = {
  rung: HelixRung;
  feature: HeroFeature;
  /** Number of rungs on the helix, for "input 3 of 88". */
  total: number;
  /** The demo client's contribution, while the helix shows the client state. */
  client: { name: string; contribution: number } | null;
  onClose: () => void;
  panelRef?: RefObject<HTMLElement | null>;
  /** Offset from the top of the hero, when the panel must move to keep clear of the selected rung. */
  top?: number | null;
};

/** Details of the helix rung a reader selected, with a way on to the population view. */
export function FeaturePanel({ rung, feature, total, client, onClose, panelRef, top = null }: FeaturePanelProps) {
  const t = useTranslations("landing.hero");
  const groups = useTranslations("groups");
  const locale = useLocale();
  const closeButton = useRef<HTMLButtonElement>(null);
  const label = feature.label;
  const note = feature.note;

  useEffect(() => {
    // The panel opens from a canvas, which holds no focus. Moving focus in lets
    // Tab reach the link, and closing hands it back to wherever it was.
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus({ preventScroll: true });
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      if (previous?.isConnected) {
        previous.focus({ preventScroll: true });
      }
    };
  }, [onClose]);

  return (
    <motion.aside
      ref={panelRef}
      aria-label={label}
      style={top === null ? undefined : { top, bottom: "auto" }}
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="bg-paper text-text absolute right-5 bottom-36 left-5 z-20 rounded-[14px] p-6 sm:left-auto sm:w-[22rem] md:right-10 md:bottom-40"
    >
      <button
        ref={closeButton}
        type="button"
        onClick={onClose}
        aria-label={t("panel.close")}
        className="text-muted hover:bg-keylime hover:text-ink absolute top-3 right-3 grid size-8 place-items-center rounded-full"
      >
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <path d="M3 3l10 10M13 3 3 13" stroke="currentColor" strokeWidth="1.500" strokeLinecap="round" />
        </svg>
      </button>
      <p className="eyebrow">{t("panel.rank", { rank: rung.rank + 1, total })}</p>
      <h2 className="display-sm mt-2 pr-8">{label}</h2>
      <dl className="tabular mt-4 space-y-1.5 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted">{t("panel.importance")}</dt>
          <dd>
            {formatNumber(rung.importance, locale, 2)} {t("years")}
          </dd>
        </div>
        {client && (
          <div className="flex justify-between gap-4">
            <dt className="text-muted">{t("panel.client", { client: client.name })}</dt>
            <dd>
              {formatSigned(client.contribution, locale, 1)} {t("years")}
            </dd>
          </div>
        )}
        <div className="flex justify-between gap-4">
          <dt className="text-muted">{t("panel.group")}</dt>
          <dd className="text-right">{groups(feature.group)}</dd>
        </div>
      </dl>
      {(note || feature.origin !== "measured") && (
        <p className="text-muted mt-3 text-sm leading-relaxed">{note ?? t(`panel.origin.${feature.origin}`)}</p>
      )}
      <Link href={`/population?color=${rung.feature}`} className="group text-ink mt-5 inline-flex items-center gap-2 text-sm font-medium">
        <span className="link-quiet">{t("panel.cta")}</span> <Arrow />
      </Link>
    </motion.aside>
  );
}
