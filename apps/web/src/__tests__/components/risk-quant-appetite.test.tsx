// @vitest-environment jsdom
//
// [OP-520] /risk-quantification/appetite did not exist although the
// overview linked to it. The page lists the appetite thresholds; admin and
// risk_manager create and edit them (POST, PATCH), only admin deletes
// (DELETE /appetite/[id]).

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
  usePathname: () => "/risk-quantification/appetite",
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

const CYBER = {
  id: "22222222-2222-4222-8222-222222222222",
  riskCategory: "cyber",
  maxResidualScore: 12,
  maxResidualAle: "250000.00",
  escalationRole: "risk_manager",
  isActive: true,
  updatedAt: "2026-10-01T10:00:00.000Z",
  deletedAt: null,
};
const RETIRED = {
  ...CYBER,
  id: "33333333-3333-4333-8333-333333333333",
  riskCategory: "financial",
  deletedAt: "2026-09-01T10:00:00.000Z",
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
    if (url.includes("/appetite") && init?.method)
      return json({ data: CYBER }, init.method === "POST" ? 201 : 200);
    if (url.includes("/appetite")) {
      if (state.listStatus !== 200)
        return json({ error: "boom" }, state.listStatus);
      return json({
        data: [CYBER, RETIRED],
        pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
      });
    }
    return json({ data: [] });
  },
);

const callOf = (method: string) =>
  fetchMock.mock.calls.find(([, init]) => init?.method === method);
const bodyOf = (method: string) => {
  const call = callOf(method);
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/risk-quantification/appetite/page");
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
});
afterEach(cleanup);

describe("risk appetite page", () => {
  it("lists active thresholds with the ALE in the locale and currency", async () => {
    await renderPage();
    expect(
      await screen.findByText(
        "riskQuantification.appetite.categoryValue.cyber",
      ),
    ).toBeTruthy();
    expect(screen.getByText(/250\.000,00\s€/)).toBeTruthy();
    expect(
      screen.getByText("riskQuantification.appetite.roleValue.risk_manager"),
    ).toBeTruthy();
    // The retired row is not shown.
    expect(
      screen.queryByText("riskQuantification.appetite.categoryValue.financial"),
    ).toBeNull();
  });

  it("shows an error, not an empty list, when the load fails", async () => {
    state.listStatus = 500;
    await renderPage();
    expect(await screen.findByText("common.errorTitle")).toBeTruthy();
    expect(screen.queryByText("riskQuantification.appetite.empty")).toBeNull();
  });

  it("creates a threshold for a free category", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByText("riskQuantification.appetite.addThreshold"),
    );
    // Taken categories (also the retired one) are not offered.
    expect(
      screen.queryByRole("option", {
        name: "riskQuantification.appetite.categoryValue.cyber",
      }),
    ).toBeNull();
    change(/^riskQuantification\.appetite\.category/, "operational");
    change(/^riskQuantification\.appetite\.maxResidualScore$/, "10");
    change(/^riskQuantification\.appetite\.maxResidualAle$/, "500000");
    change(/^riskQuantification\.appetite\.escalationRole/, "auditor");
    fireEvent.click(screen.getByText("riskQuantification.save"));
    await waitFor(() =>
      expect(bodyOf("POST")).toEqual({
        riskCategory: "operational",
        maxResidualScore: 10,
        maxResidualAle: 500000,
        escalationRole: "auditor",
        isActive: true,
      }),
    );
  });

  it("edits a threshold and clears its ALE", async () => {
    session.role = "risk_manager";
    await renderPage();
    fireEvent.click(
      await screen.findByLabelText("riskQuantification.appetite.edit"),
    );
    change(/^riskQuantification\.appetite\.maxResidualScore$/, "8");
    change(/^riskQuantification\.appetite\.maxResidualAle$/, "");
    fireEvent.click(
      screen.getByLabelText(/riskQuantification\.appetite\.active/),
    );
    fireEvent.click(screen.getByText("riskQuantification.save"));
    await waitFor(() => expect(bodyOf("PATCH")).toBeTruthy());
    expect(String(callOf("PATCH")?.[0])).toContain(`/appetite/${CYBER.id}`);
    expect(bodyOf("PATCH")).toEqual({
      maxResidualScore: 8,
      maxResidualAle: null,
      escalationRole: "risk_manager",
      isActive: false,
    });
  });

  it("deletes a threshold after confirmation (admin)", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByLabelText("riskQuantification.appetite.delete"),
    );
    const confirm = await screen.findAllByText(
      "riskQuantification.appetite.delete",
    );
    fireEvent.click(confirm[confirm.length - 1]);
    await waitFor(() => expect(callOf("DELETE")).toBeTruthy());
    expect(String(callOf("DELETE")?.[0])).toContain(`/appetite/${CYBER.id}`);
  });

  it("offers editing but not deleting to risk_manager", async () => {
    session.role = "risk_manager";
    await renderPage();
    expect(
      await screen.findByLabelText("riskQuantification.appetite.edit"),
    ).toBeTruthy();
    expect(
      screen.queryByLabelText("riskQuantification.appetite.delete"),
    ).toBeNull();
  });

  it("offers no mutation to a role the routes do not admit", async () => {
    session.role = "viewer";
    await renderPage();
    await screen.findByText("riskQuantification.appetite.categoryValue.cyber");
    expect(
      screen.queryByText("riskQuantification.appetite.addThreshold"),
    ).toBeNull();
    expect(
      screen.queryByLabelText("riskQuantification.appetite.edit"),
    ).toBeNull();
    expect(
      screen.queryByLabelText("riskQuantification.appetite.delete"),
    ).toBeNull();
  });
});
