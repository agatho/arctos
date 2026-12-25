// @vitest-environment jsdom
//
// [OP-531] The application list's "Quadrant view" and "Timeline view"
// switched a state nothing read. The quadrant is a table of business value
// (rows) by technical condition (columns) from
// GET /eam/applications/portfolio-quadrant; the timeline groups the
// applications by lifecycle status with their dates from
// GET /eam/applications/lifecycle-timeline. Both have empty and error states.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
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

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        currentOrgId: "org-1",
        roles: [{ orgId: "org-1", role: "auditor" }],
      },
    },
  }),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({}),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/eam/applications",
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const APPS = [
  { element: { id: "a-1", name: "Order system" }, portfolio: null },
  { element: { id: "a-2", name: "Billing" }, portfolio: null },
  { element: { id: "a-3", name: "Old archive" }, portfolio: null },
];

let quadrant: { status: number; data: unknown[] };
let timeline: { status: number; data: unknown[] };

const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.endsWith("/portfolio-quadrant")) {
    return quadrant.status === 200
      ? json({ data: quadrant.data })
      : json({ title: "x", status: quadrant.status }, quadrant.status);
  }
  if (url.endsWith("/lifecycle-timeline")) {
    return timeline.status === 200
      ? json({ data: timeline.data })
      : json({ title: "x", status: timeline.status }, timeline.status);
  }
  if (url.startsWith("/api/v1/eam/applications")) return json({ data: APPS });
  return json({ data: [] });
});

async function renderList() {
  const { default: Page } =
    await import("@/app/(dashboard)/eam/applications/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
  await screen.findByText("Order system");
}

const button = (name: string) =>
  screen.getAllByRole("button").find((b) => b.textContent === name)!;

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  quadrant = {
    status: 200,
    data: [
      {
        id: "a-1",
        name: "Order system",
        businessValue: 5,
        technicalCondition: 2,
      },
      { id: "a-2", name: "Billing", businessValue: 4, technicalCondition: 4 },
    ],
  };
  timeline = {
    status: 200,
    data: [
      {
        id: "a-1",
        name: "Order system",
        plannedIntroduction: "2019-01-01",
        goLiveDate: "2019-06-01",
        plannedEol: "2027-12-31",
        lifecycleStatus: "phase_out",
      },
      {
        id: "a-2",
        name: "Billing",
        plannedIntroduction: null,
        goLiveDate: "2021-03-01",
        plannedEol: null,
        lifecycleStatus: "active",
      },
    ],
  };
});
afterEach(cleanup);

describe("quadrant view", () => {
  it("places each application in the cell of its two scores", async () => {
    await renderList();
    fireEvent.click(button("eam.portfolio.quadrantView"));
    const table = await screen.findByRole("table");
    expect(
      button("eam.portfolio.quadrantView").getAttribute("aria-pressed"),
    ).toBe("true");
    // Rows are business value 5..1, columns technical condition 1..5.
    const rows = within(table).getAllByRole("row");
    const value5 = rows.find((r) =>
      r.textContent?.includes('eam.portfolio.quadrant.valueScore({"score":5})'),
    )!;
    const cells5 = within(value5).getAllByRole("cell");
    expect(within(cells5[1]!).getByText("Order system")).toBeTruthy();
    expect(cells5[1]!.textContent).toContain("eam.portfolio.migrate");
    const value4 = rows.find((r) =>
      r.textContent?.includes('eam.portfolio.quadrant.valueScore({"score":4})'),
    )!;
    const cells4 = within(value4).getAllByRole("cell");
    const billing = within(cells4[3]!).getByText("Billing");
    expect(billing.closest("a")?.getAttribute("href")).toBe(
      "/eam/applications/a-2",
    );
    expect(cells4[3]!.textContent).toContain("eam.portfolio.invest");
    // Column headers name the axis values.
    expect(
      within(table).getByText(
        'eam.portfolio.quadrant.conditionScore({"score":1})',
      ),
    ).toBeTruthy();
    // The third application has no scores and is counted, not hidden.
    expect(
      screen.getByText('eam.portfolio.quadrant.unscored({"count":1})'),
    ).toBeTruthy();
    // The list is not shown alongside.
    expect(screen.queryByText("Old archive")).toBeNull();
  });

  it("says when no application has both scores", async () => {
    quadrant.data = [];
    await renderList();
    fireEvent.click(button("eam.portfolio.quadrantView"));
    expect(
      await screen.findByText("eam.portfolio.quadrant.empty"),
    ).toBeTruthy();
  });

  it("shows an error when the data cannot be loaded", async () => {
    quadrant.status = 500;
    await renderList();
    fireEvent.click(button("eam.portfolio.quadrantView"));
    expect(await screen.findByRole("alert")).toBeTruthy();
  });
});

describe("timeline view", () => {
  it("groups the applications by lifecycle status with their dates", async () => {
    await renderList();
    fireEvent.click(button("eam.portfolio.timelineView"));
    const groups = await screen.findAllByRole("heading", { level: 2 });
    expect(groups.map((g) => g.textContent?.replace(/\s+/g, " "))).toEqual([
      "eam.values.lifecycleStatus.active (1)",
      "eam.values.lifecycleStatus.phase_out (1)",
    ]);
    const orderRow = screen.getByText("Order system").closest("tr")!;
    expect(orderRow.textContent).toContain("31.12.2027");
    expect(orderRow.textContent).toContain("01.06.2019");
    expect(screen.getByText("Billing").closest("a")?.getAttribute("href")).toBe(
      "/eam/applications/a-2",
    );
  });

  it("says when no application has portfolio data", async () => {
    timeline.data = [];
    await renderList();
    fireEvent.click(button("eam.portfolio.timelineView"));
    expect(
      await screen.findByText("eam.portfolio.timeline.empty"),
    ).toBeTruthy();
  });

  it("shows an error when the data cannot be loaded", async () => {
    timeline.status = 500;
    await renderList();
    fireEvent.click(button("eam.portfolio.timelineView"));
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("goes back to the list", async () => {
    await renderList();
    fireEvent.click(button("eam.portfolio.timelineView"));
    await screen.findAllByRole("heading", { level: 2 });
    fireEvent.click(button("eam.portfolio.listView"));
    expect(await screen.findByText("Old archive")).toBeTruthy();
  });
});
