// [OP-497] The reader-facing text of a failed API request.
//
// Problem bodies carry English protocol text (`title`, `detail`) plus stable
// machine codes (`code`, `detailCode`, `detailParams`; see lib/api-errors.ts).
// This module turns an error into the sentence a page shows, in the reader's
// language, in this order:
//
//   1. `apiErrors.details.<detailCode>` — the specific explanation
//      ("A record with these values already exists."), else
//      `apiErrors.details.<code>` for a route's own domain code
//      (`already_accepted`),
//   2. `apiErrors.titles.<code>` when the code says something the page
//      cannot know (module disabled, signed out, rate limited, database
//      unavailable, ...),
//   3. the page's own fallback ("Saving failed"),
//   4. `apiErrors.titles.<code>` for the generic codes, then the title of
//      the HTTP status ("The entry was not found."),
//   5. `apiErrors.titles.unknown`.
//
// [OP-506] The server's `detail`/`error` text is never shown. About 970
// routes answer with ad-hoc English (some German) prose; a reader must not
// see it. A route whose explanation matters gives it a `detailCode` (see
// `apiError` in lib/route-responses.ts and `classifyLegacyError` in
// lib/api-errors.ts); everything else is said by the page's fallback or the
// translated title of the status.
import { useCallback, useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { ApiRequestError } from "@/lib/api-client";

/** The part of a next-intl translator this module uses. */
interface ErrorTranslator {
  (key: string, params?: Record<string, string | number>): string;
  has(key: string): boolean;
}

/** Codes contain only these characters; anything else is never a key. */
const CODE = /^[a-z0-9_]+$/;

/**
 * [OP-506] Codes that only restate the HTTP status. The page's own fallback
 * ("Speichern fehlgeschlagen") says more than they do, so it wins over them.
 * Every other known code (module_disabled, unauthorized, rate_limited, ...)
 * tells the reader something the page cannot, and wins over the fallback.
 */
const GENERIC_CODES = new Set([
  "validation",
  "not_found",
  "conflict",
  "unprocessable",
  "internal",
  "precondition_failed",
  "method_not_allowed",
]);

/** [OP-506] The title code of an HTTP status, for bodies without a code. */
const STATUS_CODES: Record<number, string> = {
  400: "validation",
  401: "unauthorized",
  403: "forbidden",
  404: "not_found",
  405: "method_not_allowed",
  409: "conflict",
  412: "precondition_failed",
  415: "unsupported_media_type",
  422: "unprocessable",
  429: "rate_limited",
  500: "internal",
  503: "service_unavailable",
};

function translated(
  t: ErrorTranslator,
  group: "details" | "titles",
  code: string | undefined,
  params?: Record<string, string | number>,
): string | null {
  if (!code || !CODE.test(code)) return null;
  const key = `${group}.${code}`;
  // Test doubles of `useTranslations` often omit `has`.
  if (typeof t.has !== "function" || !t.has(key)) return null;
  return t(key, params);
}

/**
 * The message for `err`, translated with `t` bound to the `apiErrors`
 * section of common.json.
 */
export function localiseApiError(
  err: unknown,
  t: ErrorTranslator,
  fallback?: string,
): string {
  if (err instanceof ApiRequestError) {
    const detail =
      translated(t, "details", err.detailCode, err.detailParams) ??
      // A route's own domain code (`already_accepted`, `legal_hold`, ...)
      // carried in `code` is explained in the same section.
      translated(t, "details", err.code, err.detailParams);
    if (detail) return detail;
    // The route's code first, then the code of the status (a body without
    // any code, or with a domain code that has no catalogue entry).
    const codes = [err.code, STATUS_CODES[err.status]].filter(
      (c): c is string => typeof c === "string",
    );
    for (const code of codes) {
      if (GENERIC_CODES.has(code)) continue;
      const specific = translated(t, "titles", code);
      if (specific) return specific;
    }
    if (fallback) return fallback;
    for (const code of codes) {
      const title = translated(t, "titles", code);
      if (title) return title;
    }
  } else if (fallback) {
    return fallback;
  }
  return t("titles.unknown");
}

/**
 * `(err, fallback?) => string` in the reader's language. The client-side
 * replacement for the former `apiErrorMessage` of lib/api-client.ts.
 */
export function useApiErrorMessage() {
  const t = useTranslations("apiErrors");
  // [OP-506] The returned function is the same object on every render, so a
  // page can list it in the dependencies of a `useCallback`/`useEffect`
  // without re-running them (test doubles of `useTranslations` return a
  // fresh translator per render). It always uses the latest translator.
  const latest = useRef(t);
  useEffect(() => {
    latest.current = t;
  }, [t]);
  return useCallback(
    (err: unknown, fallback?: string) =>
      localiseApiError(err, latest.current, fallback),
    [],
  );
}
