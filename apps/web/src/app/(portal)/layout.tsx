import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { LocaleSwitcher } from "@/components/layout/locale-switcher";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] The title of the browser tab is UI text
 * too. It was a static constant hard-wired to English — in a product whose
 * default language is German. Unlike a `metadata` object,
 * `generateMetadata` can read the locale of the request.
 */
export async function generateMetadata() {
  // Separate binding name: `scripts/audit-i18n-usage.mjs` tracks ONE binding
  // per identifier per file. Two `const t` with different namespaces in the
  // same file no longer resolve unambiguously for the detector — nor for
  // the next reader.
  const tPortal = await getTranslations("portal");
  return { title: tPortal("documentTitle") };
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] The frame of all portal pages.
 *
 * Two changes: the labels come from the catalogue instead of from the
 * source code, and the frame now carries a language selector. The second
 * point is the more important one — visitors of these pages are NOT logged
 * in, and the `NEXT_LOCALE` cookie, from which `src/i18n/request.ts`
 * derives the locale, is otherwise only set when the user profile is
 * saved. Without the selector the language of these pages is immutably
 * German for an external visitor. See `components/layout/locale-switcher.tsx`.
 */
export default async function PortalLayout({
  children,
}: {
  children: ReactNode;
}) {
  const t = await getTranslations();
  return (
    <div className="bg-white min-h-screen flex flex-col">
      {/* Minimal header with ARCTOS logo */}
      <header className="border-b border-gray-100 bg-white px-6 py-4">
        <div className="mx-auto max-w-3xl flex items-center gap-3">
          <div className="flex items-center gap-2">
            <div className="h-8 w-8 rounded-lg bg-blue-600 flex items-center justify-center">
              <span className="text-white font-bold text-sm">A</span>
            </div>
            <span className="text-lg font-semibold text-gray-900">
              {t("app.name")}
            </span>
          </div>
          <span className="text-xs text-gray-400">{t("portal.title")}</span>
          <div className="ml-auto">
            <LocaleSwitcher />
          </div>
        </div>
      </header>

      {/* Main content — centered, max-width 800px */}
      <main className="flex-1 mx-auto w-full max-w-3xl px-4 py-8 md:px-6">
        {children}
      </main>

      {/* Minimal footer */}
      <footer className="border-t border-gray-100 bg-white px-6 py-4">
        <div className="mx-auto max-w-3xl text-center text-xs text-gray-400">
          {t("portal.poweredBy")}
        </div>
      </footer>
    </div>
  );
}
