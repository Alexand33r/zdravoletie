"use client";

import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState, ViewTransition } from "react";

import { Sparkline } from "@/components/charts/sparkline";
import { Segmented } from "@/components/ui/segmented";
import { Link } from "@/i18n/navigation";
import type { ClientSummary } from "@/lib/api/types";
import { clientLabel, formatDate, formatNumber, formatSigned } from "@/lib/format";

type SortKey = "number" | "gap" | "scans";
type SexFilter = "all" | "F" | "M";

export function ClientGrid({ clients }: { clients: readonly ClientSummary[] }) {
  const t = useTranslations("report.list");
  const report = useTranslations("report");
  const locale = useLocale();
  const [sort, setSort] = useState<SortKey>("number");
  const [sex, setSex] = useState<SexFilter>("all");
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const needle = query.trim();
    const filtered = clients.filter(
      (client) => (sex === "all" || client.sex === sex) && (needle === "" || clientLabel(client.number).includes(needle)),
    );
    const sorted = [...filtered];
    if (sort === "gap") {
      sorted.sort((a, b) => b.latest_gap - a.latest_gap);
    } else if (sort === "scans") {
      sorted.sort((a, b) => b.n_scans - a.n_scans || a.number - b.number);
    } else {
      sorted.sort((a, b) => a.number - b.number);
    }
    return sorted;
  }, [clients, sort, sex, query]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Segmented
          label={t("sortLabel")}
          value={sort}
          onChange={setSort}
          size="sm"
          options={[
            { value: "number", label: t("sort.number") },
            { value: "gap", label: t("sort.gap") },
            { value: "scans", label: t("sort.scans") },
          ]}
        />
        <Segmented
          label={t("sexLabel")}
          value={sex}
          onChange={setSex}
          size="sm"
          options={[
            { value: "all", label: t("sex.all") },
            { value: "F", label: report("sex.F") },
            { value: "M", label: report("sex.M") },
          ]}
        />
        <label className="ml-auto flex items-center gap-2 text-sm">
          <span className="text-muted">{t("find")}</span>
          <input
            inputMode="numeric"
            value={query}
            onChange={(event) => setQuery(event.target.value.replace(/\D/g, "").slice(0, 3))}
            placeholder="017"
            className="tabular border-line-strong bg-paper text-text placeholder:text-faint h-9 w-20 rounded-full border px-3.5"
          />
        </label>
      </div>

      <p className="text-muted mt-5 text-sm" aria-live="polite">
        {t("showing", { count: visible.length, total: clients.length })}
      </p>

      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visible.map((client) => (
          <motion.li key={client.client_id} layout="position" transition={{ type: "spring", stiffness: 300, damping: 34 }}>
            <Link
              href={`/report/${client.client_id}`}
              transitionTypes={["nav-forward"]}
              className="group card hover:border-sage hover:bg-keylime/60 flex h-full flex-col p-5 transition-colors duration-200"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="eyebrow">{report("client")}</p>
                  <p className="font-display text-ink text-[2.5rem] leading-none font-light">
                    <ViewTransition name={`client-${client.client_id}`} share="morph" default="none">
                      <span className="lining inline-block">{clientLabel(client.number)}</span>
                    </ViewTransition>
                  </p>
                </div>
                <div className="text-right">
                  <p className="tabular text-ink text-2xl leading-none font-light">{formatSigned(client.latest_gap, locale)}</p>
                  <p className="text-muted mt-1 text-xs">{report("yearsShort")}</p>
                </div>
              </div>

              <p className="text-muted mt-4 text-sm">
                {[
                  client.sex ? report(`sex.${client.sex}`) : null,
                  client.age !== null ? report("age", { age: formatNumber(client.age, locale, 0) }) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>

              <div className="text-muted mt-auto flex items-end justify-between gap-3 pt-5 text-xs">
                <span>
                  {t("scans", { count: client.n_scans })}
                  {client.last_scan && (
                    <>
                      <br />
                      {t("last", { date: formatDate(client.last_scan, locale, "short") })}
                    </>
                  )}
                </span>
                {client.n_scans > 1 ? (
                  <span className="text-ink flex flex-col items-end gap-1">
                    <Sparkline values={client.history} />
                    {client.change !== null && (
                      <span className="tabular text-muted">{t("change", { change: formatSigned(client.change, locale) })}</span>
                    )}
                  </span>
                ) : null}
              </div>
            </Link>
          </motion.li>
        ))}
      </ul>

      {visible.length === 0 && <p className="text-muted mt-10 text-center">{t("none")}</p>}
    </div>
  );
}
