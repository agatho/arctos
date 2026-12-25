"use client";

// Global error boundary — replaces the auto-generated `/_global-error`
// artifact. This is the App-Router successor of the former
// `src/pages/_error.tsx` shim (removed with the Next-16 migration):
// the build-time prerender of `/_global-error` runs WITHOUT the
// providers from app/layout.tsx (no next-intl, no theme, no session),
// so this component must not depend on them — plain markup, inline
// styles. global-error replaces the root layout, hence the explicit
// <html>/<body>.
//
// [OP-502] The text comes from the catalogue all the same. The component
// brings its own NextIntlClientProvider: the locale is read from the
// `NEXT_LOCALE` cookie (the visitor's explicit choice) or the browser
// language, and the matching `common.json` is loaded with a dynamic import,
// so the catalogue is fetched only when this boundary actually renders and
// never weighs on the regular page bundle.

import { useEffect, useState } from "react";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import {
  DEFAULT_LOCALE,
  matchLocale,
  type SupportedLocale,
} from "@grc/shared/locales";

type Messages = Record<string, unknown>;

function detectLocale(): SupportedLocale {
  const cookie = document.cookie
    .split("; ")
    .find((c) => c.startsWith("NEXT_LOCALE="))
    ?.split("=")[1];
  return (
    matchLocale(cookie) ?? matchLocale(navigator.language) ?? DEFAULT_LOCALE
  );
}

function loadCatalogue(locale: SupportedLocale): Promise<Messages> {
  return (
    locale === "de"
      ? import("../../messages/de/common.json")
      : import("../../messages/en/common.json")
  ).then((m) => m.default as Messages);
}

const buttonBase = {
  padding: "0.5rem 1rem",
  borderRadius: "0.5rem",
  font: "inherit",
} as const;

function GlobalErrorContent({ reset }: { reset: () => void }) {
  const t = useTranslations();
  return (
    <>
      <h1 style={{ fontSize: "2.25rem", fontWeight: 700, margin: 0 }}>
        {t("common.error")}
      </h1>
      <p style={{ marginTop: "0.5rem", color: "#4b5563" }}>
        {t("errorPages.unexpected")}
      </p>
      <div style={{ marginTop: "2rem", display: "flex", gap: "0.75rem" }}>
        <button
          type="button"
          onClick={() => reset()}
          style={{
            ...buttonBase,
            backgroundColor: "#2563eb",
            color: "white",
            border: "none",
            cursor: "pointer",
          }}
        >
          {t("common.retry")}
        </button>
        <a
          href="/dashboard"
          style={{
            ...buttonBase,
            backgroundColor: "#e5e7eb",
            color: "#111827",
            textDecoration: "none",
          }}
        >
          {t("errorPages.backToDashboard")}
        </a>
      </div>
    </>
  );
}

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [catalogue, setCatalogue] = useState<{
    locale: SupportedLocale;
    messages: Messages;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const locale = detectLocale();
    loadCatalogue(locale)
      .then((messages) => {
        if (!cancelled) setCatalogue({ locale, messages });
      })
      .catch(() => {
        // No catalogue, no words: the retry symbol below stays on screen.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <html lang={catalogue?.locale ?? DEFAULT_LOCALE}>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#f9fafb",
          padding: "1rem",
          fontFamily:
            'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
          color: "#111827",
        }}
      >
        {catalogue ? (
          <NextIntlClientProvider
            locale={catalogue.locale}
            messages={catalogue.messages}
          >
            <GlobalErrorContent reset={reset} />
          </NextIntlClientProvider>
        ) : (
          // Until the catalogue has arrived (or if it cannot be fetched at
          // all) the page offers the one action that needs no words.
          <button
            type="button"
            onClick={() => reset()}
            style={{
              ...buttonBase,
              fontSize: "1.5rem",
              backgroundColor: "#2563eb",
              color: "white",
              border: "none",
              cursor: "pointer",
            }}
          >
            ↻
          </button>
        )}
      </body>
    </html>
  );
}
