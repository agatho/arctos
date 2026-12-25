// @vitest-environment jsdom
//
// [OP-520] The DMN list linked to /dmn/:id, which did not exist. The detail
// page shows the decision table, lets admin and process_owner edit it
// (PUT /api/v1/dmn/:id) and lets admin, process_owner and viewer evaluate it
// (POST /api/v1/dmn/:id/evaluate). [OP-522] admin and process_owner may
// also delete it (DELETE /api/v1/dmn/:id) after a confirmation.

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

const session = vi.hoisted(() => ({ role: "process_owner" }));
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

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "dec-1" }),
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => "/dmn/dec-1",
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const XML = `<definitions><decision id="approval"><decisionTable>
<rule><inputEntry><text>&lt;1000</text></inputEntry><inputEntry><text>-</text></inputEntry><outputEntry><text>"team lead"</text></outputEntry></rule>
<rule><inputEntry><text>&gt;=1000</text></inputEntry><inputEntry><text>"EU"</text></inputEntry><outputEntry><text>"board"</text></outputEntry></rule>
</decisionTable></decision></definitions>`;

const DECISION = {
  id: "dec-1",
  orgId: "org-1",
  name: "Purchase approval",
  description: "Who approves a purchase",
  dmnXml: XML,
  version: 3,
  status: "active",
  hitPolicy: "UNIQUE",
  inputSchema: [
    { id: "amount", name: "Amount", type: "number" },
    { id: "region", name: "Region", type: "string" },
  ],
  outputSchema: [{ id: "approver", name: "Approver", type: "string" }],
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-02T10:00:00.000Z",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

let loadStatus = 200;
let putStatus = 200;
let deleteStatus = 200;

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method === "GET" && url.endsWith("/api/v1/dmn/dec-1")) {
      return loadStatus === 200
        ? json({ data: DECISION })
        : json({ error: "failed" }, loadStatus);
    }
    if (method === "POST" && url.endsWith("/evaluate")) {
      return json({
        data: {
          matchedRules: [1],
          outputs: [{ approver: '"board"' }],
          hitPolicy: "UNIQUE",
          totalRules: 2,
        },
      });
    }
    if (method === "DELETE") {
      return deleteStatus === 200
        ? json({ data: { id: "dec-1", deleted: true } })
        : json(
            {
              error: "The decision is linked to a process step",
              detailCode: "dmn_decision_in_use",
            },
            deleteStatus,
          );
    }
    if (method === "PUT") {
      return putStatus === 200
        ? json({ data: DECISION })
        : json({ error: "nope" }, putStatus);
    }
    return json({ data: [] });
  },
);

const bodyOf = (method: string, suffix: string) => {
  const call = fetchMock.mock.calls.find(
    ([u, init]) => String(u).endsWith(suffix) && init?.method === method,
  );
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  session.role = "process_owner";
  loadStatus = 200;
  putStatus = 200;
  deleteStatus = 200;
  push.mockClear();
});
afterEach(cleanup);

async function renderPage() {
  const { default: Page } = await import("@/app/(dashboard)/dmn/[id]/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

describe("DMN decision detail page", () => {
  it("renders the decision table from the schema and the XML rules", async () => {
    await renderPage();
    expect(await screen.findByText("Purchase approval")).toBeTruthy();
    expect(screen.getByText("abac.dmn.active")).toBeTruthy();
    expect(screen.getByText(/abac.dmn.hitPolicies.UNIQUE/)).toBeTruthy();
    expect(screen.getAllByText("Amount").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Approver").length).toBeGreaterThan(0);
    expect(screen.getByText("<1000")).toBeTruthy();
    expect(screen.getByText('"EU"')).toBeTruthy();
    expect(screen.getByText('"board"')).toBeTruthy();
  });

  it("shows an error state when the decision cannot be loaded", async () => {
    loadStatus = 500;
    await renderPage();
    expect(await screen.findByText("abac.dmn.detail.loadFailed")).toBeTruthy();
    expect(screen.queryByText("abac.dmn.detail.decisionTable")).toBeNull();
  });

  it("evaluates with typed input values and marks the matched rule", async () => {
    await renderPage();
    await screen.findByText("Purchase approval");
    fireEvent.change(screen.getByLabelText(/^Amount$/), {
      target: { value: "5000" },
    });
    fireEvent.change(screen.getByLabelText(/^Region$/), {
      target: { value: "EU" },
    });
    fireEvent.click(screen.getByRole("button", { name: "abac.dmn.evaluate" }));

    await waitFor(() =>
      expect(bodyOf("POST", "/api/v1/dmn/dec-1/evaluate")).toEqual({
        inputs: { amount: 5000, region: "EU" },
      }),
    );
    expect(await screen.findByText("abac.dmn.detail.matched")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("2");
  });

  it("saves only the changed fields", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "abac.dmn.editDecision" }),
    );
    fireEvent.change(screen.getByLabelText(/^abac\.dmn\.name$/), {
      target: { value: " Purchase approval v2 " },
    });
    fireEvent.change(screen.getByLabelText(/^abac\.dmn\.status/), {
      target: { value: "deprecated" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "abac.dmn.detail.save" }),
    );

    await waitFor(() =>
      expect(bodyOf("PUT", "/api/v1/dmn/dec-1")).toEqual({
        name: "Purchase approval v2",
        status: "deprecated",
      }),
    );
  });

  it("shows a translated error when saving fails", async () => {
    putStatus = 422;
    await renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "abac.dmn.editDecision" }),
    );
    fireEvent.change(screen.getByLabelText(/^abac\.dmn\.hitPolicy/), {
      target: { value: "FIRST" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "abac.dmn.detail.save" }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("nope");
  });

  it("deletes only after confirmation and returns to the list", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "abac.dmn.detail.delete" }),
    );
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE"),
    ).toBe(false);
    fireEvent.click(
      await screen.findByRole("button", {
        name: "abac.dmn.detail.confirmDelete",
      }),
    );
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.find(
          ([u, init]) =>
            String(u).endsWith("/api/v1/dmn/dec-1") &&
            init?.method === "DELETE",
        ),
      ).toBeTruthy(),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dmn"));
  });

  it("explains a refused delete in translated text and stays", async () => {
    deleteStatus = 409;
    await renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: "abac.dmn.detail.delete" }),
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: "abac.dmn.detail.confirmDelete",
      }),
    );
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("linked to a process step");
    expect(push).not.toHaveBeenCalled();
  });

  it("lets a viewer evaluate but not edit", async () => {
    session.role = "viewer";
    await renderPage();
    await screen.findByText("Purchase approval");
    expect(
      screen.queryByRole("button", { name: "abac.dmn.editDecision" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "abac.dmn.detail.delete" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "abac.dmn.evaluate" }),
    ).toBeTruthy();
  });

  it("offers neither action to a role the routes do not admit", async () => {
    session.role = "risk_manager";
    await renderPage();
    await screen.findByText("Purchase approval");
    expect(
      screen.queryByRole("button", { name: "abac.dmn.editDecision" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "abac.dmn.evaluate" }),
    ).toBeNull();
  });
});
