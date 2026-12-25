// @vitest-environment jsdom
//
// [OP-522] The organisation's retention period for the plugin execution log
// (GET/PUT /api/v1/plugins/log-retention, admin only), shown on the
// extensions overview to admins.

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
  usePathname: () => "/extensions",
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const state = vi.hoisted(() => ({
  loadStatus: 200,
  putStatus: 200,
  isDefault: true,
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
    if (url.endsWith("/api/v1/plugins/log-retention")) {
      if (method === "PUT") {
        return state.putStatus === 200
          ? json({
              data: { retentionDays: 90, defaultDays: 365, isDefault: false },
            })
          : json({ error: "Validation failed" }, state.putStatus);
      }
      return state.loadStatus === 200
        ? json({
            data: {
              retentionDays: 365,
              defaultDays: 365,
              isDefault: state.isDefault,
            },
          })
        : json({ error: "boom" }, state.loadStatus);
    }
    return json({ data: [] });
  },
);

async function renderOverview() {
  const { default: Page } = await import("@/app/(dashboard)/extensions/page");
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
  state.loadStatus = 200;
  state.putStatus = 200;
  state.isDefault = true;
});
afterEach(cleanup);

describe("plugin log retention on the extensions overview", () => {
  it("shows the current period and that the default applies", async () => {
    await renderOverview();
    const input = (await screen.findByLabelText(
      "extensions.logRetention.days",
    )) as HTMLInputElement;
    expect(input.value).toBe("365");
    expect(
      screen.getByText(/extensions\.logRetention\.usingDefault/),
    ).toBeTruthy();
  });

  it("saves a new period", async () => {
    await renderOverview();
    const input = await screen.findByLabelText("extensions.logRetention.days");
    fireEvent.change(input, { target: { value: "90" } });
    fireEvent.click(screen.getByText("extensions.logRetention.save"));
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(
        ([, init]) => init?.method === "PUT",
      );
      expect(JSON.parse(String(call?.[1]?.body))).toEqual({
        retentionDays: 90,
      });
    });
    expect(
      await screen.findByText("extensions.logRetention.saved"),
    ).toBeTruthy();
  });

  it("does not send a period outside 30 to 3650 days", async () => {
    await renderOverview();
    const input = await screen.findByLabelText("extensions.logRetention.days");
    fireEvent.change(input, { target: { value: "10" } });
    const save = screen
      .getByText("extensions.logRetention.save")
      .closest("button") as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    expect(screen.getByRole("alert")).toBeTruthy();
  });

  it("shows a translated error when saving fails", async () => {
    state.putStatus = 422;
    await renderOverview();
    const input = await screen.findByLabelText("extensions.logRetention.days");
    fireEvent.change(input, { target: { value: "90" } });
    fireEvent.click(screen.getByText("extensions.logRetention.save"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("Validation failed");
  });

  it("shows the error state when the period cannot be loaded", async () => {
    state.loadStatus = 500;
    await renderOverview();
    expect(
      await screen.findByText("extensions.logRetention.loadFailed"),
    ).toBeTruthy();
  });

  it("is not shown to a role the route does not admit", async () => {
    session.role = "viewer";
    await renderOverview();
    await screen.findByText("extensions.installed.title");
    expect(screen.queryByText("extensions.logRetention.title")).toBeNull();
    expect(
      fetchMock.mock.calls.some(([u]) =>
        String(u).endsWith("/plugins/log-retention"),
      ),
    ).toBe(false);
  });
});
