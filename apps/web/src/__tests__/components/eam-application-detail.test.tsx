// @vitest-environment jsdom
//
// [OP-531] /eam/applications/:id had no page although the application list
// linked every row there. The detail shows element, portfolio data and
// relationships; admins edit the element (PUT /eam/elements/:id) and the
// portfolio (PUT /eam/applications/:id/portfolio). The list shows load
// errors and offers "Register application" (the import) to admins only.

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
  useParams: () => ({ id: "app-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/eam/applications/app-1",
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

const ELEMENT = {
  id: "app-1",
  name: "Order system",
  description: "Takes customer orders",
  department: "Sales",
  criticality: "important",
  layer: "application",
  type: "application",
  relationships: [
    {
      id: "rel-1",
      sourceId: "app-1",
      targetId: "app-2",
      relationshipType: "flows_to",
    },
    {
      id: "rel-2",
      sourceId: "srv-1",
      targetId: "app-1",
      relationshipType: "serves",
    },
  ],
};

const PORTFOLIO = {
  vendorName: "Example Software",
  version: "4.2",
  licenseType: "saas",
  lifecycleStatus: "active",
  timeClassification: "invest",
  dataClassification: "confidential",
  plannedIntroduction: null,
  goLiveDate: "2024-01-15",
  plannedEol: null,
  businessValue: 4,
  technicalCondition: 3,
  annualCost: "12000.00",
  userCount: 250,
  costCenter: "CC-100",
};

let elementStatus = 200;
let portfolio: unknown = PORTFOLIO;
let listStatus = 200;
const writes: Array<{ url: string; method: string; body: unknown }> = [];

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method && init.method !== "GET") {
      writes.push({
        url,
        method: init.method,
        body: JSON.parse(String(init.body)),
      });
      return json({ data: {} });
    }
    if (url === "/api/v1/eam/elements/app-1") {
      return elementStatus === 200
        ? json({ data: ELEMENT })
        : json({ title: "x", status: elementStatus }, elementStatus);
    }
    if (url === "/api/v1/eam/applications/app-1/portfolio") {
      return json({ data: portfolio });
    }
    if (url.startsWith("/api/v1/eam/elements?")) {
      return json({
        data: [
          { id: "app-1", name: "Order system", type: "application" },
          { id: "app-2", name: "Billing", type: "application" },
          { id: "srv-1", name: "Host 7", type: "server" },
        ],
      });
    }
    if (url.startsWith("/api/v1/eam/applications")) {
      return listStatus === 200
        ? json({ data: [] })
        : json({ title: "x", status: listStatus }, listStatus);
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

async function renderDetail() {
  const { default: Page } =
    await import("@/app/(dashboard)/eam/applications/[id]/page");
  return renderPage(<Page />);
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  writes.length = 0;
  session.role = "admin";
  elementStatus = 200;
  portfolio = PORTFOLIO;
  listStatus = 200;
});
afterEach(cleanup);

const editButtons = () =>
  screen
    .queryAllByRole("button")
    .filter((b) => b.textContent === "eam.applicationDetail.edit");

describe("application detail", () => {
  it("shows the element, its portfolio data and its relationships", async () => {
    await renderDetail();
    expect(await screen.findByText("Order system")).toBeTruthy();
    expect(screen.getByText("Takes customer orders")).toBeTruthy();
    expect(
      screen.getByText("eam.applicationDetail.criticalityValues.important"),
    ).toBeTruthy();
    expect(await screen.findByText("Example Software")).toBeTruthy();
    expect(screen.getByText("eam.values.licenseType.saas")).toBeTruthy();
    expect(screen.getByText("eam.portfolio.invest")).toBeTruthy();
    expect(
      screen.getByText(
        "eam.applicationDetail.classificationValues.confidential",
      ),
    ).toBeTruthy();
    // The related application links to its own detail; a server does not.
    const billing = await screen.findByText("Billing");
    expect(billing.closest("a")?.getAttribute("href")).toBe(
      "/eam/applications/app-2",
    );
    expect(screen.getByText("Host 7").closest("a")).toBeNull();
    expect(screen.getByText("eam.relationshipTypes.flows_to")).toBeTruthy();
  });

  it("says so when the application does not exist", async () => {
    elementStatus = 404;
    await renderDetail();
    expect((await screen.findByRole("alert")).textContent).toBe(
      "eam.applicationDetail.notFound",
    );
  });

  it("shows an error when the application cannot be loaded", async () => {
    elementStatus = 500;
    await renderDetail();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText("Order system")).toBeNull();
  });

  it("says when no portfolio data exist", async () => {
    portfolio = null;
    await renderDetail();
    expect(
      await screen.findByText("eam.applicationDetail.noPortfolio"),
    ).toBeTruthy();
  });

  it.each(["risk_manager", "auditor", "viewer"])(
    "offers the %s no edit",
    async (role) => {
      session.role = role;
      await renderDetail();
      await screen.findByText("Example Software");
      expect(editButtons()).toHaveLength(0);
    },
  );

  it("lets the admin edit the element", async () => {
    await renderDetail();
    await screen.findByText("Example Software");
    fireEvent.click(editButtons()[0]!);
    fireEvent.change(
      screen.getByLabelText("eam.applicationDetail.department"),
      {
        target: { value: "Logistics" },
      },
    );
    fireEvent.change(
      screen.getByLabelText("eam.applicationDetail.criticality"),
      { target: { value: "critical" } },
    );
    fireEvent.click(screen.getByText("eam.applicationDetail.save"));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({
      url: "/api/v1/eam/elements/app-1",
      method: "PUT",
      body: {
        name: "Order system",
        description: "Takes customer orders",
        department: "Logistics",
        criticality: "critical",
      },
    });
  });

  it("lets the admin edit the portfolio data", async () => {
    await renderDetail();
    await screen.findByText("Example Software");
    fireEvent.click(editButtons()[1]!);
    fireEvent.change(
      screen.getByLabelText("eam.portfolio.timeClassification"),
      {
        target: { value: "migrate" },
      },
    );
    fireEvent.change(screen.getByLabelText("eam.portfolio.plannedEol"), {
      target: { value: "2028-12-31" },
    });
    fireEvent.click(screen.getByText("eam.applicationDetail.save"));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({
      url: "/api/v1/eam/applications/app-1/portfolio",
      method: "PUT",
      body: {
        vendorName: "Example Software",
        version: "4.2",
        licenseType: "saas",
        lifecycleStatus: "active",
        timeClassification: "migrate",
        dataClassification: "confidential",
        plannedIntroduction: null,
        goLiveDate: "2024-01-15",
        plannedEol: "2028-12-31",
        businessValue: 4,
        technicalCondition: 3,
        annualCost: 12000,
        userCount: 250,
        costCenter: "CC-100",
      },
    });
  });
});

describe("clearing portfolio fields", () => {
  it("sends null for an emptied field, which clears it", async () => {
    await renderDetail();
    await screen.findByText("Example Software");
    fireEvent.click(editButtons()[1]!);
    fireEvent.change(
      screen.getByLabelText("eam.applicationDetail.vendorName"),
      {
        target: { value: "" },
      },
    );
    fireEvent.change(screen.getByLabelText("eam.portfolio.annualCost"), {
      target: { value: "" },
    });
    fireEvent.change(
      screen.getByLabelText("eam.portfolio.timeClassification"),
      { target: { value: "" } },
    );
    fireEvent.click(screen.getByText("eam.applicationDetail.save"));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]!.body).toMatchObject({
      vendorName: null,
      annualCost: null,
      timeClassification: null,
      version: "4.2",
      lifecycleStatus: "active",
    });
  });
});

describe("application list", () => {
  async function renderList() {
    const { default: Page } =
      await import("@/app/(dashboard)/eam/applications/page");
    return renderPage(<Page />);
  }

  it("shows an error when the applications cannot be loaded", async () => {
    listStatus = 500;
    await renderList();
    expect(await screen.findByRole("alert")).toBeTruthy();
  });

  it("offers the admin the registration through the import", async () => {
    await renderList();
    const link = (await screen.findByText("eam.portfolio.registerApp")).closest(
      "a",
    );
    expect(link?.getAttribute("href")).toBe("/eam/import");
  });

  it("does not offer it to the auditor", async () => {
    session.role = "auditor";
    await renderList();
    await screen.findByText("eam.portfolio.title");
    expect(screen.queryByText("eam.portfolio.registerApp")).toBeNull();
  });
});
