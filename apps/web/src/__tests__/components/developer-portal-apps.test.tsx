// @vitest-environment jsdom
//
// [OP-520] The developer portal linked to /developer-portal/apps, which did
// not exist. The page lists the organisation's developer apps and offers
// register, edit and revoke to `admin` only (withAuth("admin") on every
// /api/v1/developer-apps handler).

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

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/developer-portal/apps",
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const CLIENT_SECRET = "example-client-secret-0123456789";
const APP = {
  id: "app-1",
  name: "Partner dashboard",
  description: "Read-only partner view",
  clientId: "c0ffee00c0ffee00",
  clientSecretLast4: "abcd",
  redirectUris: ["https://partner.example.com/callback"],
  grantTypes: ["authorization_code", "refresh_token"],
  status: "active",
  createdAt: "2026-10-01T10:00:00.000Z",
};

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
    if (url.pathname === "/api/v1/developer-apps" && method === "GET") {
      if (state.listStatus !== 200) {
        return json({ error: "Forbidden" }, state.listStatus);
      }
      return json({
        data: [APP],
        pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
      });
    }
    if (url.pathname === "/api/v1/developer-apps" && method === "POST") {
      return json(
        {
          data: {
            id: "app-2",
            clientId: "feedface",
            clientSecret: CLIENT_SECRET,
          },
        },
        201,
      );
    }
    if (url.pathname === "/api/v1/developer-apps/app-1") {
      if (method === "GET") {
        return json({
          data: {
            ...APP,
            homepageUrl: "https://partner.example.com",
            privacyUrl: null,
            tosUrl: null,
            logoUrl: null,
          },
        });
      }
      return json({ data: { ...APP, status: "revoked" } });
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

const bodyOf = (path: string, method: string) =>
  JSON.parse(String(callsTo(path, method)[0][1]?.body));

const renderPage = async () => {
  const { default: Page } =
    await import("@/app/(dashboard)/developer-portal/apps/page");
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
};

const change = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  session.role = "admin";
  state.listStatus = 200;
});
afterEach(cleanup);

describe("developer apps page", () => {
  it("lists the apps with translated grant types", async () => {
    await renderPage();
    expect(await screen.findByText("Partner dashboard")).toBeTruthy();
    expect(screen.getByText("c0ffee00c0ffee00")).toBeTruthy();
    expect(
      screen.getByText("developerPortal.apps.grantType.authorization_code"),
    ).toBeTruthy();
    expect(
      screen.getByText("https://partner.example.com/callback"),
    ).toBeTruthy();
  });

  it("shows an error, not an empty list, when loading fails", async () => {
    state.listStatus = 403;
    await renderPage();
    await screen.findByRole("alert");
    expect(screen.queryByText("developerPortal.apps.empty")).toBeNull();
  });

  it("registers an app and shows the client secret once", async () => {
    await renderPage();
    fireEvent.click(await screen.findByText("developerPortal.apps.register"));

    const submit = (
      await screen.findByText("developerPortal.appForm.create")
    ).closest("button") as HTMLButtonElement;
    change(/^developerPortal\.appForm\.name$/, " Field audit app ");
    change(/^developerPortal\.appForm\.redirectUris$/, "not a url");
    expect(submit.disabled).toBe(true);

    change(
      /^developerPortal\.appForm\.redirectUris$/,
      "https://audit.example.com/cb\nhttps://audit.example.com/cb2",
    );
    fireEvent.click(
      screen.getByLabelText(
        /^developerPortal\.apps\.grantType\.client_credentials$/,
      ),
    );
    change(
      /^developerPortal\.appForm\.homepageUrl$/,
      "https://audit.example.com",
    );
    expect(submit.disabled).toBe(false);
    fireEvent.click(submit);

    await waitFor(() =>
      expect(callsTo("/api/v1/developer-apps", "POST")).toHaveLength(1),
    );
    expect(bodyOf("/api/v1/developer-apps", "POST")).toEqual({
      name: "Field audit app",
      redirectUris: [
        "https://audit.example.com/cb",
        "https://audit.example.com/cb2",
      ],
      grantTypes: ["authorization_code", "client_credentials"],
      homepageUrl: "https://audit.example.com",
    });
    expect((await screen.findByTestId("secret-value")).textContent).toBe(
      CLIENT_SECRET,
    );
    expect(screen.getByTestId("client-id").textContent).toBe("feedface");

    fireEvent.click(screen.getByText("developerPortal.appForm.done"));
    await waitFor(() =>
      expect(screen.queryByTestId("secret-value")).toBeNull(),
    );
  });

  it("edits an app and always sends its grant types", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByLabelText(
        'developerPortal.apps.editApp({"name":"Partner dashboard"})',
      ),
    );
    const name = (await screen.findByLabelText(
      /^developerPortal\.appForm\.name$/,
    )) as HTMLInputElement;
    expect(name.value).toBe("Partner dashboard");
    fireEvent.change(name, { target: { value: "Partner portal" } });
    fireEvent.click(screen.getByText("developerPortal.appForm.save"));

    await waitFor(() =>
      expect(callsTo("/api/v1/developer-apps/app-1", "PATCH")).toHaveLength(1),
    );
    expect(bodyOf("/api/v1/developer-apps/app-1", "PATCH")).toEqual({
      name: "Partner portal",
      description: "Read-only partner view",
      redirectUris: ["https://partner.example.com/callback"],
      grantTypes: ["authorization_code", "refresh_token"],
      homepageUrl: "https://partner.example.com",
    });
  });

  it("revokes an app after confirmation", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByLabelText(
        'developerPortal.apps.revokeApp({"name":"Partner dashboard"})',
      ),
    );
    const buttons = await screen.findAllByText("developerPortal.apps.revoke");
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() =>
      expect(callsTo("/api/v1/developer-apps/app-1", "DELETE")).toHaveLength(1),
    );
  });

  it("offers no actions to a role the routes do not admit", async () => {
    session.role = "auditor";
    await renderPage();
    await screen.findByText("Partner dashboard");
    expect(screen.queryByText("developerPortal.apps.register")).toBeNull();
    expect(screen.queryByText("developerPortal.apps.edit")).toBeNull();
    expect(screen.queryByText("developerPortal.apps.revoke")).toBeNull();
  });
});
