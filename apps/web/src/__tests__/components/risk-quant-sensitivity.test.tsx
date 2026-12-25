// @vitest-environment jsdom
//
// [OP-520] /risk-quantification/sensitivity did not exist although the
// overview linked to it. The page lists the analyses, shows their parameter
// ranges as a tornado, and lets admin and risk_manager (the roles of POST
// /sensitivity) record a new analysis.
//
// [OP-521] The tornado and the waterfall are the computed ones; a queued
// analysis is shown as pending; parameters are factors on FAIR inputs.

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
  usePathname: () => "/risk-quantification/sensitivity",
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

const CALC_ID = "11111111-1111-4111-8111-111111111111";
const RISK_A = "aaaaaaaa-1111-4111-8111-111111111111";
const RISK_B = "bbbbbbbb-1111-4111-8111-111111111111";

const ANALYSIS = {
  id: "44444444-4444-4444-8444-444444444444",
  varCalculationId: CALC_ID,
  name: "Ransomware drivers",
  description: "Which inputs move the loss most",
  status: "completed",
  baselineVar: "100000.00",
  scenariosJson: [
    { parameter: "lef", label: "Event frequency", lowValue: 0.5, highValue: 2 },
    {
      parameter: "lm",
      label: "Loss magnitude",
      riskId: RISK_A,
      lowValue: 0.8,
      highValue: 1.2,
    },
  ],
  tornadoData: {
    methodology: "monte_carlo",
    iterations: 5000,
    confidenceLevel: 0.95,
    riskCount: 2,
    entries: [
      {
        parameter: "lef",
        label: "Event frequency",
        riskId: null,
        riskTitle: null,
        lowValue: 0.5,
        highValue: 2,
        varAtLow: 50000,
        varAtHigh: 200000,
        swing: 150000,
      },
      {
        parameter: "lm",
        label: "Loss magnitude",
        riskId: RISK_A,
        riskTitle: "Ransomware",
        lowValue: 0.8,
        highValue: 1.2,
        varAtLow: 90000,
        varAtHigh: 110000,
        swing: 20000,
      },
    ],
  },
  waterfallData: {
    baselineVar: 100000,
    finalVar: 222000,
    steps: [
      {
        parameter: "lef",
        label: "Event frequency",
        riskId: null,
        riskTitle: null,
        value: 2,
        varBefore: 100000,
        varAfter: 200000,
        delta: 100000,
      },
      {
        parameter: "lm",
        label: "Loss magnitude",
        riskId: RISK_A,
        riskTitle: "Ransomware",
        value: 1.2,
        varBefore: 200000,
        varAfter: 222000,
        delta: 22000,
      },
    ],
  },
  computedAt: "2026-10-02T08:10:00.000Z",
  createdAt: "2026-10-02T08:00:00.000Z",
};

const QUEUED = {
  ...ANALYSIS,
  id: "55555555-5555-4555-8555-555555555555",
  name: "Supplier spread",
  varCalculationId: null,
  status: "pending",
  baselineVar: null,
  tornadoData: null,
  waterfallData: null,
  computedAt: null,
};

const state = vi.hoisted(() => ({ listStatus: 200 }));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/risk-quantification/config"))
      return json({ data: { currencyCode: "EUR" } });
    if (url.includes("/risk-quantification/fair-risks"))
      return json({
        data: [
          { id: RISK_A, title: "Ransomware", riskCategory: "cyber" },
          { id: RISK_B, title: "Supplier outage", riskCategory: "operational" },
        ],
      });
    if (url.includes("/var-calculations"))
      return json({
        data: [
          {
            id: CALC_ID,
            entityLabel: "Group scope",
            methodology: "monte_carlo",
            // The calculation covers RISK_A only.
            riskIds: [RISK_A],
            createdAt: "2026-10-01T09:59:00.000Z",
          },
        ],
      });
    if (url.includes("/sensitivity") && init?.method === "POST")
      return json({ data: QUEUED }, 201);
    if (url.includes("/sensitivity")) {
      if (state.listStatus !== 200)
        return json({ error: "boom" }, state.listStatus);
      return json({
        data: [ANALYSIS, QUEUED],
        pagination: { page: 1, limit: 20, total: 2, totalPages: 1 },
      });
    }
    return json({ data: [] });
  },
);

const postBody = () => {
  const call = fetchMock.mock.calls.find(
    ([u, init]) =>
      String(u).includes("/sensitivity") && init?.method === "POST",
  );
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/risk-quantification/sensitivity/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

const change = (label: RegExp, value: string, index = 0) =>
  fireEvent.change(screen.getAllByLabelText(label)[index], {
    target: { value },
  });

const openDetails = async (index: number) =>
  fireEvent.click(
    (await screen.findAllByText("riskQuantification.details"))[index],
  );

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  session.role = "risk_manager";
  state.listStatus = 200;
});
afterEach(cleanup);

describe("sensitivity analyses page", () => {
  it("lists the analyses with their status, linked calculation and computed baseline", async () => {
    await renderPage();
    expect(await screen.findByText("Ransomware drivers")).toBeTruthy();
    expect(await screen.findByText(/^Group scope · /)).toBeTruthy();
    expect(screen.getByText(/100\.000,00\s€/)).toBeTruthy();
    expect(
      screen.getByText("riskQuantification.var.statusValue.pending"),
    ).toBeTruthy();
  });

  it("shows the computed tornado, largest swing first, and the waterfall", async () => {
    await renderPage();
    await openDetails(0);
    const tornado = await screen.findByRole("list", {
      name: "riskQuantification.tornadoDiagram",
    });
    const items = tornado.querySelectorAll("li");
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain("Event frequency");
    expect(items[0].textContent).toContain("50.000,00");
    expect(items[0].textContent).toContain("200.000,00");
    expect(items[1].textContent).toContain("Ransomware");
    const waterfall = screen.getByRole("list", {
      name: "riskQuantification.sensitivity.waterfall",
    });
    expect(waterfall.textContent).toContain("222.000,00");
    expect(
      screen.getByText("riskQuantification.methodologyValue.monte_carlo"),
    ).toBeTruthy();
  });

  // [OP-530] The details dialog was max-w-3xl: the tornado labels were
  // squeezed and the seven-column table scrolled sideways.
  it("gives the details dialog room for the table and lets labels wrap", async () => {
    await renderPage();
    await openDetails(0);
    const dialog = await screen.findByRole("dialog");
    expect(dialog.className).toContain("max-w-5xl");
    expect(dialog.className).not.toContain("max-w-3xl");
    const tornado = screen.getByRole("list", {
      name: "riskQuantification.tornadoDiagram",
    });
    const header = tornado.querySelector("li > div");
    expect(header?.className).toContain("flex-wrap");
    const amounts = header?.querySelector("span.font-mono");
    expect(amounts?.className).toContain("whitespace-nowrap");
    const table = dialog.querySelector("table");
    expect(table?.querySelectorAll("thead th")).toHaveLength(7);
    for (const cell of table?.querySelectorAll("tbody td.font-mono") ?? []) {
      expect(cell.className).toContain("whitespace-nowrap");
    }
    // The body is a grid item of the dialog; without min-w-0 the table's
    // minimum width widens the whole dialog instead of its own scroller.
    expect(dialog.querySelector(".min-w-0.space-y-4")).toBeTruthy();
  });

  it("shows a queued analysis as pending, with its inputs and no tornado", async () => {
    await renderPage();
    await openDetails(1);
    expect(
      await screen.findByText("riskQuantification.sensitivity.queuedHint"),
    ).toBeTruthy();
    expect(
      screen.queryByRole("list", { name: "riskQuantification.tornadoDiagram" }),
    ).toBeNull();
    expect(
      screen.getAllByText(/riskQuantification\.sensitivity\.enteredParameter/),
    ).toHaveLength(2);
  });

  it("shows an error, not an empty list, when the load fails", async () => {
    state.listStatus = 500;
    await renderPage();
    expect(await screen.findByText("common.errorTitle")).toBeTruthy();
    expect(
      screen.queryByText("riskQuantification.sensitivity.empty"),
    ).toBeNull();
  });

  it("records an analysis with factors on FAIR inputs", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByText("riskQuantification.sensitivity.newAnalysis"),
    );
    change(/^riskQuantification\.sensitivity\.name$/, " Supplier outage ");
    change(/^riskQuantification\.sensitivity\.varCalculation/, CALC_ID);
    change(/^riskQuantification\.sensitivity\.label$/, "Event frequency");
    change(/^riskQuantification\.sensitivity\.lowValue$/, "0.5");
    change(/^riskQuantification\.sensitivity\.highValue$/, "2");
    fireEvent.click(
      screen.getByText("riskQuantification.sensitivity.addParameter"),
    );
    change(/^riskQuantification\.sensitivity\.parameter$/, "lm_range", 1);
    change(/^riskQuantification\.sensitivity\.label$/, "Ransomware spread", 1);
    // Only the risks of the linked calculation are offered.
    const riskSelect = screen.getAllByLabelText(
      /^riskQuantification\.sensitivity\.risk$/,
    )[1] as HTMLSelectElement;
    await waitFor(() =>
      expect(Array.from(riskSelect.options).map((o) => o.value)).toEqual([
        "",
        RISK_A,
      ]),
    );
    change(/^riskQuantification\.sensitivity\.risk$/, RISK_A, 1);
    change(/^riskQuantification\.sensitivity\.lowValue$/, "0", 1);
    change(/^riskQuantification\.sensitivity\.highValue$/, "1.5", 1);
    fireEvent.click(screen.getByText("riskQuantification.save"));
    await waitFor(() =>
      expect(postBody()).toEqual({
        name: "Supplier outage",
        varCalculationId: CALC_ID,
        scenariosJson: [
          {
            parameter: "lef",
            label: "Event frequency",
            lowValue: 0.5,
            highValue: 2,
          },
          {
            parameter: "lm_range",
            label: "Ransomware spread",
            riskId: RISK_A,
            lowValue: 0,
            highValue: 1.5,
          },
        ],
      }),
    );
  });

  it("keeps save disabled while a factor range is incomplete or reversed", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByText("riskQuantification.sensitivity.newAnalysis"),
    );
    change(/^riskQuantification\.sensitivity\.name$/, "Incomplete");
    change(/^riskQuantification\.sensitivity\.label$/, "Frequency");
    const save = screen
      .getByText("riskQuantification.save")
      .closest("button") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    change(/^riskQuantification\.sensitivity\.lowValue$/, "2");
    change(/^riskQuantification\.sensitivity\.highValue$/, "1");
    expect(save.disabled).toBe(true);
    expect(
      screen.getByText(
        'riskQuantification.sensitivity.factorRange({"max":100})',
      ),
    ).toBeTruthy();
    change(/^riskQuantification\.sensitivity\.highValue$/, "3");
    expect(save.disabled).toBe(false);
  });

  it("does not offer a new analysis to a role the route does not admit", async () => {
    session.role = "auditor";
    await renderPage();
    await screen.findByText("Ransomware drivers");
    expect(
      screen.queryByText("riskQuantification.sensitivity.newAnalysis"),
    ).toBeNull();
  });
});
