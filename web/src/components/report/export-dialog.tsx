"use client";

import { useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Dialog } from "radix-ui";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { exportPdf } from "@/lib/api/client";
import type { Scan } from "@/lib/api/types";
import { useErrorText } from "@/lib/use-error-text";

type ExportDialogProps = {
  scan: Scan;
  defaultLabel: string;
  fileName: string;
};

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ExportDialog({ scan, defaultLabel, fileName }: ExportDialogProps) {
  const t = useTranslations("report.export");
  const locale = useLocale();
  const errorText = useErrorText();
  const [label, setLabel] = useState(defaultLabel);
  const [open, setOpen] = useState(false);

  const mutation = useMutation({
    mutationFn: () =>
      exportPdf({
        sex: scan.sex ?? "M",
        age: scan.age ?? undefined,
        features: scan.features,
        // The PDF prints the label as its heading, in the language of the page it was asked from.
        label: label.trim() || defaultLabel,
        locale: locale === "bg" ? "bg" : "en",
        scanned_on: scan.scanned_on,
      }),
    onSuccess: (blob) => {
      download(blob, fileName);
      setOpen(false);
    },
  });

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          mutation.reset();
        }
      }}
    >
      <Dialog.Trigger asChild>
        <Button variant="outline">{t("open")}</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="bg-ink-deep/35 fixed inset-0 z-[70] data-[state=open]:animate-[fade-in_200ms_ease-out]" />
        {/* Capped to the viewport and scrollable inside, so a phone held sideways still reaches the buttons. */}
        <Dialog.Content className="bg-paper fixed top-1/2 left-1/2 z-[71] max-h-[calc(100dvh-1.5rem)] w-[min(92vw,30rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-[14px] p-7 data-[state=open]:animate-[dialog-in_260ms_var(--ease-out-soft)]">
          <Dialog.Title className="display-sm">{t("title")}</Dialog.Title>
          <Dialog.Description className="text-muted mt-2 text-sm">{t("description")}</Dialog.Description>

          <ul className="text-text mt-5 space-y-2 text-sm">
            {(["summary", "contributions", "distribution"] as const).map((key) => (
              <li key={key} className="flex gap-3">
                <span aria-hidden="true" className="bg-ink mt-[0.6em] size-1 shrink-0 rounded-full" />
                {t(`contains.${key}`)}
              </li>
            ))}
          </ul>

          <label className="mt-6 block text-sm">
            <span className="text-muted">{t("label")}</span>
            <input
              value={label}
              maxLength={80}
              onChange={(event) => setLabel(event.target.value)}
              className="border-line-strong bg-paper text-text mt-1.5 h-11 w-full rounded-full border px-4"
            />
          </label>
          <p className="text-muted mt-2 text-xs">{t("labelHint")}</p>

          {mutation.isError && (
            <p role="alert" className="text-raise mt-4 text-sm">
              {t("error", { message: errorText(mutation.error) })}
            </p>
          )}

          <div className="mt-7 flex justify-end gap-3">
            <Dialog.Close asChild>
              <Button variant="ghost">{t("cancel")}</Button>
            </Dialog.Close>
            <Button onClick={() => mutation.mutate()} disabled={mutation.isPending}>
              {mutation.isPending ? t("working") : t("download")}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
