// @vitest-environment jsdom
//
// [OP-520] The extensions overview linked every installation to
// /extensions/installed/:id, which did not exist. The detail page shows the
// plugin, its hook bindings, configuration, settings and execution log, and
// offers the writes the routes admit (all withAuth("admin")) to admins only.
// [OP-522] It also activates and deactivates the installation.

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

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "inst-1" }),
  useRouter: () => ({ push }),
}));
vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const INSTALLATION = {
  id: "inst-1",
  pluginId: "plg-1",
  status: "active",
  config: { region: "north", retries: 3 },
  hookBindings: [{ hookKey: "risk.created", priority: 100, enabled: true }],
  installedAt: "2026-05-01T10:00:00Z",
  updatedAt: "2026-05-01T10:00:00Z",
  disabledAt: null,
};
const PLUGIN = {
  id: "plg-1",
  key: "sample-export",
  name: "Sample Exporter",
  description: "Exports records to a sample system",
  version: "1.2.0",
  author: "Example Labs",
  category: "integration",
  executionMode: "wasm",
  isVerified: true,
  permissions: ["risk:read"],
  configSchema: {},
};
const SETTINGS = [
  { id: "s1", key: "endpoint", value: "https://example.test", isSecret: false },
  { id: "s2", key: "token", value: "********", isSecret: true },
];
const LOGS = {
  data: [
    {
      id: "l1",
      hookKey: "risk.created",
      status: "success",
      durationMs: 42,
      errorMessage: null,
      createdAt: "2026-05-02T08:00:00Z",
    },
  ],
  pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
};

const state = vi.hoisted(() => ({
  failInstallation: false,
  schema: {} as unknown,
  status: "active",
  patchStatus: 200,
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
      return method === "PATCH" && state.patchStatus !== 200
        ? json(
            {
              error: "Status transition active -> disabled is not allowed",
              detailCode: "invalid_transition",
            },
            state.patchStatus,
          )
        : json({ data: {} });
    }
    if (url.includes("/settings")) return json({ data: SETTINGS });
    if (url.includes("/logs")) return json(LOGS);
    if (url.endsWith("/api/v1/plugins/installations/inst-1")) {
      return state.failInstallation
        ? json({ error: "boom" }, 500)
        : json({
            data: {
              ...INSTALLATION,
              status: state.status,
              disabledAt:
                state.status === "disabled" ? "2026-05-03T09:00:00Z" : null,
            },
          });
    }
    if (url.endsWith("/api/v1/plugins/plg-1")) {
      return json({ data: { ...PLUGIN, configSchema: state.schema } });
    }
    return json({ error: "unexpected" }, 404);
  },
);

const sent = (method: string, suffix: string) => {
  const call = fetchMock.mock.calls.find(
    ([u, init]) => String(u).endsWith(suffix) && init?.method === method,
  );
  return call;
};

async function renderPage() {
  const { default: Page } =
    await import("@/app/(dashboard)/extensions/installed/[id]/page");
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
  push.mockClear();
  session.role = "admin";
  state.failInstallation = false;
  state.schema = {};
  state.status = "active";
  state.patchStatus = 200;
});
afterEach(cleanup);

describe("extension installation page", () => {
  it("renders the plugin, its settings and its execution log", async () => {
    await renderPage();
    expect(await screen.findByText("Sample Exporter")).toBeTruthy();
    expect(screen.getByText("Exports records to a sample system")).toBeTruthy();
    expect(screen.getByText("risk:read")).toBeTruthy();
    expect(await screen.findByText("endpoint")).toBeTruthy();
    expect(screen.getByText("token")).toBeTruthy();
    expect(
      await screen.findByText("extensions.detail.logs.title"),
    ).toBeTruthy();
    expect(screen.getAllByText("risk.created").length).toBe(2);
  });

  it("shows the error state when the installation cannot be loaded", async () => {
    state.failInstallation = true;
    await renderPage();
    expect(
      await screen.findByText("extensions.detail.loadFailed"),
    ).toBeTruthy();
    expect(screen.queryByText("Sample Exporter")).toBeNull();
  });

  it("uninstalls only after confirmation and returns to the overview", async () => {
    await renderPage();
    fireEvent.click(await screen.findByText("extensions.detail.uninstall"));
    expect(sent("DELETE", "/installations/inst-1")).toBeUndefined();
    fireEvent.click(
      await screen.findByText("extensions.detail.confirmUninstall"),
    );
    await waitFor(() =>
      expect(sent("DELETE", "/installations/inst-1")).toBeTruthy(),
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/extensions"));
  });

  it("switches a hook binding off with the full binding list", async () => {
    await renderPage();
    const box = (await screen.findByLabelText(
      "extensions.detail.hooks.enabled",
    )) as HTMLInputElement;
    fireEvent.click(box);
    await waitFor(() => {
      const call = sent("PATCH", "/installations/inst-1");
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        hookBindings: [
          { hookKey: "risk.created", priority: 100, enabled: false },
        ],
      });
    });
  });

  it("round-trips the configuration object when the plugin has no schema", async () => {
    await renderPage();
    fireEvent.click(await screen.findByText("extensions.detail.config.save"));
    await waitFor(() => {
      const call = sent("PATCH", "/installations/inst-1");
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        config: { region: "north", retries: 3 },
      });
    });
  });

  it("renders schema fields and keeps keys the schema does not name", async () => {
    state.schema = {
      type: "object",
      properties: {
        retries: { type: "integer", title: "Retry count" },
        verbose: { type: "boolean", title: "Verbose output" },
      },
    };
    await renderPage();
    const retries = (await screen.findByLabelText(
      "Retry count",
    )) as HTMLInputElement;
    expect(retries.value).toBe("3");
    fireEvent.change(retries, { target: { value: "5" } });
    fireEvent.click(screen.getByLabelText("Verbose output"));
    fireEvent.click(screen.getByText("extensions.detail.config.save"));
    await waitFor(() => {
      const call = sent("PATCH", "/installations/inst-1");
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        config: { region: "north", retries: 5, verbose: true },
      });
    });
  });

  it("sends only changed settings and leaves a masked secret alone", async () => {
    await renderPage();
    const endpoint = (await screen.findByLabelText(
      'extensions.detail.settings.valueOf({"key":"endpoint"})',
    )) as HTMLInputElement;
    const save = screen
      .getByText("extensions.detail.settings.save")
      .closest("button") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(endpoint, { target: { value: "https://other.test" } });
    fireEvent.click(save);
    await waitFor(() => {
      const call = sent("PUT", "/installations/inst-1/settings");
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        settings: [
          { key: "endpoint", value: "https://other.test", isSecret: false },
        ],
      });
    });
  });

  it("deactivates an active installation", async () => {
    await renderPage();
    fireEvent.click(await screen.findByText("extensions.detail.deactivate"));
    expect(screen.queryByText("extensions.detail.activate")).toBeNull();
    await waitFor(() => {
      const call = sent("PATCH", "/installations/inst-1");
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        status: "disabled",
      });
    });
    expect(screen.queryByText("extensions.detail.hooks.suspended")).toBeNull();
  });

  it("activates a disabled installation and says its hooks do not run", async () => {
    state.status = "disabled";
    await renderPage();
    expect(
      await screen.findByText("extensions.detail.hooks.suspended"),
    ).toBeTruthy();
    expect(screen.getByText("extensions.detail.about.disabledAt")).toBeTruthy();
    expect(screen.queryByText("extensions.detail.deactivate")).toBeNull();
    fireEvent.click(screen.getByText("extensions.detail.activate"));
    await waitFor(() => {
      const call = sent("PATCH", "/installations/inst-1");
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({ status: "active" });
    });
  });

  it("offers both for a failing installation", async () => {
    state.status = "error";
    await renderPage();
    expect(await screen.findByText("extensions.detail.activate")).toBeTruthy();
    expect(screen.getByText("extensions.detail.deactivate")).toBeTruthy();
    expect(screen.getByText("extensions.detail.hooks.suspended")).toBeTruthy();
  });

  it("shows a translated error when the status change is refused", async () => {
    state.patchStatus = 409;
    await renderPage();
    fireEvent.click(await screen.findByText("extensions.detail.deactivate"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("not allowed");
  });

  it("offers no write action to a role the routes do not admit", async () => {
    session.role = "viewer";
    await renderPage();
    expect(await screen.findByText("Sample Exporter")).toBeTruthy();
    expect(screen.queryByText("extensions.detail.uninstall")).toBeNull();
    expect(screen.queryByText("extensions.detail.activate")).toBeNull();
    expect(screen.queryByText("extensions.detail.deactivate")).toBeNull();
    expect(screen.queryByText("extensions.detail.config.save")).toBeNull();
    expect(screen.queryByText("extensions.detail.settings.save")).toBeNull();
    const box = screen.getByLabelText(
      "extensions.detail.hooks.enabled",
    ) as HTMLInputElement;
    expect(box.disabled).toBe(true);
  });
});
