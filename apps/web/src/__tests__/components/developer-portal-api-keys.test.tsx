// @vitest-environment jsdom
//
// [OP-520] The developer portal linked to /developer-portal/api-keys and
// /developer-portal/api-keys/new, neither of which existed. The list page now
// exists, `?new=1` opens its create dialog, the secret is shown exactly once,
// and create/revoke are offered only to `admin` (withAuth("admin") on every
// /api/v1/api-keys handler).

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

const search = vi.hoisted(() => ({ value: "" }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search.value),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/developer-portal/api-keys",
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const SECRET = "grc_0a1b2c3d_example-secret-value";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const state = vi.hoisted(() => ({ listStatus: 200 }));

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://localhost");
    const method = init?.method ?? "GET";
    if (url.pathname === "/api/v1/api-keys/scopes") {
      return json({
        data: [
          {
            id: "scope-1",
            key: "risks:read",
            name: "Read risks",
            readWrite: "read",
          },
          {
            id: "scope-2",
            key: "risks:write",
            name: "Write risks",
            readWrite: "write",
          },
        ],
      });
    }
    if (url.pathname === "/api/v1/api-keys" && method === "GET") {
      if (state.listStatus !== 200) {
        return json({ error: "Forbidden" }, state.listStatus);
      }
      return json({
        data: [
          {
            id: "key-1",
            name: "Reporting integration",
            description: null,
            keyPrefix: "grc_1234abcd",
            keyLast4: "9f9f",
            status: "active",
            expiresAt: null,
            lastUsedAt: null,
            rateLimitPerMinute: 60,
            rateLimitPerDay: 10000,
            createdAt: "2026-10-01T10:00:00.000Z",
          },
        ],
        pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
      });
    }
    if (url.pathname === "/api/v1/api-keys" && method === "POST") {
      return json({ data: { id: "key-2", secret: SECRET } }, 201);
    }
    if (url.pathname === "/api/v1/api-keys/key-1" && method === "GET") {
      return json({
        data: { id: "key-1", scopes: [{ scopeId: "scope-1" }] },
      });
    }
    if (url.pathname === "/api/v1/api-keys/key-1" && method === "DELETE") {
      return json({ data: { id: "key-1", status: "revoked" } });
    }
    return json({ error: "not found" }, 404);
  },
);

const callsTo = (path: string, method: string) =>
  fetchMock.mock.calls.filter(
    ([u, init]) =>
      new URL(String(u), "http://localhost").pathname === path &&
      (init?.method ?? "GET") === method,
  );

const renderPage = async () => {
  const { default: Page } =
    await import("@/app/(dashboard)/developer-portal/api-keys/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  session.role = "admin";
  search.value = "";
  state.listStatus = 200;
});
afterEach(cleanup);

describe("API keys page", () => {
  it("lists the keys with their scopes", async () => {
    await renderPage();
    expect(await screen.findByText("Reporting integration")).toBeTruthy();
    expect(await screen.findByText("risks:read")).toBeTruthy();
    expect(screen.getByText("grc_1234abcd…9f9f")).toBeTruthy();
    expect(screen.getByText("developerPortal.keys.noExpiry")).toBeTruthy();
    expect(screen.getByText("enums.status.active")).toBeTruthy();
  });

  it("shows an error, not an empty list, when loading fails", async () => {
    state.listStatus = 403;
    await renderPage();
    await screen.findByRole("alert");
    expect(screen.queryByText("developerPortal.apiKeysTable.empty")).toBeNull();
    expect(screen.getByText("developerPortal.retry")).toBeTruthy();
  });

  it("opens the create dialog for ?new=1, posts the key and shows the secret once", async () => {
    search.value = "new=1";
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    await renderPage();

    const create = (
      await screen.findByText("developerPortal.keyForm.create")
    ).closest("button") as HTMLButtonElement;
    expect(create.disabled).toBe(true);

    fireEvent.change(
      screen.getByLabelText(/^developerPortal\.keyForm\.name$/),
      {
        target: { value: " Data warehouse " },
      },
    );
    fireEvent.change(
      screen.getByLabelText(/^developerPortal\.keyForm\.rateLimitPerMinute$/),
      { target: { value: "120" } },
    );
    fireEvent.change(
      screen.getByLabelText(/^developerPortal\.keyForm\.allowedIps$/),
      { target: { value: "10.0.0.1\n10.0.0.2" } },
    );
    fireEvent.click(await screen.findByLabelText("risks:write"));
    expect(create.disabled).toBe(false);
    fireEvent.click(create);

    await waitFor(() =>
      expect(callsTo("/api/v1/api-keys", "POST")).toHaveLength(1),
    );
    const body = JSON.parse(
      String(callsTo("/api/v1/api-keys", "POST")[0][1]?.body),
    );
    expect(body).toEqual({
      name: "Data warehouse",
      rateLimitPerMinute: 120,
      rateLimitPerDay: 10000,
      allowedIps: ["10.0.0.1", "10.0.0.2"],
      scopeIds: ["scope-2"],
    });

    const secret = await screen.findByTestId("secret-value");
    expect(secret.textContent).toBe(SECRET);
    expect(screen.getByText("developerPortal.secret.onceWarning")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("developerPortal.secret.copy"));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(SECRET));

    fireEvent.click(screen.getByText("developerPortal.keyForm.done"));
    await waitFor(() =>
      expect(screen.queryByTestId("secret-value")).toBeNull(),
    );
    expect(screen.queryByText(SECRET)).toBeNull();
  });

  it("revokes a key after confirmation", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByLabelText(
        'developerPortal.keys.revokeKey({"name":"Reporting integration"})',
      ),
    );
    const confirm = await screen.findAllByText("developerPortal.keys.revoke");
    fireEvent.click(confirm[confirm.length - 1]);
    await waitFor(() =>
      expect(callsTo("/api/v1/api-keys/key-1", "DELETE")).toHaveLength(1),
    );
  });

  it("offers neither create nor revoke to a role the routes do not admit", async () => {
    session.role = "risk_manager";
    search.value = "new=1";
    await renderPage();
    await screen.findByText("Reporting integration");
    expect(screen.queryByText("developerPortal.createApiKey")).toBeNull();
    expect(screen.queryByText("developerPortal.keyForm.create")).toBeNull();
    expect(screen.queryByText("developerPortal.keys.revoke")).toBeNull();
  });
});

describe("developer portal overview", () => {
  it("points the create button at the list page's create dialog", async () => {
    const { default: Overview } =
      await import("@/app/(dashboard)/developer-portal/page");
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <Overview />
      </QueryClientProvider>,
    );
    const link = (
      await screen.findByText("developerPortal.createApiKey")
    ).closest("a");
    expect(link?.getAttribute("href")).toBe("/developer-portal/api-keys?new=1");
    expect(
      screen
        .getByText("developerPortal.nav.apiKeys")
        .closest("a")
        ?.getAttribute("href"),
    ).toBe("/developer-portal/api-keys");
    expect(
      screen
        .getByText("developerPortal.nav.developerApps")
        .closest("a")
        ?.getAttribute("href"),
    ).toBe("/developer-portal/apps");
  });
});
