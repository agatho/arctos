// @vitest-environment jsdom
/**
 * [ARCTOS-FULL-2026-08-31 / Wave 6b · OP-070]
 *
 * `wave6b-surfaces.test.ts` reads source text. This file RENDERS — twice,
 * once per language — and compares what is on the screen. That is the only
 * form in which the claim of OP-070 can be refuted directly.
 *
 * Two pages, each for one of the two findings of this wave:
 *
 *   `SettingsPage`  was ALREADY bilingual via `titleDe`/`titleEn` pairs —
 *                   with ONE exception: the badge carried the finished text
 *                   "neu" ("new"), on the English page as well.
 *   `RlsAuditPage`  was the LAST screen path with a hard-wired locale.
 *                   Wave 5a had reverted its partial change there; here is
 *                   the evidence that the date now follows the locale — and
 *                   that the two columns the page is about finally carry an
 *                   accessible name.
 *
 * A WORD ON THE EVIDENCE that these checks fail against the OLD state.
 * Both pages WERE already bilingual for the user — via their own
 * mechanism. "Plattform-Einstellungen" switched to "Platform settings"
 * before as well, and the date was set to `de-DE` in the German branch and
 * to `en-US` in the English one. A check that asserts only THAT does NOT
 * fail against the old state — it is a regression guard, not evidence.
 *
 * That is why each of the two checks here also carries the assertion that
 * was WRONG before: the badge ("neu" on the English page as well) and the
 * nameless ticks of the RLS and FORCE columns. The structural evidence for
 * the fixed locale is in `wave6b-surfaces.test.ts` §2 — that is where it
 * fails.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import path from "node:path";

import { formatCurrency } from "@/lib/format-date";
import SettingsPage from "@/app/(dashboard)/settings/page";
import RlsAuditPage from "@/app/(dashboard)/admin/rls-audit/page";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useParams: () => ({}),
  usePathname: () => "/settings",
}));

const MESSAGES = path.join(__dirname, "../../../messages");

/**
 * Builds the message tree EXACTLY the way `src/i18n/request.ts` does:
 * `common.json` spread once into the root and carried once as `common`,
 * with the nested `common` node merged in. Whoever takes a shortcut here
 * tests a tree the application never sees.
 */
function messagesFor(locale: string): Record<string, unknown> {
  const read = (ns: string) =>
    JSON.parse(
      readFileSync(path.join(MESSAGES, locale, `${ns}.json`), "utf8"),
    ) as Record<string, unknown>;
  const commonFile = read("common");
  const nested = (commonFile.common ?? {}) as Record<string, unknown>;
  return {
    ...commonFile,
    common: { ...commonFile, ...nested },
    admin: read("admin"),
    aiAct: read("ai-act"),
  };
}

function renderIn(locale: string, ui: React.ReactNode) {
  // [OP-245] The pages now fetch their data via `useQuery`; in the app tree
  // the provider sits in the root layout, here the check supplies it.
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale={locale} messages={messagesFor(locale)}>
        {ui}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("[OP-070] Wave 6b — the switcher takes effect on settings and rls-audit", () => {
  it("SettingsPage: the page switches language — and now the badge does too", () => {
    renderIn("de", <SettingsPage />);
    expect(screen.getByText("Plattform-Einstellungen")).toBeTruthy();
    expect(screen.getByText("Nutzer, Rollen & Zugriff")).toBeTruthy();
    expect(screen.getByText("Sprachen & Übersetzungen")).toBeTruthy();
    // The badge: before, the table held `badge: "neu"` — the finished
    // TEXT, not its key.
    expect(screen.getByText("neu")).toBeTruthy();
    cleanup();

    renderIn("en", <SettingsPage />);
    expect(screen.getByText("Platform settings")).toBeTruthy();
    expect(screen.getByText("Users, roles & access")).toBeTruthy();
    expect(screen.getByText("Languages & translations")).toBeTruthy();
    // And the German version is really gone — the badge included.
    // THAT is the assertion that fails against the old state: an
    // English-speaking user read "NEU" ("NEW") on an otherwise fully English
    // page.
    expect(screen.getByText("new")).toBeTruthy();
    expect(screen.queryByText("Plattform-Einstellungen")).toBeNull();
    expect(screen.queryByText("neu")).toBeNull();
  });

  // ── rls-audit ────────────────────────────────────────────────────────────

  const REPORT = {
    generatedAt: "2026-12-31T12:00:00.000Z",
    counts: {
      totalTables: 617,
      tenantTables: 429,
      platformTables: 188,
      tenantsOk: 428,
      tenantsMissingRls: 1,
      tenantsMissingForce: 0,
      tenantsMissingPolicies: 0,
    },
    tables: [
      {
        tableName: "risk",
        scope: "tenant",
        rlsEnabled: false,
        rlsForced: false,
        policies: [],
        coveredCommands: [],
        status: "missing_rls",
      },
    ],
  };

  function stubFetch() {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        status: 200,
        ok: true,
        json: async () => ({ data: REPORT }),
      })),
    );
  }

  it("formatCurrency: money amounts follow the locale", () => {
    // [Wave 6b] `formatNumber` has existed since FE-HIGH-2; for MONEY there
    // was nothing — and that is exactly why 19 screen files contain
    // `new Intl.NumberFormat("de-DE", { style: "currency" })`, a form that
    // neither the detector nor the guard from Wave 5a sees (there it is
    // quantified in `wave6b-surfaces.test.ts` §8).
    //
    // The difference at stake: position of the currency sign and the
    // decimal separator. "1.234,50 €" versus "€1,234.50".
    const de = formatCurrency("de", 1234.5, "EUR");
    const en = formatCurrency("en", 1234.5, "EUR");
    expect(de).toMatch(/1\.234,50/);
    expect(en).toMatch(/1,234\.50/);
    expect(de).not.toBe(en);
    // And the null case returns the same dash as `formatNumber`, so that a
    // table does not carry two spellings for "no value".
    expect(formatCurrency("de", null, "EUR")).toBe("—");
  });

  it("RlsAuditPage: language, date and the names of the two columns", async () => {
    stubFetch();
    const { container: deBox } = renderIn("de", <RlsAuditPage />);
    await waitFor(() =>
      expect(screen.getByText("1 von 429 Mandanten-Tabellen haben Lücken")),
    );
    expect(screen.getByText("RLS-Audit")).toBeTruthy();
    expect(screen.getByText("Nur Lücken")).toBeTruthy();
    // The date follows the locale: DD.MM.YYYY. The old state reached the
    // same result here — it hard-coded `toLocaleString("de-DE")` in the
    // German branch. The conclusive evidence is therefore not this line but
    // §2 in `wave6b-surfaces.test.ts`; here it stands as a regression guard.
    expect(deBox.textContent).toMatch(/31\.12\.2026/);
    expect(deBox.textContent).not.toMatch(/12\/31\/2026/);
    // THIS fails against the old state: the ticks and crosses of the RLS and
    // FORCE columns were bare symbols without an accessible name. A screen
    // reader read "risk, tenant, (nothing), (nothing), …" — the two
    // columns this page is about in the first place were missing.
    expect(screen.getAllByLabelText("RLS fehlt").length).toBeGreaterThan(0);
    cleanup();

    stubFetch();
    const { container: enBox } = renderIn("en", <RlsAuditPage />);
    await waitFor(() =>
      expect(screen.getByText("1 of 429 tenant tables have gaps")),
    );
    expect(screen.getByText("RLS audit")).toBeTruthy();
    expect(screen.getByText("Gaps only")).toBeTruthy();
    expect(enBox.textContent).toMatch(/12\/31\/2026/);
    expect(enBox.textContent).not.toMatch(/31\.12\.2026/);
    expect(screen.getAllByLabelText("RLS missing").length).toBeGreaterThan(0);
    expect(screen.queryByText("Nur Lücken")).toBeNull();
  });
});
