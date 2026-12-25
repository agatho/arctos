// @vitest-environment jsdom
//
// [OP-520] The maturity overview linked to /maturity/scorecard and
// /maturity/assessments(?moduleKey=...), neither of which had a page. The
// scorecard renders GET /maturity/scorecard (with an optional industry
// benchmark), the assessment list honours the moduleKey filter and offers
// "New assessment" to the roles POST admits, and the assessment detail
// records the result and advances the status for the roles PATCH admits.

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
    t.has = () => false;
    return t;
  };
  return { useTranslations: make, useLocale: () => "en" };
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

const nav = vi.hoisted(() => ({
  search: "",
  replace: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace, back: vi.fn() }),
  usePathname: () => "/maturity/assessments",
  useSearchParams: () => new URLSearchParams(nav.search),
  useParams: () => ({ id: "a0000000-0000-4000-8000-000000000001" }),
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const ASSESSMENT = {
  id: "a0000000-0000-4000-8000-000000000001",
  moduleKey: "isms",
  status: "draft",
  level: null,
  overallScore: null,
  criteriaScores: [
    {
      criterionId: "C1",
      criterionName: "Policy coverage",
      score: 3,
      notes: "Two policies outdated",
    },
  ],
  findings: [
    {
      title: "Missing access review",
      description: "No review in the last year",
      severity: "high",
    },
  ],
  recommendations: [],
  periodStart: "2026-01-01T00:00:00.000Z",
  periodEnd: "2026-06-30T00:00:00.000Z",
  approvedAt: null,
  createdAt: "2026-07-01T00:00:00.000Z",
};

const state = vi.hoisted(() => ({ failStatus: 0 }));

const json = (body: unknown, status: number) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method === "POST") return json({ data: ASSESSMENT }, 201);
    if (init?.method === "PATCH") return json({ data: ASSESSMENT }, 200);
    if (state.failStatus) return json({ error: "boom" }, state.failStatus);
    if (url.startsWith("/api/v1/maturity/scorecard")) {
      const withBenchmark = url.includes("compareBenchmark=true");
      return json(
        {
          data: {
            modules: [
              {
                moduleKey: "isms",
                currentLevel: "managed",
                targetLevel: "defined",
                targetDate: "2027-03-31T00:00:00.000Z",
                scoreBreakdown: {},
                lastCalculatedAt: null,
              },
            ],
            benchmarks: withBenchmark
              ? {
                  isms: {
                    avgScore: "2.75",
                    medianScore: "3.00",
                    p25Score: "2.00",
                    p75Score: "3.50",
                    participantCount: 12,
                  },
                }
              : undefined,
            generatedAt: "2026-10-31T09:00:00.000Z",
          },
        },
        200,
      );
    }
    if (url.startsWith(`/api/v1/maturity/assessments/${ASSESSMENT.id}`))
      return json({ data: ASSESSMENT }, 200);
    if (url.startsWith("/api/v1/maturity/assessments"))
      return json(
        {
          data: [ASSESSMENT],
          pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
        },
        200,
      );
    return json({ data: [] }, 200);
  },
);

const bodyOf = (method: string) => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === method);
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

function renderWithQuery(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{node}</QueryClientProvider>,
  );
}

const change = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  nav.replace.mockClear();
  nav.search = "";
  session.role = "risk_manager";
  state.failStatus = 0;
});
afterEach(cleanup);

describe("maturity scorecard", () => {
  async function renderScorecard() {
    const { default: Page } =
      await import("@/app/(dashboard)/maturity/scorecard/page");
    return renderWithQuery(<Page />);
  }

  it("renders the module rows without a benchmark by default", async () => {
    await renderScorecard();
    expect(await screen.findByText("managed")).toBeTruthy();
    expect(screen.getByText("defined")).toBeTruthy();
    const link = screen.getByText("isms").closest("a");
    expect(link?.getAttribute("href")).toBe(
      "/maturity/assessments?moduleKey=isms",
    );
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "/api/v1/maturity/scorecard",
    );
    expect(
      screen.queryByText("benchmarking.scorecard.benchmarkAvg"),
    ).toBeNull();
  });

  it("asks for and shows the industry benchmark when one is chosen", async () => {
    await renderScorecard();
    await screen.findByText("managed");
    change(/^benchmarking\.scorecard\.compareBenchmark/, "technology");
    expect(
      await screen.findByText("benchmarking.scorecard.benchmarkAvg"),
    ).toBeTruthy();
    expect(screen.getByText("2.75")).toBeTruthy();
    expect(
      fetchMock.mock.calls.some(
        ([u]) =>
          String(u) ===
          "/api/v1/maturity/scorecard?compareBenchmark=true&industry=technology",
      ),
    ).toBe(true);
  });

  it("shows an error state when the load fails", async () => {
    state.failStatus = 500;
    await renderScorecard();
    expect(
      (await screen.findAllByText("benchmarking.scorecard.loadFailed")).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("benchmarking.scorecard.empty")).toBeNull();
  });
});

// The module label also appears as a filter option; the row's is the link.
const detailLink = () =>
  waitFor(() => {
    const link = screen
      .getAllByText("isms")
      .map((el) => el.closest("a"))
      .find((a) => a !== null);
    if (!link) throw new Error("no assessment row yet");
    return link;
  });

describe("maturity assessment list", () => {
  async function renderList() {
    const { default: Page } =
      await import("@/app/(dashboard)/maturity/assessments/page");
    return renderWithQuery(<Page />);
  }

  it("passes the moduleKey query filter to the API and links to the detail", async () => {
    nav.search = "moduleKey=isms";
    await renderList();
    const link = await detailLink();
    expect(link?.getAttribute("href")).toBe(
      `/maturity/assessments/${ASSESSMENT.id}`,
    );
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "/api/v1/maturity/assessments?page=1&limit=50&moduleKey=isms",
    );
    expect(
      (
        screen.getByLabelText(
          "benchmarking.assessments.moduleFilter",
        ) as HTMLSelectElement
      ).value,
    ).toBe("isms");
  });

  it("ignores an unknown moduleKey instead of sending it", async () => {
    nav.search = "moduleKey=nonsense";
    await renderList();
    await detailLink();
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "/api/v1/maturity/assessments?page=1&limit=50",
    );
  });

  it("writes a changed filter to the URL", async () => {
    await renderList();
    await detailLink();
    change(/^benchmarking\.assessments\.statusFilter$/, "approved");
    expect(nav.replace).toHaveBeenCalledWith(
      "/maturity/assessments?status=approved",
    );
  });

  it("shows an error state when the load fails", async () => {
    state.failStatus = 500;
    await renderList();
    expect(
      (await screen.findAllByText("benchmarking.assessments.loadFailed"))
        .length,
    ).toBeGreaterThan(0);
    expect(screen.queryByText("benchmarking.assessments.empty")).toBeNull();
  });

  it("starts an assessment with module, period and criteria", async () => {
    nav.search = "moduleKey=bcms";
    await renderList();
    fireEvent.click(await screen.findByText("benchmarking.assessments.create"));

    change(/^benchmarking\.assessmentForm\.periodStart$/, "2026-01-01");
    change(/^benchmarking\.assessmentForm\.periodEnd$/, "2026-06-30");
    fireEvent.click(
      screen.getByText("benchmarking.assessmentForm.addCriterion"),
    );
    change(/criterionName\(\{"n":1\}\)$/, " Exercise cadence ");
    change(/criterionScore\(\{"n":1\}\)$/, "2.5");
    change(/criterionNotes\(\{"n":1\}\)$/, "Annual only");
    fireEvent.click(screen.getByText("benchmarking.assessmentForm.create"));

    await waitFor(() =>
      expect(bodyOf("POST")).toEqual({
        moduleKey: "bcms",
        periodStart: "2026-01-01T00:00:00.000Z",
        periodEnd: "2026-06-30T00:00:00.000Z",
        criteriaScores: [
          {
            criterionId: "C1",
            criterionName: "Exercise cadence",
            score: 2.5,
            notes: "Annual only",
          },
        ],
      }),
    );
  });

  it("opens the create dialog for ?new=1", async () => {
    nav.search = "new=1";
    await renderList();
    expect(
      await screen.findByText("benchmarking.assessmentForm.title"),
    ).toBeTruthy();
  });

  it("keeps create disabled while the period is inverted", async () => {
    await renderList();
    fireEvent.click(await screen.findByText("benchmarking.assessments.create"));
    change(/^benchmarking\.assessmentForm\.module/, "erm");
    change(/^benchmarking\.assessmentForm\.periodStart$/, "2026-06-30");
    change(/^benchmarking\.assessmentForm\.periodEnd$/, "2026-01-01");
    const create = screen
      .getByText("benchmarking.assessmentForm.create")
      .closest("button") as HTMLButtonElement;
    expect(create.disabled).toBe(true);
  });

  it("does not offer creation to a role the route does not admit", async () => {
    session.role = "viewer";
    nav.search = "new=1";
    await renderList();
    await detailLink();
    expect(screen.queryByText("benchmarking.assessments.create")).toBeNull();
    expect(screen.queryByText("benchmarking.assessmentForm.title")).toBeNull();
  });
});

describe("maturity assessment detail", () => {
  async function renderDetail() {
    const { default: Page } =
      await import("@/app/(dashboard)/maturity/assessments/[id]/page");
    return renderWithQuery(<Page />);
  }

  it("renders criteria and findings", async () => {
    await renderDetail();
    expect(await screen.findByText("Policy coverage")).toBeTruthy();
    expect(screen.getByText("Missing access review")).toBeTruthy();
    expect(
      screen.getByText("benchmarking.assessmentDetail.noRecommendations"),
    ).toBeTruthy();
  });

  it("advances the status one step", async () => {
    await renderDetail();
    fireEvent.click(
      await screen.findByText("benchmarking.assessmentDetail.start"),
    );
    await waitFor(() =>
      expect(bodyOf("PATCH")).toEqual({ status: "in_progress" }),
    );
  });

  it("records the overall score and level", async () => {
    await renderDetail();
    await screen.findByText("Policy coverage");
    change(/^benchmarking\.assessments\.score$/, "3.2");
    change(/^benchmarking\.assessments\.level/, "defined");
    fireEvent.click(
      screen.getByText("benchmarking.assessmentDetail.saveResult"),
    );
    await waitFor(() =>
      expect(bodyOf("PATCH")).toEqual({ overallScore: 3.2, level: "defined" }),
    );
  });

  it("shows not-found for a 404 and an error state for other failures", async () => {
    state.failStatus = 404;
    await renderDetail();
    expect(
      await screen.findByText("benchmarking.assessmentDetail.notFound"),
    ).toBeTruthy();
    cleanup();
    state.failStatus = 500;
    await renderDetail();
    expect(
      (await screen.findAllByText("benchmarking.assessmentDetail.loadFailed"))
        .length,
    ).toBeGreaterThan(0);
  });

  it("offers no edits to a role the route does not admit", async () => {
    session.role = "viewer";
    await renderDetail();
    await screen.findByText("Policy coverage");
    expect(
      screen.queryByText("benchmarking.assessmentDetail.start"),
    ).toBeNull();
    expect(
      screen.queryByText("benchmarking.assessmentDetail.saveResult"),
    ).toBeNull();
  });
});
