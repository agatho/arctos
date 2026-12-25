// @vitest-environment jsdom
//
// [OP-527] Catalogs (frameworks) carry a German name next to the English one.
// The catalog activation page, the catalog work queue and the regulation
// simulator show the German name in the German UI and the English name in
// the English UI; a catalog without a German name keeps its English one.

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const intl = vi.hoisted(() => ({ locale: "de" }));

vi.mock("next-intl", () => {
  const make = (ns?: string) => {
    const t = (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    };
    t.has = () => true;
    return t;
  };
  return { useTranslations: make, useLocale: () => intl.locale };
});

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        currentOrgId: "org-1",
        roles: [{ orgId: "org-1", role: "admin" }],
      },
    },
  }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

import CatalogActivationPage from "@/app/(dashboard)/settings/catalogs/page";
import SimulatorPage from "@/app/(dashboard)/compliance/simulator/page";
import { CatalogWorkqueue } from "@/components/catalog/catalog-workqueue";

const GDPR = {
  id: "cccccccc-0000-4000-8000-000000000001",
  name: "GDPR Legal Bases",
  nameDe: "DSGVO-Rechtsgrundlagen",
  source: "gdpr_legal_bases",
  version: "2018",
  catalogType: "reference",
  targetModules: ["dpms"],
};
const CUSTOM = {
  id: "cccccccc-0000-4000-8000-000000000002",
  name: "Custom Controls",
  nameDe: null,
  source: "custom_controls",
  version: null,
  catalogType: "control",
  targetModules: ["ics"],
};

function stubFetch(routes: Record<string, unknown>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const key = Object.keys(routes).find((k) => url.includes(k));
    return new Response(JSON.stringify(key ? routes[key] : { data: [] }), {
      status: key ? 200 : 404,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderWithClient(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  intl.locale = "de";
});

const CASES = [
  ["de", "DSGVO-Rechtsgrundlagen", "GDPR Legal Bases"],
  ["en", "GDPR Legal Bases", "DSGVO-Rechtsgrundlagen"],
] as const;

// The activation dialog lists the catalogs of one type (risk by default).
const GDPR_RISK = { ...GDPR, catalogType: "risk" };
const CUSTOM_RISK = { ...CUSTOM, catalogType: "risk" };
const option = (name: string, source: string) =>
  new RegExp(`^${name} \\(${source}\\)`);

describe("catalog activation page (OP-527)", () => {
  for (const [locale, shown, hidden] of CASES) {
    it(`shows active and available catalogs by name in ${locale}`, async () => {
      intl.locale = locale;
      stubFetch({
        "/active-catalogs": {
          data: [
            {
              id: "ac-1",
              orgId: "org-1",
              catalogType: "reference",
              catalogId: GDPR.id,
              enforcementLevel: "recommended",
              isMandatoryFromParent: false,
              activatedAt: "2026-10-01T00:00:00Z",
              catalogName: GDPR.name,
              catalogNameDe: GDPR.nameDe,
              targetModules: ["dpms"],
            },
          ],
        },
        "/api/v1/catalogs": {
          data: [GDPR_RISK, CUSTOM_RISK],
          pagination: { totalPages: 1 },
        },
      });
      render(<CatalogActivationPage />);
      expect(await screen.findByText(shown)).toBeTruthy();
      expect(screen.queryByText(hidden)).toBeNull();

      fireEvent.click(screen.getByText("catalogs.enforcement.activateCatalog"));
      expect(
        await screen.findByText(option(shown, "gdpr_legal_bases")),
      ).toBeTruthy();
      // No German name: the English one stays.
      expect(
        screen.getByText(option("Custom Controls", "custom_controls")),
      ).toBeTruthy();
    });
  }

  it("finds a catalog by its German name in the activation search", async () => {
    intl.locale = "de";
    stubFetch({
      "/active-catalogs": { data: [] },
      "/api/v1/catalogs": {
        data: [GDPR_RISK, CUSTOM_RISK],
        pagination: { totalPages: 1 },
      },
    });
    render(<CatalogActivationPage />);
    fireEvent.click(
      await screen.findByText("catalogs.enforcement.activateCatalog"),
    );
    await screen.findByText(
      option("DSGVO-Rechtsgrundlagen", "gdpr_legal_bases"),
    );
    const search = screen
      .getAllByRole("textbox")
      .find((el) => el.getAttribute("type") !== "hidden")!;
    fireEvent.change(search, { target: { value: "rechtsgrund" } });
    expect(
      screen.getByText(option("DSGVO-Rechtsgrundlagen", "gdpr_legal_bases")),
    ).toBeTruthy();
    expect(
      screen.queryByText(option("Custom Controls", "custom_controls")),
    ).toBeNull();
  });
});

describe("catalog work queue (OP-527)", () => {
  for (const [locale, shown, hidden] of CASES) {
    it(`offers the catalog filter by name in ${locale}`, async () => {
      intl.locale = locale;
      stubFetch({
        "/api/v1/catalogs/active-entries": {
          data: [
            {
              id: "e-1",
              catalogId: GDPR.id,
              code: "Art.6.1a",
              name: "Consent",
              nameDe: "Einwilligung",
              description: null,
              descriptionDe: null,
              level: 1,
            },
          ],
          catalogs: [GDPR, CUSTOM],
          unassignedCount: 1,
        },
      });
      renderWithClient(
        <CatalogWorkqueue catalogType="control" createRoute="/controls/new" />,
      );
      fireEvent.click(
        await screen.findByText(/catalogs\.workqueue\.summaryControl/),
      );
      expect(await screen.findByText(shown)).toBeTruthy();
      expect(screen.queryByText(hidden)).toBeNull();
      expect(screen.getByText("Custom Controls")).toBeTruthy();
    });
  }
});

describe("regulation simulator (OP-527)", () => {
  for (const [locale, shown, hidden] of CASES) {
    it(`lists the frameworks by name in ${locale} and pre-fills the regulation name`, async () => {
      intl.locale = locale;
      stubFetch({
        "/api/v1/catalogs?type=control": { data: [GDPR, CUSTOM] },
      });
      renderWithClient(<SimulatorPage />);
      expect(await screen.findByText(shown)).toBeTruthy();
      expect(screen.queryByText(hidden)).toBeNull();

      fireEvent.change(screen.getByLabelText("simulator.framework"), {
        target: { value: GDPR.id },
      });
      expect(
        (screen.getByLabelText("simulator.regulationName") as HTMLInputElement)
          .value,
      ).toBe(shown);
    });
  }
});
