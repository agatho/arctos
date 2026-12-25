// @vitest-environment jsdom
// [OP-493] The due-diligence queue on the TPRM overview names the vendor and
// shows where the questionnaire stands; a submitted one links to the review.

import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "de",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const VENDOR_A = "aaaaaaaa-0000-4000-8000-000000000001";
const VENDOR_B = "bbbbbbbb-0000-4000-8000-000000000002";

function dashboard() {
  return {
    totalVendors: 2,
    byTier: { critical: 1, standard: 1 },
    byStatus: { active: 2 },
    lksgRelevantCount: 0,
    overdueAssessments: [],
    pendingDueDiligence: [
      {
        id: "dd-1",
        vendorId: VENDOR_A,
        vendorName: "Example Hosting",
        status: "pending",
        sentAt: "2026-10-20T10:00:00.000Z",
        sessionId: "sess-1",
        sessionStatus: "submitted",
        submittedAt: "2026-10-29T22:08:51.000Z",
      },
      {
        id: "dd-2",
        vendorId: VENDOR_B,
        vendorName: "Example Mail",
        status: "pending",
        sentAt: null,
        sessionId: null,
        sessionStatus: null,
        submittedAt: null,
      },
    ],
  };
}

async function renderPage() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ data: dashboard() }))),
  );
  const { default: TprmDashboardPage } =
    await import("@/app/(dashboard)/tprm/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <TprmDashboardPage />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("TPRM due-diligence queue", () => {
  it("shows the vendor name and the portal state instead of an id", async () => {
    await renderPage();
    expect(await screen.findByText("Example Hosting")).toBeTruthy();
    expect(screen.getByText("ddQueueState.submitted")).toBeTruthy();
    expect(screen.getByText("Example Mail")).toBeTruthy();
    expect(screen.getByText("ddQueueState.pending")).toBeTruthy();
    expect(screen.queryByText(/aaaaaaaa/)).toBeNull();
  });

  it("links a submitted questionnaire to its results, others to the vendor", async () => {
    await renderPage();
    const submitted = (await screen.findByText("Example Hosting")).closest("a");
    expect(submitted?.getAttribute("href")).toBe(
      `/tprm/vendors/${VENDOR_A}/dd/sess-1/results`,
    );
    const notSent = screen.getByText("Example Mail").closest("a");
    expect(notSent?.getAttribute("href")).toBe(`/tprm/vendors/${VENDOR_B}`);
  });
});
