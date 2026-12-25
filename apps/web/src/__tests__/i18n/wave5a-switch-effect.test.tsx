// @vitest-environment jsdom
/**
 * [ARCTOS-FULL-2026-08-31 / Wave 5a · OP-070]
 *
 * OP-070 says: "The product carries two languages and a language switcher;
 * on these pages it has no effect." All other checks in this wave read
 * source text. This one RENDERS — twice, once per language — and compares
 * what is on the screen. That is the only form in which the claim of OP-070
 * can be refuted directly.
 *
 * Checked are the three building blocks with the widest reach:
 *
 *   `LegalFooter`  sits in `app/layout.tsx` and therefore under EVERY page.
 *   `DataTable`    carries 27 list views — and showed a German user an
 *                  ENGLISH frame ("No results.", "Page x of y").
 *   `LocaleSwitcher` is the switcher itself, which external visitors did
 *                  not have at all until this wave.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { readFileSync } from "node:fs";
import path from "node:path";

import { LegalFooter } from "@/components/layout/legal-footer";
import { DataTable } from "@/components/ui/data-table";
import { LocaleSwitcher } from "@/components/layout/locale-switcher";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useParams: () => ({}),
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
    dashboard: read("dashboard"),
  };
}

function renderIn(locale: string, ui: React.ReactNode) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messagesFor(locale)}>
      {ui}
    </NextIntlClientProvider>,
  );
}

afterEach(cleanup);

describe("[OP-070] The language switcher takes effect on the frame of every page", () => {
  it("LegalFooter: the legal links switch language", () => {
    renderIn("de", <LegalFooter />);
    expect(screen.getByText("Impressum")).toBeTruthy();
    expect(screen.getByText("Datenschutz")).toBeTruthy();
    cleanup();

    renderIn("en", <LegalFooter />);
    expect(screen.getByText("Imprint")).toBeTruthy();
    expect(screen.getByText("Privacy")).toBeTruthy();
    // And the German version is really gone — a fallback to DE would be
    // exactly the state OP-070 describes.
    expect(screen.queryByText("Impressum")).toBeNull();
  });

  it("LegalFooter: the year stays a year", () => {
    // ICU formats a bare `{year}` with `Intl.NumberFormat`. Were the value
    // passed as a number, the German locale would show "2.026" here. The
    // test pins down passing it as a string.
    renderIn("de", <LegalFooter />);
    const year = String(new Date().getFullYear());
    const footer = screen.getByRole("contentinfo");
    expect(footer.textContent).toContain(year);
    expect(footer.textContent).not.toContain(
      year.slice(0, 1) + "." + year.slice(1),
    );
  });

  it("DataTable: the table frame was ENGLISH and is now bilingual", () => {
    const columns = [{ accessorKey: "name", header: "Name" }];

    renderIn("de", <DataTable columns={columns} data={[]} />);
    expect(screen.getByText("Keine Einträge gefunden.")).toBeTruthy();
    // The old state: "No results." in a German-language product.
    expect(screen.queryByText("No results.")).toBeNull();
    cleanup();

    renderIn("en", <DataTable columns={columns} data={[]} />);
    expect(screen.getByText("No entries found.")).toBeTruthy();
  });

  it("DataTable: the pagination buttons carry a translated name", () => {
    const columns = [{ accessorKey: "name", header: "Name" }];

    renderIn("de", <DataTable columns={columns} data={[]} />);
    expect(screen.getByLabelText("Vorherige Seite")).toBeTruthy();
    expect(screen.getByLabelText("Nächste Seite")).toBeTruthy();
    cleanup();

    renderIn("en", <DataTable columns={columns} data={[]} />);
    expect(screen.getByLabelText("Previous page")).toBeTruthy();
  });

  it("LocaleSwitcher: offers both languages as endonyms and marks the active one", () => {
    renderIn("de", <LocaleSwitcher />);
    const de = screen.getByRole("button", { name: "Deutsch" });
    const en = screen.getByRole("button", { name: "English" });
    // Endonyms: written the same in BOTH locales, so that a visitor
    // recognises their own language even if they cannot read the current
    // interface.
    expect(de.getAttribute("aria-current")).toBe("true");
    expect(en.getAttribute("aria-current")).toBeNull();
    cleanup();

    renderIn("en", <LocaleSwitcher />);
    expect(
      screen
        .getByRole("button", { name: "English" })
        .getAttribute("aria-current"),
    ).toBe("true");
  });

  it("LocaleSwitcher: sets the cookie request.ts reads the locale from", () => {
    renderIn("de", <LocaleSwitcher />);
    screen.getByRole("button", { name: "English" }).click();
    // `src/i18n/request.ts` reads `NEXT_LOCALE` exclusively. A switcher
    // that sets any other cookie looks right and has no effect — exactly
    // the failure mode OP-070 is about.
    expect(document.cookie).toContain("NEXT_LOCALE=en");
  });
});
