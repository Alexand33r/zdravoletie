"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";

import { ApiError, errorKind } from "@/lib/api/errors";

/** Turns a failed request into a sentence in the reader's language. */
export function useErrorText(): (error: unknown) => string {
  const t = useTranslations("errors.request");
  return useCallback((error: unknown) => t(errorKind(error), { seconds: error instanceof ApiError ? (error.retryAfter ?? 0) : 0 }), [t]);
}
