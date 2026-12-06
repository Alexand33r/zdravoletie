"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";

import { Button } from "@/components/ui/button";

/**
 * Shown when a page cannot be rendered. An error from the server (it carries a
 * digest) is almost always the API not answering, so it reads as the same calm
 * note as the outage fallback (lib/api/outage.ts). Trying again asks the server
 * for the page anew, not just this boundary.
 */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("errors");
  const router = useRouter();
  const server = Boolean(error.digest);

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main id="main" className="container-page pt-40 pb-24">
      <p className="eyebrow">{t(server ? "apiEyebrow" : "errorEyebrow")}</p>
      <h1 className="display-md mt-3 max-w-2xl">{t(server ? "apiTitle" : "errorTitle")}</h1>
      <p className="lede mt-4 max-w-xl">{t(server ? "apiBody" : "errorBody")}</p>
      <Button
        onClick={() =>
          startTransition(() => {
            router.refresh();
            reset();
          })
        }
        className="mt-8"
      >
        {t("retry")}
      </Button>
    </main>
  );
}
