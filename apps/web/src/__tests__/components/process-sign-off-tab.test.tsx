// @vitest-environment jsdom
//
// [OP-513] The sign-off dialog offers only roles the user holds; the owner of
// this process may also sign as "process_owner" without holding that role
// organisation-wide (the API accepts the same).

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("next-intl", () => ({
  useTranslations:
    (ns?: string) => (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    },
  useLocale: () => "de",
}));

const session = vi.hoisted(() => ({ role: "viewer" }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        id: "user-1",
        currentOrgId: "org-1",
        roles: [{ orgId: "org-1", role: session.role }],
      },
    },
  }),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

import { ProcessSignOffTab } from "@/components/process/process-sign-off-tab";

const fetchMock = vi.fn(
  async (_input: RequestInfo | URL, _init?: RequestInit) =>
    new Response(JSON.stringify({ data: { signOffs: [], chainValid: true } }), {
      status: 200,
    }),
);

function renderTab(processOwnerId: string | null) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <ProcessSignOffTab processId="proc-1" processOwnerId={processOwnerId} />
    </QueryClientProvider>,
  );
  fireEvent.click(
    screen.getByRole("button", {
      name: "bpmAdvanced.processSignOffTab.signOff",
    }),
  );
  return screen.getByRole("button", {
    name: "bpmAdvanced.processSignOffTab.record",
  });
}

beforeEach(() => {
  session.role = "viewer";
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
});
afterEach(cleanup);

describe("process sign-off roles", () => {
  it("lets the owner of this process sign as process owner", async () => {
    const record = renderTab("user-1");
    expect((record as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(record);
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([, init]) => init?.method === "POST"),
      ).toBe(true),
    );
    const post = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
      signerRole: "process_owner",
    });
  });

  it("offers nothing to a user who neither owns the process nor holds a signer role", () => {
    const record = renderTab("someone-else");
    expect((record as HTMLButtonElement).disabled).toBe(true);
  });

  it("signs in a held organisation role", async () => {
    session.role = "risk_manager";
    fireEvent.click(renderTab("someone-else"));
    await waitFor(() => {
      const post = fetchMock.mock.calls.find(
        ([, init]) => init?.method === "POST",
      );
      expect(JSON.parse(String(post?.[1]?.body))).toMatchObject({
        signerRole: "risk_manager",
      });
    });
  });
});
