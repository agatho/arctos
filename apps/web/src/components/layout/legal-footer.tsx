// Legal footer — visible on every page including login/signup.
// Required so § 5 DDG and Art. 13 DSGVO links are reachable from
// anywhere without a login. Kept minimal to not interfere with app UX.
//
// [ARCTOS-FULL-2026-08-31 · OP-070] This footer sits in `app/layout.tsx`
// and is therefore rendered under EVERY page of the product — dashboard,
// sign-in, portals, legal pages. Its three labels were hard-wired in
// German, so even a user with `NEXT_LOCALE=en` saw "Imprint" and "Privacy"
// in German under every English page. Of all files in this item, this one
// has the widest reach for the smallest change, which is why it comes
// first.

"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

export function LegalFooter() {
  const t = useTranslations();
  // As a string, NOT as a number: ICU formats a bare `{year}` with
  // `Intl.NumberFormat`, and in the German locale that would give "2.026".
  const year = String(new Date().getFullYear());
  return (
    <footer className="border-t border-slate-200 bg-slate-50/50 py-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-4">
        <span>{t("footer.copyright", { year })}</span>
        <nav className="flex items-center gap-4">
          <Link
            href="/legal/imprint"
            className="hover:text-slate-700 hover:underline dark:hover:text-slate-200"
          >
            {t("footer.imprint")}
          </Link>
          <Link
            href="/legal/privacy"
            className="hover:text-slate-700 hover:underline dark:hover:text-slate-200"
          >
            {t("footer.privacy")}
          </Link>
        </nav>
      </div>
    </footer>
  );
}
