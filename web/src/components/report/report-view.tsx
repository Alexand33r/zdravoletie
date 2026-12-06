"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useState, ViewTransition } from "react";

import { ScanTimeline } from "@/components/charts/scan-timeline";
import { Disclosure } from "@/components/ui/disclosure";
import { Link } from "@/i18n/navigation";
import type { ClientDetail, Meta } from "@/lib/api/types";
import { clientLabel, formatDate, formatNumber, formatSigned } from "@/lib/format";

import { ExportDialog } from "./export-dialog";
import { ScanReport } from "./scan-report";

type ReportViewProps = {
  client: ClientDetail;
  meta: Meta;
  /** The scan named in the link, taken from the route on the server so the first HTML already shows it. */
  initialScanId: string | null;
};

export function ReportView({ client, meta, initialScanId }: ReportViewProps) {
  const t = useTranslations("report");
  const locale = useLocale();

  const scans = client.scans;
  // A scan picked here wins; otherwise the one named in the link; otherwise the latest.
  const [pickedScanId, setActiveScanId] = useState<string | null>(null);
  const initialScan = scans.find((scan) => scan.scan_id === initialScanId) ?? scans[scans.length - 1]!;
  const activeScanId = pickedScanId ?? initialScan.scan_id;

  const scan = scans.find((candidate) => candidate.scan_id === activeScanId) ?? initialScan;
  const errorBand = meta.heldout.mae.mean;
  const number = clientLabel(client.number);
  const scanDate = scan.scanned_on ? formatDate(scan.scanned_on, locale) : t("undated");

  const selectScan = useCallback((scanId: string) => {
    setActiveScanId(scanId);
    const url = new URL(window.location.href);
    url.searchParams.set("scan", scanId);
    window.history.replaceState(null, "", url);
  }, []);

  const history =
    scans.length > 1 ? (
      <section aria-labelledby="history-title" className="mt-4">
        <Disclosure id="history-title" eyebrow={t("history.eyebrow")} title={t("history.title", { count: scans.length })}>
          <p className="text-muted max-w-md pt-5 text-sm">{t("history.note")}</p>
          <div className="mt-6">
            <ScanTimeline
              points={scans.map((item) => ({ id: item.scan_id, date: item.scanned_on, gap: item.prediction.age_gap }))}
              activeId={scan.scan_id}
              onSelect={selectScan}
              errorBand={errorBand}
              formatSigned={(value, digits) => formatSigned(value, locale, digits)}
              formatDate={(date, style) => formatDate(date, locale, style)}
              labels={{
                title: t("history.chartTitle"),
                description: t("history.chartDescription"),
                years: t("yearsShort"),
                band: t("history.band", { error: formatNumber(errorBand, locale) }),
                scanNumber: (index) => t("history.scanNumber", { index }),
              }}
            />
          </div>
        </Disclosure>
      </section>
    ) : null;

  return (
    <div className="container-page pt-28 pb-8">
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <Link href="/report" transitionTypes={["nav-back"]} className="link-quiet text-muted text-sm">
        {t("back")}
      </Link>
      <div className="mt-5 flex flex-wrap items-end justify-between gap-x-10 gap-y-5">
        <div>
          <p className="eyebrow">{t("eyebrow")}</p>
          <h1 className="display-lg mt-2">
            {t("client")}{" "}
            <ViewTransition name={`client-${client.client_id}`} share="morph" default="none">
              <span className="lining inline-block">{number}</span>
            </ViewTransition>
          </h1>
          <p className="text-muted mt-3">
            {[
              scan.sex ? t(`sex.${scan.sex}`) : null,
              scan.age !== null ? t("age", { age: formatNumber(scan.age, locale, 0) }) : null,
              t("scanOf", { date: scanDate }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-3">
          <ExportDialog
            key={scan.scan_id}
            scan={scan}
            defaultLabel={`${t("client")} ${number}${scan.scanned_on ? `, ${scanDate}` : ""}`}
            fileName={`zdravoletie_report_${number}${scan.scanned_on ? `_${scan.scanned_on}` : ""}.pdf`}
          />
        </div>
      </div>

      <p className="bg-keylime text-ink mt-6 inline-flex max-w-full items-center gap-2.5 rounded-full px-4 py-1.5 text-[0.8125rem]">
        <span aria-hidden="true" className="bg-ink size-1.5 shrink-0 rounded-full" />
        {meta.dataset.kind === "synthetic_demo" ? t("syntheticNotice") : t("inSampleNotice")}
      </p>

      <div className="mt-10">
        <ScanReport key={scan.scan_id} scan={scan} meta={meta} />
        {/* Outside the keyed report, so the history stays open while the reader steps through scans. */}
        {history}
      </div>
    </div>
  );
}
