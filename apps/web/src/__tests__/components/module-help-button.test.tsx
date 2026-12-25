// @vitest-environment jsdom
/**
 * [OP-532] The module handbook reads every text from the `handbook`
 * namespace. These tests render the help sheet against the real catalogues,
 * once per locale, and check that the structure in `lib/module-handbook.ts`
 * and the catalogue entries match one to one.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { readFileSync } from "node:fs";
import path from "node:path";

import { ModuleHelpButton } from "@/components/help/module-help-button";

let currentPath = "/risks";
vi.mock("next/navigation", () => ({
  usePathname: () => currentPath,
}));

type Tree = Record<string, unknown>;

const MESSAGES = path.join(__dirname, "../../../messages");

function read(locale: string, ns: string): Tree {
  return JSON.parse(
    readFileSync(path.join(MESSAGES, locale, `${ns}.json`), "utf8"),
  ) as Tree;
}

/** The message tree as `src/i18n/request.ts` assembles it, for two namespaces. */
function messagesFor(locale: string): Tree {
  const commonFile = read(locale, "common");
  const nested = (commonFile.common ?? {}) as Tree;
  return {
    ...commonFile,
    common: { ...commonFile, ...nested },
    handbook: read(locale, "handbook"),
  };
}

interface CatalogueModule {
  title: string;
  tagline: string;
  sections: Record<string, string>;
}

function catalogueModules(locale: string): Record<string, CatalogueModule> {
  return read(locale, "handbook").modules as Record<string, CatalogueModule>;
}

/** Renders the button on `pathname`, opens the sheet, collects i18n errors. */
function openSheet(locale: string, pathname: string) {
  currentPath = pathname;
  const errors: string[] = [];
  render(
    <NextIntlClientProvider
      locale={locale}
      messages={messagesFor(locale)}
      onError={(e) => errors.push(e.message)}
    >
      <ModuleHelpButton />
    </NextIntlClientProvider>,
  );
  const button = screen.queryByRole("button", {
    name: locale === "de" ? "Modul-Handbuch öffnen" : "Open module handbook",
  });
  if (button) fireEvent.click(button);
  return { button, errors };
}

afterEach(() => {
  cleanup();
  currentPath = "/risks";
});

describe("ModuleHelpButton handbook texts", () => {
  it("renders the English ERM handbook from the catalogue", () => {
    const { button, errors } = openSheet("en", "/risks");
    expect(button).toBeTruthy();
    expect(screen.getByText("Enterprise Risk Management (ERM)")).toBeTruthy();
    expect(
      screen.getByText(
        "Organisation-wide identification, assessment and treatment of risks.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Purpose")).toBeTruthy();
    expect(screen.getByText("2nd line of defense")).toBeTruthy();
    expect(screen.getByText("Key settings")).toBeTruthy();
    expect(screen.getByText("ISO 31000:2018")).toBeTruthy();
    expect(screen.queryByText("Zweck")).toBeNull();
    expect(errors).toEqual([]);
  });

  it("renders the German ERM handbook from the catalogue", () => {
    const { button, errors } = openSheet("de", "/risks");
    expect(button).toBeTruthy();
    expect(
      screen.getByText(
        "Unternehmensweite Erfassung, Bewertung und Steuerung von Risiken.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("Zweck")).toBeTruthy();
    expect(screen.getByText("2. Verteidigungslinie")).toBeTruthy();
    expect(screen.getByText("Wichtige Einstellungen")).toBeTruthy();
    expect(screen.queryByText("Purpose")).toBeNull();
    expect(errors).toEqual([]);
  });

  it("translates framework badges that carry a language-specific qualifier", () => {
    openSheet("en", "/bcms");
    expect(screen.getByText("DORA Chapter III")).toBeTruthy();
    expect(screen.getByText("ISO 22301:2019")).toBeTruthy();
    cleanup();
    openSheet("de", "/bcms");
    expect(screen.getByText("DORA Kap. III")).toBeTruthy();
    expect(screen.getByText("ISO 22301:2019")).toBeTruthy();
  });

  it("hides the button on a path without a handbook", () => {
    const { button } = openSheet("en", "/settings");
    expect(button).toBeNull();
  });

  for (const locale of ["en", "de"]) {
    it(`renders every catalogue module completely in ${locale}`, () => {
      const modules = catalogueModules(locale);
      expect(Object.keys(modules).length).toBe(15);
      for (const [key, mod] of Object.entries(modules)) {
        const { button, errors } = openSheet(locale, `/${key}`);
        expect(button, key).toBeTruthy();
        expect(errors, key).toEqual([]);
        expect(screen.getByText(mod.title), key).toBeTruthy();
        // Every catalogue section is rendered, and nothing else.
        const bodies = Object.values(mod.sections);
        for (const body of bodies) expect(screen.getByText(body)).toBeTruthy();
        expect(document.querySelectorAll("section").length, key).toBe(
          bodies.length,
        );
        cleanup();
      }
    });
  }

  it("has identical module and section keys in both locales, with distinct texts", () => {
    const en = catalogueModules("en");
    const de = catalogueModules("de");
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      expect(Object.keys(de[key].sections).sort(), key).toEqual(
        Object.keys(en[key].sections).sort(),
      );
      expect(de[key].tagline, key).not.toBe(en[key].tagline);
      for (const section of Object.keys(en[key].sections))
        expect(de[key].sections[section], `${key}.${section}`).not.toBe(
          en[key].sections[section],
        );
    }
  });
});
