// @vitest-environment jsdom
//
// [OP-531] The auditor reads EAM. The pages that offer writes show them only
// to the roles the write routes admit; readers get the data without the
// actions:
//   - overview: the import buttons (admin);
//   - import/export: the two imports (admin), the export for everyone;
//   - governance: selection and bulk actions (admin);
//   - change requests: create (admin), and no submit/vote/decide on a record;
//   - master data lists: the create form (keywords: admin, risk_manager).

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

const session = vi.hoisted(() => ({ role: "auditor" }));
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
  useParams: () => ({ id: "acr-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/eam",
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

const ELEMENTS = [
  {
    id: "el-1",
    name: "Warehouse system",
    type: "application",
    governanceStatus: "pending_review",
  },
];

const ACR = {
  id: "acr-1",
  orgId: "org-1",
  title: "Consolidate the warehouse apps",
  description: "Merge two systems",
  changeType: "modify_element",
  affectedElementIds: ["el-1"],
  riskAssessment: "medium",
  status: "under_review",
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-01T10:00:00.000Z",
};

const posts: Array<{ url: string; body: unknown }> = [];

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method && init.method !== "GET") {
      posts.push({ url, body: JSON.parse(String(init.body ?? "null")) });
      if (url.endsWith("/governance/bulk")) {
        return json({
          data: { processedCount: 1, results: [{ success: true }] },
        });
      }
      return json({ data: {} });
    }
    if (url.includes("/api/v1/eam/elements")) return json({ data: ELEMENTS });
    if (url.endsWith("/api/v1/eam/change-requests/acr-1")) {
      return json({ data: { ...ACR, votes: [] } });
    }
    if (url.endsWith("/api/v1/eam/change-requests")) {
      return json({ data: [ACR] });
    }
    if (url.includes("/api/v1/eam/keywords")) {
      return json({ data: [{ id: "k-1", name: "Logistics", usageCount: 2 }] });
    }
    return json({ data: [] });
  },
);

function renderPage(node: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{node}</QueryClientProvider>,
  );
}

const buttonNamed = (name: string) =>
  screen.queryAllByRole("button").find((b) => b.textContent?.includes(name));

beforeEach(() => {
  session.role = "auditor";
  posts.length = 0;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("EAM overview", () => {
  it("hides the import buttons from the auditor", async () => {
    const { default: Page } = await import("@/app/(dashboard)/eam/page");
    renderPage(<Page />);
    await screen.findByText("eam.title");
    expect(buttonNamed("eam.portfolio.registerApp")).toBeUndefined();
    expect(buttonNamed("eam.import.archimateImport")).toBeUndefined();
  });

  it("shows them to the admin", async () => {
    session.role = "admin";
    const { default: Page } = await import("@/app/(dashboard)/eam/page");
    renderPage(<Page />);
    await screen.findByText("eam.title");
    expect(buttonNamed("eam.portfolio.registerApp")).toBeTruthy();
    expect(buttonNamed("eam.import.archimateImport")).toBeTruthy();
  });
});

describe("EAM import and export", () => {
  it("offers the auditor the export only", async () => {
    const { default: Page } = await import("@/app/(dashboard)/eam/import/page");
    const { container } = renderPage(<Page />);
    expect(screen.getByText("eam.import.download")).toBeTruthy();
    expect(container.querySelectorAll('input[type="file"]')).toHaveLength(0);
    expect(buttonNamed("eam.import.run")).toBeUndefined();
  });

  it("offers the admin both imports", async () => {
    session.role = "admin";
    const { default: Page } = await import("@/app/(dashboard)/eam/import/page");
    const { container } = renderPage(<Page />);
    expect(container.querySelectorAll('input[type="file"]')).toHaveLength(2);
    expect(buttonNamed("eam.import.run")).toBeTruthy();
  });
});

describe("EAM governance", () => {
  it("lists the statuses for the auditor without selection or actions", async () => {
    const { default: Page } =
      await import("@/app/(dashboard)/eam/governance/page");
    const { container } = renderPage(<Page />);
    await screen.findByText("Warehouse system");
    expect(container.querySelectorAll('input[type="checkbox"]')).toHaveLength(
      0,
    );
    expect(buttonNamed("eamGovernance.actions.approve")).toBeUndefined();
    expect(screen.queryByText("eamGovernance.page.justification")).toBeNull();
  });

  it("lets the admin approve the selected elements", async () => {
    session.role = "admin";
    const { default: Page } =
      await import("@/app/(dashboard)/eam/governance/page");
    renderPage(<Page />);
    fireEvent.click(await screen.findByLabelText("Warehouse system"));
    fireEvent.click(buttonNamed("eamGovernance.actions.approve")!);
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({
      url: "/api/v1/eam/governance/bulk",
      body: { elementIds: ["el-1"], action: "approve" },
    });
  });
});

describe("EAM change requests", () => {
  it("lists the requests for the auditor without the create button", async () => {
    const { default: Page } =
      await import("@/app/(dashboard)/eam/change-requests/page");
    renderPage(<Page />);
    await screen.findByText("Consolidate the warehouse apps");
    expect(buttonNamed("eam.changeRequests.createRequest")).toBeUndefined();
  });

  it("shows the create button to the admin", async () => {
    session.role = "admin";
    const { default: Page } =
      await import("@/app/(dashboard)/eam/change-requests/page");
    renderPage(<Page />);
    await screen.findByText("Consolidate the warehouse apps");
    expect(buttonNamed("eam.changeRequests.createRequest")).toBeTruthy();
  });

  it("shows a request under review to the auditor without a vote", async () => {
    const { default: Page } =
      await import("@/app/(dashboard)/eam/change-requests/[id]/page");
    renderPage(<Page />);
    await screen.findByText("Consolidate the warehouse apps");
    expect(buttonNamed("eam.changeRequests.detail.castVote")).toBeUndefined();
  });
});

describe("EAM master data lists", () => {
  it("shows the keywords to the auditor without the create form", async () => {
    const { default: Page } =
      await import("@/app/(dashboard)/eam/keywords/page");
    renderPage(<Page />);
    await screen.findByText("Logistics");
    expect(buttonNamed("eamCatalog.keywords.create")).toBeUndefined();
  });

  it("gives the risk manager the create form, as POST /eam/keywords does", async () => {
    session.role = "risk_manager";
    const { default: Page } =
      await import("@/app/(dashboard)/eam/keywords/page");
    renderPage(<Page />);
    await screen.findByText("Logistics");
    expect(buttonNamed("eamCatalog.keywords.create")).toBeTruthy();
  });
});
