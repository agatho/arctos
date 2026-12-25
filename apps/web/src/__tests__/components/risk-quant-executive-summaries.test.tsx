// @vitest-environment jsdom
//
// [OP-520] /risk-quantification/executive-summaries did not exist although
// the overview linked to it. The page lists the board summaries, shows one
// in full, and lets admin and risk_manager (the roles of POST, PATCH and the
// PDF export) write, finalise and archive them.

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

const session = vi.hoisted(() => ({ role: "admin" }));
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
  usePathname: () => "/risk-quantification/executive-summaries",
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

const RISK_ID = "55555555-5555-4555-8555-555555555555";
const DRAFT = {
  id: "66666666-6666-4666-8666-666666666666",
  title: "Board report Q3",
  periodLabel: "Q3 2026",
  status: "draft",
  executiveSummary: "Exposure fell in the quarter.",
  topRisks: [
    {
      riskId: RISK_ID,
      title: "Data centre outage",
      exposure: 480000,
      trend: "down",
    },
  ],
  keyMetrics: { openRisks: 42 },
  recommendations: [
    {
      title: "Second site",
      description: "Fund a second site",
      priority: "high",
    },
  ],
  createdAt: "2026-10-01T08:00:00.000Z",
  updatedAt: "2026-10-02T08:00:00.000Z",
};

const state = vi.hoisted(() => ({ listStatus: 200, rowStatus: "draft" }));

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
    if (url.includes("/api/v1/risks"))
      return json({ data: [{ id: RISK_ID, title: "Data centre outage" }] });
    if (url.includes("/executive-summaries") && init?.method)
      return json({ data: DRAFT }, init.method === "POST" ? 201 : 200);
    if (url.includes("/executive-summaries")) {
      if (state.listStatus !== 200)
        return json({ error: "boom" }, state.listStatus);
      return json({
        data: [{ ...DRAFT, status: state.rowStatus }],
        pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });
    }
    return json({ data: [] });
  },
);

const callOf = (method: string) =>
  fetchMock.mock.calls.find(
    ([u, init]) =>
      String(u).includes("/executive-summaries") && init?.method === method,
  );
const bodyOf = (method: string) => {
  const call = callOf(method);
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/risk-quantification/executive-summaries/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

const change = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  session.role = "admin";
  state.listStatus = 200;
  state.rowStatus = "draft";
});
afterEach(cleanup);

describe("executive summaries page", () => {
  it("lists the summaries", async () => {
    await renderPage();
    expect(await screen.findByText("Board report Q3")).toBeTruthy();
    expect(screen.getByText("Q3 2026")).toBeTruthy();
  });

  it("shows a summary in full with exposure in the locale and currency", async () => {
    await renderPage();
    fireEvent.click(await screen.findByText("riskQuantification.details"));
    expect(
      await screen.findByText("Exposure fell in the quarter."),
    ).toBeTruthy();
    expect(screen.getByText(/480\.000,00\s€/)).toBeTruthy();
    expect(
      screen.getByText("riskQuantification.boardExport.trendValue.down"),
    ).toBeTruthy();
    expect(screen.getByText("Fund a second site")).toBeTruthy();
  });

  it("shows an error, not an empty list, when the load fails", async () => {
    state.listStatus = 500;
    await renderPage();
    expect(await screen.findByText("common.errorTitle")).toBeTruthy();
    expect(screen.queryByText("riskQuantification.summaries.empty")).toBeNull();
  });

  it("finalises a draft", async () => {
    await renderPage();
    fireEvent.click(await screen.findByText("riskQuantification.details"));
    fireEvent.click(
      await screen.findByText(
        "riskQuantification.summaries.transitionTo.final",
      ),
    );
    await waitFor(() => expect(bodyOf("PATCH")).toEqual({ status: "final" }));
    expect(String(callOf("PATCH")?.[0])).toContain(
      `/executive-summaries/${DRAFT.id}`,
    );
  });

  // [OP-521] The buttons follow the server's transition table: a final
  // summary can only be archived, an archived one not changed at all, and
  // neither can be edited.
  it("offers only archiving for a final summary", async () => {
    state.rowStatus = "final";
    await renderPage();
    fireEvent.click(await screen.findByText("riskQuantification.details"));
    fireEvent.click(
      await screen.findByText(
        "riskQuantification.summaries.transitionTo.archived",
      ),
    );
    await waitFor(() =>
      expect(bodyOf("PATCH")).toEqual({ status: "archived" }),
    );
    expect(screen.queryByText("riskQuantification.summaries.edit")).toBeNull();
    expect(
      screen.queryByText("riskQuantification.summaries.transitionTo.final"),
    ).toBeNull();
  });

  it("offers no status change and no edit for an archived summary", async () => {
    state.rowStatus = "archived";
    await renderPage();
    fireEvent.click(await screen.findByText("riskQuantification.details"));
    await screen.findByText("riskQuantification.summaries.exportThisPdf");
    expect(screen.queryByText("riskQuantification.summaries.edit")).toBeNull();
    expect(
      screen.queryByText(/riskQuantification\.summaries\.transitionTo/),
    ).toBeNull();
  });

  it("creates a summary with a top risk and a recommendation", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByText("riskQuantification.summaries.create"),
    );
    change(/^riskQuantification\.boardExport\.title$/, " Board report Q4 ");
    change(/^riskQuantification\.boardExport\.period$/, "Q4 2026");
    change(
      /^riskQuantification\.boardExport\.executiveSummary$/,
      "Stable quarter.",
    );
    fireEvent.click(
      screen.getByText("riskQuantification.summaries.addTopRisk"),
    );
    await screen.findByRole("option", { name: "Data centre outage" });
    change(/^riskQuantification\.boardExport\.risk/, RISK_ID);
    change(/^riskQuantification\.boardExport\.exposure$/, "300000");
    change(/^riskQuantification\.boardExport\.trend/, "up");
    fireEvent.click(
      screen.getByText("riskQuantification.summaries.addRecommendation"),
    );
    change(
      /^riskQuantification\.summaries\.recommendationTitle$/,
      "Review insurance",
    );
    change(/^riskQuantification\.boardExport\.description$/, "Renew the cover");
    change(/^riskQuantification\.boardExport\.priority/, "critical");
    fireEvent.click(screen.getByText("riskQuantification.save"));
    await waitFor(() =>
      expect(bodyOf("POST")).toEqual({
        title: "Board report Q4",
        periodLabel: "Q4 2026",
        executiveSummary: "Stable quarter.",
        topRisks: [
          {
            riskId: RISK_ID,
            title: "Data centre outage",
            exposure: 300000,
            trend: "up",
          },
        ],
        recommendations: [
          {
            title: "Review insurance",
            description: "Renew the cover",
            priority: "critical",
          },
        ],
      }),
    );
  });

  it("offers no mutation to a role the routes do not admit", async () => {
    session.role = "viewer";
    await renderPage();
    fireEvent.click(await screen.findByText("riskQuantification.details"));
    await screen.findByText("Exposure fell in the quarter.");
    expect(
      screen.queryByText("riskQuantification.summaries.create"),
    ).toBeNull();
    expect(
      screen.queryByText("riskQuantification.summaries.transitionTo.final"),
    ).toBeNull();
    expect(
      screen.queryByText("riskQuantification.summaries.exportThisPdf"),
    ).toBeNull();
  });
});
