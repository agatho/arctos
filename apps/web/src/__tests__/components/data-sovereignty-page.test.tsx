// @vitest-environment jsdom
//
// [OP-520] The settings page linked /data-sovereignty, but only the regions
// page existed. The overview shows the tenant configuration, residency
// rules, replications and the sovereignty audit log, and offers the writes
// (all withAuth("admin")) to admins only. Region writes need a platform
// administrator and are not offered at all.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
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
    t.has = () => false;
    return t;
  };
  return { useTranslations: make, useLocale: () => "en" };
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
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const R1 = "11111111-1111-4111-8111-111111111111";
const R2 = "22222222-2222-4222-8222-222222222222";
const REGIONS = [
  { id: R1, code: "eu_central", name: "Frankfurt Zone", status: "active" },
  { id: R2, code: "eu_north", name: "Stockholm Zone", status: "active" },
];
const TENANT = {
  primaryRegionId: R1,
  backupRegionId: null,
  isRegionLocked: true,
  lockReason: null,
  dataClassification: "confidential",
  retentionPolicy: { years: 10 },
  encryptionConfig: { algorithm: "aes-256" },
  approvedAt: "2026-04-01T09:00:00Z",
};
const RULE = {
  id: "rule-1",
  name: "Keep personal data in the EU",
  ruleType: "data_at_rest",
  description: null,
  allowedRegions: ["eu_central"],
  deniedRegions: ["us_east"],
  complianceFramework: "gdpr",
  isEnforced: true,
  violationAction: "block",
};
const REPLICATION = {
  id: "rep-1",
  sourceRegionId: R1,
  targetRegionId: R2,
  status: "pending_approval",
  replicationType: "async",
  lastSyncAt: null,
  lagSeconds: null,
};
const AUDIT = {
  id: "aud-1",
  eventType: "data_transfer",
  regionCode: "eu_central",
  targetRegionCode: "eu_north",
  description: "Backup copied to the secondary region",
  isViolation: false,
  createdAt: "2026-04-02T09:00:00Z",
};
const paged = (data: unknown[]) => ({
  data,
  pagination: { page: 1, limit: 20, total: data.length, totalPages: 1 },
});

const state = vi.hoisted(() => ({ failRules: false }));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method !== "GET")
      return json({ data: {} }, method === "POST" ? 201 : 200);
    if (url.includes("/regions")) return json(paged(REGIONS));
    if (url.includes("/tenant-config")) return json({ data: TENANT });
    if (url.includes("/residency-rules")) {
      return state.failRules
        ? json({ error: "boom" }, 500)
        : json(paged([RULE]));
    }
    if (url.includes("/replications")) return json(paged([REPLICATION]));
    if (url.includes("/audit-log")) return json(paged([AUDIT]));
    return json({ error: "unexpected" }, 404);
  },
);

const sentBody = (method: string, suffix: string) => {
  const call = fetchMock.mock.calls.find(
    ([u, init]) => String(u).endsWith(suffix) && init?.method === method,
  );
  return call ? JSON.parse(String(call[1]?.body ?? "null")) : undefined;
};
const wasCalled = (method: string, part: string) =>
  fetchMock.mock.calls.some(
    ([u, init]) =>
      String(u).includes(part) && (init?.method ?? "GET") === method,
  );

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/data-sovereignty/page");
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
  session.role = "admin";
  state.failRules = false;
});
afterEach(cleanup);

describe("data sovereignty overview", () => {
  it("renders rules, replications, the audit log and the regions link", async () => {
    await renderPage();
    expect(
      await screen.findByText("Keep personal data in the EU"),
    ).toBeTruthy();
    expect(
      await screen.findByText("Backup copied to the secondary region"),
    ).toBeTruthy();
    expect(screen.getAllByText("Stockholm Zone").length).toBeGreaterThan(0);
    const link = screen
      .getByText("dataSovereignty.overview.regionsLink")
      .closest("a") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toBe("/data-sovereignty/regions");
    expect(wasCalled("GET", "/audit-log")).toBe(true);
  });

  it("shows an error, not an empty list, when the rules fail to load", async () => {
    state.failRules = true;
    await renderPage();
    expect(
      await screen.findByText("dataSovereignty.residencyRules.loadFailed"),
    ).toBeTruthy();
    expect(
      screen.queryByText("dataSovereignty.residencyRules.empty"),
    ).toBeNull();
  });

  it("saves the tenant configuration and keeps the stored policies", async () => {
    await renderPage();
    const backup = (await screen.findByLabelText(
      "dataSovereignty.tenantConfig.backupRegion",
    )) as HTMLSelectElement;
    fireEvent.change(backup, { target: { value: R2 } });
    fireEvent.click(screen.getByText("dataSovereignty.tenantConfig.save"));
    await waitFor(() =>
      expect(sentBody("PUT", "/data-sovereignty/tenant-config")).toEqual({
        primaryRegionId: R1,
        backupRegionId: R2,
        isRegionLocked: true,
        lockReason: "",
        dataClassification: "confidential",
        retentionPolicy: { years: 10 },
        encryptionConfig: { algorithm: "aes-256" },
      }),
    );
  });

  it("creates a residency rule with the chosen regions", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByText("dataSovereignty.residencyRules.addRule"),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("dataSovereignty.name"), {
      target: { value: " Backups stay in Switzerland " },
    });
    fireEvent.change(
      within(dialog).getByLabelText("dataSovereignty.residencyRules.ruleType"),
      { target: { value: "backup" } },
    );
    const allowed = within(dialog).getAllByLabelText(
      // enumLabel shows the stored code when the catalogue double has no entry.
      "ch",
    )[0];
    fireEvent.click(allowed);
    fireEvent.click(
      within(dialog).getByText("dataSovereignty.residencyRules.form.create"),
    );
    await waitFor(() =>
      expect(sentBody("POST", "/data-sovereignty/residency-rules")).toEqual({
        name: "Backups stay in Switzerland",
        ruleType: "backup",
        description: "",
        allowedRegions: ["ch"],
        deniedRegions: [],
        isEnforced: true,
        violationAction: "block",
      }),
    );
  });

  it("edits a residency rule with PATCH", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByLabelText(
        'dataSovereignty.residencyRules.edit({"name":"Keep personal data in the EU"})',
      ),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(
      within(dialog).getByLabelText(
        "dataSovereignty.residencyRules.violationAction",
      ),
      { target: { value: "warn" } },
    );
    fireEvent.click(
      within(dialog).getByText("dataSovereignty.residencyRules.form.save"),
    );
    await waitFor(() =>
      expect(
        sentBody("PATCH", "/data-sovereignty/residency-rules/rule-1"),
      ).toMatchObject({
        name: "Keep personal data in the EU",
        violationAction: "warn",
        complianceFramework: "gdpr",
        allowedRegions: ["eu_central"],
        deniedRegions: ["us_east"],
      }),
    );
  });

  it("deletes a residency rule only after confirmation", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByLabelText(
        'dataSovereignty.residencyRules.delete({"name":"Keep personal data in the EU"})',
      ),
    );
    expect(wasCalled("DELETE", "/residency-rules/rule-1")).toBe(false);
    fireEvent.click(
      await screen.findByText("dataSovereignty.residencyRules.deleteConfirm"),
    );
    await waitFor(() =>
      expect(wasCalled("DELETE", "/residency-rules/rule-1")).toBe(true),
    );
  });

  it("creates a replication and activates a pending one", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByText("dataSovereignty.replications.activate"),
    );
    await waitFor(() =>
      expect(sentBody("PATCH", "/data-sovereignty/replications/rep-1")).toEqual(
        { status: "active" },
      ),
    );

    fireEvent.click(
      screen.getByText("dataSovereignty.replications.addReplication"),
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(
      within(dialog).getByLabelText(
        "dataSovereignty.replications.sourceRegion",
      ),
      { target: { value: R1 } },
    );
    fireEvent.change(
      within(dialog).getByLabelText(
        "dataSovereignty.replications.targetRegion",
      ),
      { target: { value: R2 } },
    );
    fireEvent.click(
      within(dialog).getByText("dataSovereignty.replications.form.create"),
    );
    await waitFor(() =>
      expect(sentBody("POST", "/data-sovereignty/replications")).toEqual({
        sourceRegionId: R1,
        targetRegionId: R2,
        replicationType: "async",
      }),
    );
  });

  it("offers no writes and no audit log to a role the routes do not admit", async () => {
    session.role = "risk_manager";
    await renderPage();
    expect(
      await screen.findByText("Keep personal data in the EU"),
    ).toBeTruthy();
    expect(
      screen.queryByText("dataSovereignty.residencyRules.addRule"),
    ).toBeNull();
    expect(
      screen.queryByText("dataSovereignty.replications.addReplication"),
    ).toBeNull();
    expect(
      screen.queryByText("dataSovereignty.replications.activate"),
    ).toBeNull();
    expect(screen.queryByText("dataSovereignty.tenantConfig.save")).toBeNull();
    expect(screen.getByText("dataSovereignty.auditLog.adminOnly")).toBeTruthy();
    expect(wasCalled("GET", "/audit-log")).toBe(false);
    expect(screen.queryByText("dataSovereignty.addRegion")).toBeNull();
  });
});
