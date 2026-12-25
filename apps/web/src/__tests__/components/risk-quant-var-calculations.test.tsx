// @vitest-environment jsdom
//
// [OP-520] /risk-quantification/var-calculations did not exist although the
// overview linked to it twice. The page lists the calculations, shows their
// percentiles, and lets admin and risk_manager (the roles of POST
// /var-calculations) queue a new one.
//
// [OP-521] The form offers the methods the engine computes and the risk
// selection, and only completed calculations show figures.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("next-intl", () => {
  const make = (ns?: string) => {
    const t = (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    };
    t.has = () => true;
    return t;
  };
  return { useTranslations: make, useLocale: () => "de" };
});

const session = vi.hoisted(() => ({ role: "risk_manager" }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        currentOrgId: "org-1",
        roles: [{ orgId: "org-1", role: session.role }],
      },
    },
  }),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/risk-quantification/var-calculations",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const RISK_A = "aaaaaaaa-1111-4111-8111-111111111111";
const RISK_B = "bbbbbbbb-1111-4111-8111-111111111111";

const CALC = {
  id: "11111111-1111-4111-8111-111111111111",
  entityLabel: "Group scope",
  methodology: "monte_carlo",
  status: "completed",
  iterations: 10000,
  riskCount: 12,
  riskIds: null,
  varP50: "50000.00",
  varP75: "75000.00",
  varP90: "90000.00",
  varP95: "125000.50",
  varP99: "199000.00",
  expectedLoss: "61000.00",
  standardDeviation: "20000.00",
  histogram: [
    { from: 0, to: 100000, share: 0.8 },
    { from: 100000, to: 200000, share: 0.2 },
  ],
  riskContributions: [
    {
      riskId: RISK_A,
      title: "Ransomware",
      expectedLoss: 45000,
      standardDeviation: 15000,
      share: 0.7377,
    },
  ],
  computedAt: "2026-10-01T10:00:00.000Z",
  error: null,
  createdAt: "2026-10-01T09:59:00.000Z",
};

const QUEUED = {
  ...CALC,
  id: "22222222-2222-4222-8222-222222222222",
  entityLabel: "Queued run",
  methodology: "fair",
  status: "pending",
  riskIds: [RISK_A, RISK_B],
  // A queued row never shows figures, even stale ones.
  varP95: "999999.00",
  expectedLoss: "888888.00",
  computedAt: null,
};

const state = vi.hoisted(() => ({
  listStatus: 200,
  methodology: "monte_carlo",
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/risk-quantification/config"))
      return json({
        data: {
          currencyCode: "EUR",
          methodology: state.methodology,
          defaultIterations: 10000,
        },
      });
    if (url.includes("/risk-quantification/fair-risks"))
      return json({
        data: [
          { id: RISK_A, title: "Ransomware", riskCategory: "cyber" },
          { id: RISK_B, title: "Supplier outage", riskCategory: "operational" },
        ],
      });
    if (url.includes("/var-calculations") && init?.method === "POST")
      return json({ data: { ...CALC, status: "pending" } }, 201);
    if (url.includes("/var-calculations")) {
      if (state.listStatus !== 200)
        return json({ error: "boom" }, state.listStatus);
      return json({
        data: [CALC, QUEUED],
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      });
    }
    return json({ data: [] });
  },
);

const postBody = () => {
  const call = fetchMock.mock.calls.find(
    ([u, init]) =>
      String(u).includes("/var-calculations") && init?.method === "POST",
  );
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/risk-quantification/var-calculations/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

const openRun = async () =>
  fireEvent.click(await screen.findByText("riskQuantification.runCalculation"));

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  session.role = "risk_manager";
  state.listStatus = 200;
  state.methodology = "monte_carlo";
});
afterEach(cleanup);

describe("VaR calculations page", () => {
  it("lists calculations with amounts in the locale and currency", async () => {
    await renderPage();
    expect(await screen.findByText("Group scope")).toBeTruthy();
    expect(screen.getByText(/125\.000,50\s€/)).toBeTruthy();
    expect(screen.getByText(/61\.000,00\s€/)).toBeTruthy();
    // The status badge, not only the filter option of the same label.
    expect(
      screen
        .getAllByText("riskQuantification.var.statusValue.completed")
        .some((el) => el.tagName !== "OPTION"),
    ).toBe(true);
    expect(screen.getByText("riskQuantification.var.scopeAll")).toBeTruthy();
  });

  it("shows the scope of a selection and no figures before the worker has run", async () => {
    await renderPage();
    expect(await screen.findByText("Queued run")).toBeTruthy();
    expect(
      screen.getByText('riskQuantification.var.scopeSelected({"count":2})'),
    ).toBeTruthy();
    expect(screen.queryByText(/999\.999/)).toBeNull();
    expect(screen.queryByText(/888\.888/)).toBeNull();
  });

  it("shows the computed percentiles, distribution and contributions in the details", async () => {
    await renderPage();
    fireEvent.click(
      (await screen.findAllByText("riskQuantification.details"))[0],
    );
    expect(
      await screen.findByText("riskQuantification.var.detailTitle"),
    ).toBeTruthy();
    expect(screen.getByText(/199\.000,00\s€/)).toBeTruthy();
    expect(screen.getByText("riskQuantification.var.p99")).toBeTruthy();
    expect(screen.getByText("Ransomware")).toBeTruthy();
    expect(screen.getByText(/45\.000,00\s€/)).toBeTruthy();
    const histogram = screen.getByRole("list", {
      name: "riskQuantification.var.histogram",
    });
    expect(histogram.querySelectorAll("li")).toHaveLength(2);
    expect(
      screen.getByText("riskQuantification.var.methodHint.monte_carlo"),
    ).toBeTruthy();
  });

  it("shows an error, not an empty list, when the load fails", async () => {
    state.listStatus = 500;
    await renderPage();
    expect(await screen.findByText("common.errorTitle")).toBeTruthy();
    expect(screen.queryByText("riskQuantification.noCalculations")).toBeNull();
  });

  it("queues a Monte Carlo calculation over the selected risks", async () => {
    await renderPage();
    await openRun();
    fireEvent.change(screen.getByLabelText(/riskQuantification\.var\.entity/), {
      target: { value: " Subsidiary North " },
    });
    fireEvent.change(screen.getByLabelText(/^riskQuantification\.iterations/), {
      target: { value: "20000" },
    });
    fireEvent.click(
      screen.getByLabelText("riskQuantification.var.scopeChoose"),
    );
    fireEvent.click(await screen.findByLabelText("Supplier outage"));
    fireEvent.click(screen.getByText("riskQuantification.var.start"));
    await waitFor(() =>
      expect(postBody()).toEqual({
        entityLabel: "Subsidiary North",
        methodology: "monte_carlo",
        iterations: 20000,
        riskIds: [RISK_B],
      }),
    );
  });

  it("sends no iteration count for the analytical method", async () => {
    await renderPage();
    await openRun();
    fireEvent.change(
      screen.getByLabelText(/^riskQuantification\.methodology/),
      { target: { value: "fair" } },
    );
    expect(
      screen.queryByLabelText(/^riskQuantification\.iterations/),
    ).toBeNull();
    expect(
      screen.getByText("riskQuantification.var.methodHint.fair"),
    ).toBeTruthy();
    fireEvent.click(screen.getByText("riskQuantification.var.start"));
    await waitFor(() => expect(postBody()).toEqual({ methodology: "fair" }));
  });

  it("uses the configured defaults when nothing is entered", async () => {
    await renderPage();
    await openRun();
    fireEvent.click(screen.getByText("riskQuantification.var.start"));
    await waitFor(() =>
      expect(postBody()).toEqual({
        methodology: "monte_carlo",
        iterations: 10000,
      }),
    );
  });

  it("falls back to Monte Carlo when the stored setting is a removed method", async () => {
    state.methodology = "hybrid";
    await renderPage();
    await openRun();
    const select = screen.getByLabelText(
      /^riskQuantification\.methodology/,
    ) as HTMLSelectElement;
    expect(select.value).toBe("monte_carlo");
    expect(Array.from(select.options).map((o) => o.value)).toEqual([
      "monte_carlo",
      "fair",
    ]);
  });

  it("blocks an iteration count outside the schema range and an empty selection", async () => {
    await renderPage();
    await openRun();
    fireEvent.change(screen.getByLabelText(/^riskQuantification\.iterations/), {
      target: { value: "500" },
    });
    const start = screen
      .getByText("riskQuantification.var.start")
      .closest("button") as HTMLButtonElement;
    expect(start.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^riskQuantification\.iterations/), {
      target: { value: "5000" },
    });
    expect(start.disabled).toBe(false);
    fireEvent.click(
      screen.getByLabelText("riskQuantification.var.scopeChoose"),
    );
    expect(start.disabled).toBe(true);
    expect(
      screen.getByText("riskQuantification.var.selectAtLeastOne"),
    ).toBeTruthy();
  });

  it("does not offer the run to a role the route does not admit", async () => {
    session.role = "viewer";
    await renderPage();
    await screen.findByText("Group scope");
    expect(screen.queryByText("riskQuantification.runCalculation")).toBeNull();
  });
});
