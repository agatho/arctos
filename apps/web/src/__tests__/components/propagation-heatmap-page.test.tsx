// @vitest-environment jsdom
//
// [OP-520] The risk propagation page linked to its heatmap, which did not
// exist. The page renders GET /api/v1/erm/propagation/heatmap as a table of
// shaded score cells with a legend and links to the source risks.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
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
        roles: [{ orgId: "org-1", role: "risk_manager" }],
      },
    },
  }),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({}),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/erm/risks/propagation/heatmap",
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

let heatmap: unknown[] = [];
let heatmapStatus = 200;

const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  if (url.endsWith("/api/v1/erm/propagation/heatmap")) {
    return heatmapStatus === 200
      ? json({ data: heatmap })
      : json({ error: "failed" }, heatmapStatus);
  }
  if (url.includes("/api/v1/organizations")) {
    return json({
      data: [
        { id: "aaaaaaaa-0000-0000-0000-000000000002", name: "North Unit" },
      ],
    });
  }
  return json({ data: [] });
});

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  heatmapStatus = 200;
  heatmap = [
    {
      orgId: "aaaaaaaa-0000-0000-0000-000000000002",
      totalPropagatedScore: 20,
      riskCount: 3,
      risks: [{ id: "risk-1", title: "Data centre outage" }],
    },
    {
      orgId: "bbbbbbbb-0000-0000-0000-000000000003",
      totalPropagatedScore: 4,
      riskCount: 1,
      risks: [],
    },
  ];
});
afterEach(cleanup);

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/erm/risks/propagation/heatmap/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

describe("propagation heatmap page", () => {
  it("renders one row per organisation with band, count and risk links", async () => {
    await renderPage();
    expect(await screen.findByText("North Unit")).toBeTruthy();
    // An organisation without a resolvable name shows its shortened id.
    expect(screen.getByText("bbbbbbbb…")).toBeTruthy();

    const link = screen.getByText("Data centre outage").closest("a");
    expect(link?.getAttribute("href")).toBe("/risks/risk-1");
    expect(screen.getByText("propagation.heatmapPage.noRisks")).toBeTruthy();

    // The highest score is "very high", 4 of 20 is "low"; both also appear
    // once in the legend.
    expect(
      screen.getAllByText(/propagation\.heatmapPage\.legend\.bands\.veryHigh/)
        .length,
    ).toBe(2);
    expect(
      screen.getAllByText(/propagation\.heatmapPage\.legend\.bands\.low/)
        .length,
    ).toBe(2);
    expect(
      screen.getAllByText(/propagation\.heatmapPage\.legend\.bands\.moderate/)
        .length,
    ).toBe(1);
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("shows an error state when the heatmap cannot be loaded", async () => {
    heatmapStatus = 500;
    await renderPage();
    expect(
      await screen.findByText("propagation.heatmapPage.loadFailed"),
    ).toBeTruthy();
    expect(screen.queryByText("propagation.heatmapPage.empty")).toBeNull();
  });

  it("explains an empty heatmap", async () => {
    heatmap = [];
    await renderPage();
    expect(
      await screen.findByText("propagation.heatmapPage.empty"),
    ).toBeTruthy();
  });
});
