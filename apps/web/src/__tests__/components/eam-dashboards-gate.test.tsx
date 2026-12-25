// @vitest-environment jsdom
//
// [OP-529] The portfolio optimization dashboard fetched outside its module
// gate and stored `r.data` without checking the response: with the EAM module
// switched off the route answered 404 and the page crashed into the error
// boundary. Every EAM dashboard now queries behind the gate and shows the
// error state on a failed load.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next-intl", () => {
  const make = (ns?: string) => {
    const t = (key: string) => (ns ? `${ns}.${key}` : key);
    t.has = () => true;
    return t;
  };
  return { useTranslations: make, useLocale: () => "en" };
});

const gate = vi.hoisted(() => ({ enabled: true }));
vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) =>
    gate.enabled ? <>{children}</> : <p>module-teaser</p>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

let respond: (url: string) => Response = () =>
  new Response(JSON.stringify({ data: {} }), { status: 200 });
const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
  respond(String(input)),
);

const PAGES: Record<string, () => Promise<{ default: ComponentType }>> = {
  "portfolio-optimization": () =>
    import("@/app/(dashboard)/eam/dashboards/portfolio-optimization/page"),
  "cost-management": () =>
    import("@/app/(dashboard)/eam/dashboards/cost-management/page"),
  "business-alignment": () =>
    import("@/app/(dashboard)/eam/dashboards/business-alignment/page"),
  "risk-management": () =>
    import("@/app/(dashboard)/eam/dashboards/risk-management/page"),
  "technical-alignment": () =>
    import("@/app/(dashboard)/eam/dashboards/technical-alignment/page"),
  "vulnerability-monitor": () =>
    import("@/app/(dashboard)/eam/dashboards/vulnerability-monitor/page"),
};

async function renderPage(name: string) {
  const { default: Page } = await PAGES[name]();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  gate.enabled = true;
  respond = () => new Response(JSON.stringify({ data: {} }), { status: 200 });
});
afterEach(cleanup);

describe("EAM dashboards behind the module gate", () => {
  it.each(Object.keys(PAGES))(
    "%s requests nothing while the module is off",
    async (name) => {
      gate.enabled = false;
      await renderPage(name);
      expect(screen.getByText("module-teaser")).toBeTruthy();
      await new Promise((r) => setTimeout(r, 20));
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each(Object.keys(PAGES))(
    "%s shows the error state when its route fails",
    async (name) => {
      respond = () =>
        new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
      await renderPage(name);
      expect(
        (await screen.findByRole("alert")).textContent?.includes(
          "eamDashboards.common.loadFailed",
        ),
      ).toBe(true);
    },
  );
});

describe("portfolio optimization dashboard", () => {
  it("renders labelled distributions and the health figures", async () => {
    respond = (url) =>
      new Response(
        JSON.stringify(
          url.endsWith("/health")
            ? {
                data: {
                  insufficientFunctionalFitPct: 25,
                  approachingEolPct: 10,
                  unassessedPct: 0,
                  noSixRDecisionPct: 50,
                },
              }
            : { data: { functional_fit: [{ value: "perfect", count: 3 }] } },
        ),
        { status: 200 },
      );
    await renderPage("portfolio-optimization");
    expect(
      await screen.findByText(
        "eamDashboards.portfolio.values.functional_fit.perfect",
      ),
    ).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText("25%")).toBeTruthy();
    expect(screen.getByText("50%")).toBeTruthy();
    expect(screen.getAllByText("eamDashboards.portfolio.empty").length).toBe(6);
  });

  it("shows 'not measured' instead of a percentage without applications", async () => {
    respond = (url) =>
      new Response(
        JSON.stringify(
          url.endsWith("/health")
            ? {
                data: {
                  insufficientFunctionalFitPct: null,
                  approachingEolPct: null,
                  unassessedPct: null,
                  noSixRDecisionPct: null,
                },
              }
            : { data: {} },
        ),
        { status: 200 },
      );
    await renderPage("portfolio-optimization");
    await waitFor(() =>
      expect(
        screen.getAllByText("eamDashboards.common.notMeasured").length,
      ).toBe(4),
    );
    expect(document.body.textContent).not.toMatch(/NaN|null%/);
  });
});
