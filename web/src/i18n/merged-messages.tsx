"use client";

import { NextIntlClientProvider, useLocale, useMessages } from "next-intl";
import { useMemo, type ReactNode } from "react";

import { mergeMessages, type MessageTree } from "./client-messages";

/** Adds a route's messages to the shared ones above it, so the shared ones are not sent twice. */
export function MergedMessages({ messages, children }: { messages: MessageTree; children: ReactNode }) {
  const locale = useLocale();
  const shared = useMessages() as MessageTree;
  const merged = useMemo(() => mergeMessages({ ...shared }, messages), [shared, messages]);
  return (
    <NextIntlClientProvider locale={locale} messages={merged}>
      {children}
    </NextIntlClientProvider>
  );
}
