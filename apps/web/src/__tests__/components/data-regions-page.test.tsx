// @vitest-environment jsdom
//
// [OP-522] The regions page had an "Add region" button without a handler.
// Region writes need withAuth("admin") and a platform administrator; the
// page asks GET /api/v1/users/me for `isPlatformAdmin` and offers create
// and edit only when both hold.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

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

const REGION = {
  id: "reg-1",
  code: "eu_central",
  name: "Frankfurt Zone",
  location: "Frankfurt",
  provider: "Example Cloud",
  status: "active",
  endpointUrl: null,
  complianceTags: ["gdpr"],
  currentTenants: 3,
  maxTenants: 50,
  isDefault: true,
};

const state = vi.hoisted(() => ({
  platformAdmin: true,
  listStatus: 200,
  writeStatus: 200,
}));

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      return state.writeStatus === 200
        ? json({ data: REGION }, method === "POST" ? 201 : 200)
        : json({ error: "Platform administrator required" }, state.writeStatus);
    }
    if (url.includes("/api/v1/users/me")) {
      return json({
        data: { id: "u-1", isPlatformAdmin: state.platformAdmin },
      });
    }
    if (url.includes("/api/v1/data-sovereignty/regions")) {
      return state.listStatus === 200
        ? json({ data: [REGION], pagination: { page: 1, totalPages: 1 } })
        : json({ error: "boom" }, state.listStatus);
    }
    return json({ error: "unexpected" }, 404);
  },
);

const bodyOf = (method: string, suffix: string) => {
  const call = fetchMock.mock.calls.find(
    ([u, init]) => String(u).endsWith(suffix) && init?.method === method,
  );
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/data-sovereignty/regions/page");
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
  state.platformAdmin = true;
  state.listStatus = 200;
  state.writeStatus = 200;
});
afterEach(cleanup);

describe("data regions page", () => {
  it("lists the regions with translated code and status", async () => {
    await renderPage();
    expect(await screen.findByText("Frankfurt Zone")).toBeTruthy();
    expect(screen.getByText("eu_central")).toBeTruthy();
    expect(screen.getByText("active")).toBeTruthy();
  });

  it("shows the error state when the regions cannot be loaded", async () => {
    state.listStatus = 500;
    await renderPage();
    expect(
      await screen.findByText("dataSovereignty.regionForm.loadFailed"),
    ).toBeTruthy();
    expect(screen.queryByText("Frankfurt Zone")).toBeNull();
  });

  it("creates a region with the fields of the create schema", async () => {
    await renderPage();
    await screen.findByText("Frankfurt Zone");
    fireEvent.click(await screen.findByText("dataSovereignty.addRegion"));
    const create = screen
      .getByText("dataSovereignty.regionForm.create")
      .closest("button") as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("dataSovereignty.regionCode"), {
      target: { value: "eu_north" },
    });
    fireEvent.change(screen.getByLabelText("dataSovereignty.name"), {
      target: { value: " Stockholm Zone " },
    });
    fireEvent.change(screen.getByLabelText("dataSovereignty.location"), {
      target: { value: "Stockholm" },
    });
    fireEvent.change(screen.getByLabelText("dataSovereignty.provider"), {
      target: { value: "Example Cloud" },
    });
    fireEvent.change(
      screen.getByLabelText("dataSovereignty.regionForm.maxTenants"),
      { target: { value: "20" } },
    );
    fireEvent.click(screen.getByLabelText("nis2"));
    fireEvent.click(create);
    await waitFor(() =>
      expect(bodyOf("POST", "/api/v1/data-sovereignty/regions")).toEqual({
        code: "eu_north",
        name: "Stockholm Zone",
        location: "Stockholm",
        provider: "Example Cloud",
        complianceTags: ["nis2"],
        isDefault: false,
        maxTenants: 20,
      }),
    );
  });

  it("does not offer a code that is already taken", async () => {
    await renderPage();
    await screen.findByText("Frankfurt Zone");
    fireEvent.click(screen.getByText("dataSovereignty.addRegion"));
    const select = screen.getByLabelText(
      "dataSovereignty.regionCode",
    ) as HTMLSelectElement;
    const values = Array.from(select.options).map((o) => o.value);
    expect(values).not.toContain("eu_central");
    expect(values).toContain("eu_north");
  });

  it("edits a region and retires it through its status", async () => {
    await renderPage();
    fireEvent.click(
      await screen.findByLabelText(
        'dataSovereignty.regionForm.edit({"name":"Frankfurt Zone"})',
      ),
    );
    fireEvent.change(screen.getByLabelText("dataSovereignty.status"), {
      target: { value: "decommissioned" },
    });
    fireEvent.click(screen.getByText("dataSovereignty.regionForm.save"));
    await waitFor(() =>
      expect(bodyOf("PATCH", "/api/v1/data-sovereignty/regions/reg-1")).toEqual(
        {
          name: "Frankfurt Zone",
          location: "Frankfurt",
          provider: "Example Cloud",
          complianceTags: ["gdpr"],
          isDefault: true,
          status: "decommissioned",
          maxTenants: 50,
        },
      ),
    );
  });

  it("shows a translated error when the write is refused", async () => {
    state.writeStatus = 403;
    await renderPage();
    fireEvent.click(
      await screen.findByLabelText(
        'dataSovereignty.regionForm.edit({"name":"Frankfurt Zone"})',
      ),
    );
    fireEvent.click(screen.getByText("dataSovereignty.regionForm.save"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("Platform administrator");
  });

  it("offers no write to an organisation admin who is not a platform admin", async () => {
    state.platformAdmin = false;
    await renderPage();
    await screen.findByText("Frankfurt Zone");
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([u]) => String(u).includes("/users/me")),
      ).toBe(true),
    );
    expect(screen.queryByText("dataSovereignty.addRegion")).toBeNull();
    expect(screen.queryAllByRole("button").length).toBe(0);
  });

  it("does not even ask for a role the routes do not admit", async () => {
    session.role = "viewer";
    await renderPage();
    await screen.findByText("Frankfurt Zone");
    expect(screen.queryByText("dataSovereignty.addRegion")).toBeNull();
    expect(
      fetchMock.mock.calls.some(([u]) => String(u).includes("/users/me")),
    ).toBe(false);
  });
});
