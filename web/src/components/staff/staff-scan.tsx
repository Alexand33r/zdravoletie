"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { ExportDialog } from "@/components/report/export-dialog";
import { ScanReport } from "@/components/report/scan-report";
import { forgetScenario } from "@/components/report/what-if-panel";
import { Button } from "@/components/ui/button";
import { getStaffSession, scanFromLink, staffLogin, staffLogout } from "@/lib/api/client";
import { ApiError } from "@/lib/api/errors";
import type { LinkedScanResponse, Meta, StaffSession } from "@/lib/api/types";
import { featureLabel, indexFeatures } from "@/lib/features";
import { formatDate, formatNumber, formatSigned } from "@/lib/format";
import { scrollBehavior } from "@/lib/scroll";
import { useErrorText } from "@/lib/use-error-text";

const SESSION_KEY = ["staff-session"] as const;
/** What a report link looks like. A URL, so the same in every language. */
const LINK_EXAMPLE = "https://www.anovator.com/report/index.html?id=…";
const INPUT = "border-line-strong bg-paper text-text mt-1.5 h-11 w-full rounded-full border px-4";
const ALERT = "bg-raise/10 text-raise mt-4 rounded-[14px] px-4 py-3 text-sm";

function status(error: unknown): number {
  return error instanceof ApiError ? error.status : 0;
}

/**
 * Sign-in and the link form for the centre's staff. A scan opened here is a
 * real person's, so it is held in component state only: nothing is written to
 * the tab's storage, and leaving the page drops it.
 */
export function StaffScan({ meta }: { meta: Meta }) {
  const t = useTranslations("staff");
  const queryClient = useQueryClient();
  const session = useQuery({ queryKey: SESSION_KEY, queryFn: ({ signal }) => getStaffSession(signal), staleTime: 0, retry: 1 });

  function setSession(next: StaffSession) {
    queryClient.setQueryData(SESSION_KEY, next);
  }

  if (session.isPending) {
    return <p className="container-page text-muted pb-24">{t("checking")}</p>;
  }
  if (session.isError || !session.data.enabled) {
    return <p className="container-page text-muted pb-24">{t("disabled")}</p>;
  }
  return (
    <div className="container-page pb-24">
      {session.data.signed_in ? <LinkPanel meta={meta} onSignedOut={setSession} /> : <LoginForm onSignedIn={setSession} />}
    </div>
  );
}

function LoginForm({ onSignedIn }: { onSignedIn: (session: StaffSession) => void }) {
  const t = useTranslations("staff");
  const errorText = useErrorText();
  const id = useId();
  const [password, setPassword] = useState("");
  const mutation = useMutation({ mutationFn: staffLogin, onSuccess: onSignedIn });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (password) {
      mutation.mutate(password);
    }
  }

  return (
    <form onSubmit={submit} className="card max-w-md p-6 sm:p-8">
      <h2 className="display-sm">{t("login.title")}</h2>
      <label htmlFor={id} className="mt-5 block text-sm font-medium">
        {t("login.password")}
      </label>
      <input
        id={id}
        type="password"
        autoComplete="current-password"
        value={password}
        maxLength={200}
        onChange={(event) => setPassword(event.target.value)}
        className={INPUT}
      />
      {mutation.isError && (
        <p role="alert" className={ALERT}>
          {status(mutation.error) === 401 ? t("login.wrong") : errorText(mutation.error)}
        </p>
      )}
      <Button type="submit" className="mt-6" disabled={!password || mutation.isPending}>
        {mutation.isPending ? t("login.working") : t("login.submit")}
      </Button>
    </form>
  );
}

function LinkPanel({ meta, onSignedOut }: { meta: Meta; onSignedOut: (session: StaffSession) => void }) {
  const t = useTranslations("staff");
  const scanText = useTranslations("scan");
  const locale = useLocale();
  const errorText = useErrorText();
  const id = useId();
  const features = indexFeatures(meta);

  const [link, setLink] = useState("");
  const [result, setResult] = useState<{ response: LinkedScanResponse; serial: number } | null>(null);
  const serial = useRef(0);
  const resultSection = useRef<HTMLElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);

  const mutation = useMutation({
    mutationFn: scanFromLink,
    onSuccess: (response) => {
      // A scenario kept under the same id belongs to the scan opened before.
      forgetScenario(response.scan.scan_id);
      serial.current += 1;
      setResult({ response, serial: serial.current });
      setLink("");
    },
    onError: (error) => {
      if (status(error) === 401) {
        onSignedOut({ enabled: true, signed_in: false });
      }
    },
  });
  const logout = useMutation({ mutationFn: staffLogout, onSuccess: onSignedOut });

  useEffect(() => {
    if (!result) {
      return;
    }
    resultSection.current?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    resultHeading.current?.focus({ preventScroll: true });
  }, [result]);

  // The sliders of a scenario are remembered per scan id. Drop them with the scan.
  useEffect(() => () => forgetScenario("link"), []);

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = link.trim();
    if (value) {
      mutation.mutate(value);
    }
  }

  function clear() {
    forgetScenario("link");
    setResult(null);
    mutation.reset();
  }

  function linkError(error: unknown): string {
    switch (status(error)) {
      case 401:
        return t("errors.expired");
      case 404:
        return t("errors.notFound");
      case 422:
        return t("errors.badLink");
      case 502:
        return t("errors.vendor");
      default:
        return errorText(error);
    }
  }

  const scan = result?.response.scan;
  const date = scan?.scanned_on ? formatDate(scan.scanned_on, locale) : null;
  const typicalError = meta.heldout.mae.mean;

  return (
    <>
      <form onSubmit={submit} className="card max-w-2xl p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h2 className="display-sm">{t("link.title")}</h2>
          <Button variant="ghost" size="sm" onClick={() => logout.mutate()} disabled={logout.isPending}>
            {t("signOut")}
          </Button>
        </div>
        <label htmlFor={id} className="mt-5 block text-sm font-medium">
          {t("link.label")}
        </label>
        <input
          id={id}
          type="text"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={link}
          maxLength={300}
          placeholder={LINK_EXAMPLE}
          aria-describedby={`${id}-hint`}
          onChange={(event) => setLink(event.target.value)}
          className={INPUT}
        />
        <p id={`${id}-hint`} className="text-muted mt-2 text-xs">
          {t("link.hint")}
        </p>
        {mutation.isError && (
          <p role="alert" className={ALERT}>
            {linkError(mutation.error)}
          </p>
        )}
        <Button type="submit" className="mt-6" disabled={!link.trim() || mutation.isPending}>
          {mutation.isPending ? t("link.working") : t("link.submit")}
        </Button>
      </form>

      {result && scan && (
        <section key={result.serial} ref={resultSection} aria-labelledby="linked-title" className="scroll-mt-4 pt-16">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow">{t("result.eyebrow")}</p>
              <h2 id="linked-title" ref={resultHeading} tabIndex={-1} className="display-lg mt-2">
                {date ? t("result.title", { date }) : t("result.titleUndated")}
              </h2>
            </div>
            <div className="no-print flex flex-wrap gap-3">
              <Button variant="ghost" onClick={clear}>
                {t("result.clear")}
              </Button>
              <ExportDialog
                key={`${result.serial}-${locale}`}
                scan={scan}
                defaultLabel={date ? t("result.pdfLabel", { date }) : t("result.titleUndated")}
                fileName="zdravoletie_report_scan.pdf"
              />
            </div>
          </div>

          <p className="bg-keylime text-ink mt-6 inline-block rounded-[14px] px-4 py-2.5 text-sm">{t("result.real")}</p>
          {result.response.may_be_in_training && (
            <p className="bg-raise/10 text-raise mt-3 max-w-3xl rounded-[14px] px-4 py-2.5 text-sm">{t("result.inTraining")}</p>
          )}

          <ul className="mt-6 max-w-3xl space-y-1.5">
            {result.response.reported_body_age !== null && (
              <li>
                {scan.age !== null && scan.reported_gap !== null
                  ? t("result.printed", {
                      bodyAge: formatNumber(result.response.reported_body_age, locale, 0),
                      age: formatNumber(scan.age, locale, 0),
                      gap: formatSigned(scan.reported_gap, locale),
                    })
                  : t("result.printedNoAge", { bodyAge: formatNumber(result.response.reported_body_age, locale, 0) })}
              </li>
            )}
            {scan.reported_gap !== null && (
              <li>
                {t("result.estimate", {
                  gap: formatSigned(scan.prediction.age_gap, locale),
                  difference: formatNumber(Math.abs(scan.prediction.age_gap - scan.reported_gap), locale),
                  error: formatNumber(typicalError, locale),
                })}
              </li>
            )}
          </ul>

          <ul className="text-muted mt-4 space-y-1.5 text-sm">
            <li>{scanText("result.imputed", { count: scan.prediction.imputed.length, total: meta.model.n_features })}</li>
            {result.response.completed.length > 0 && (
              <li>
                {scanText("result.completed", {
                  inputs: result.response.completed.map((name) => featureLabel(features.get(name), name, locale)).join(", "),
                })}
              </li>
            )}
            {result.response.warnings.length > 0 && (
              <li className="text-raise">
                {scanText("result.warnings", {
                  inputs: result.response.warnings
                    .map((warning) => featureLabel(features.get(warning.feature), warning.feature, locale))
                    .join(", "),
                })}
              </li>
            )}
          </ul>

          <div className="mt-8">
            <ScanReport key={`link-${result.serial}`} scan={scan} meta={meta} warnings={result.response.warnings} />
          </div>
        </section>
      )}
    </>
  );
}
