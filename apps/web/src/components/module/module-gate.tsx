"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { ModuleKey } from "@grc/shared";
import { useModuleConfig } from "@/hooks/use-module-config";
import { ModuleTeaser } from "./module-teaser";
import { PreviewBanner } from "./preview-banner";

interface ModuleGateProps {
  moduleKey: ModuleKey;
  children: ReactNode;
}

/**
 * Conditionally renders children based on the module's UI status.
 *
 * - **enabled**  — renders children as-is
 * - **preview**  — renders a yellow banner + children (read-only context)
 * - **disabled** / **maintenance** — renders the teaser page
 * - **could not be loaded** — renders a retryable error (see below)
 */
export function ModuleGate({ moduleKey, children }: ModuleGateProps) {
  const t = useTranslations();
  const { status, loading, error, refetch } = useModuleConfig(moduleKey);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-gray-300 border-t-blue-600" />
      </div>
    );
  }

  // [ARCTOS-FULL-2026-08-31 · OP-256] A FAILED fetch is not a disabled
  // module.
  //
  // On an error `ModuleConfigProvider` returns an EMPTY list plus `error`.
  // Until now only the list was read: no entry for this key →
  // `status: "disabled"` → teaser. The application thus said "this module
  // is not enabled for your organisation" — a statement about the
  // contract — when in truth ONE request had failed, and one that can be
  // retried at that.
  //
  // Measured in E2E run 34398654753 (W22-C1-03, finding form): the fetch of
  // `/api/v1/organizations/<id>/modules` got a 429, and the detail page
  // showed the teaser with the RAW module key ("ics") for 60 seconds
  // instead of the created finding. That is the same display that OP-218
  // switched off for the still-loading session — here from the second
  // source, the error. In production it hits every gate-protected page at
  // once as soon as this one request fails once: the application then looks
  // completely unsubscribed.
  //
  // The error is a state of its own: named, with retry, and without any
  // statement about enablement. `refetch` is the provider's existing path
  // (it checks `orgId` itself).
  if (error) {
    return (
      <div
        className="flex flex-col items-center justify-center py-16 px-4 text-center"
        role="alert"
      >
        <h2 className="text-xl font-semibold text-gray-900 mb-2">
          {t("modules.unavailable.title")}
        </h2>
        <p className="text-sm text-gray-500 max-w-md mb-6">
          {t("modules.unavailable.description")}
        </p>
        <button
          onClick={() => refetch()}
          className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 transition-colors"
        >
          {t("modules.unavailable.retry")}
        </button>
      </div>
    );
  }

  if (status === "enabled") {
    return <>{children}</>;
  }

  if (status === "preview") {
    return (
      <>
        <PreviewBanner moduleKey={moduleKey} />
        {children}
      </>
    );
  }

  // disabled or maintenance
  return <ModuleTeaser moduleKey={moduleKey} />;
}
