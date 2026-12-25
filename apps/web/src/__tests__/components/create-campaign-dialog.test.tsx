// @vitest-environment jsdom
//
// [OP-517] "Create campaign" on the control test campaign list was a button
// without a handler. It now posts the dialog's fields to
// /api/v1/control-test-campaigns, and is not offered to a role the route
// refuses.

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

const session = vi.hoisted(() => ({ role: "risk_manager" }));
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

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

import { CreateCampaignButton } from "@/components/control/create-campaign-dialog";

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/v1/control-test-campaigns" && init?.method === "POST") {
      return new Response(JSON.stringify({ data: { id: "camp-1" } }), {
        status: 201,
      });
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  },
);

beforeEach(() => {
  session.role = "risk_manager";
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
});
afterEach(cleanup);

function renderButton(onCreated = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <CreateCampaignButton onCreated={onCreated} />
    </QueryClientProvider>,
  );
  return onCreated;
}

describe("create test campaign", () => {
  it("posts name and period and reports back", async () => {
    const onCreated = renderButton();
    fireEvent.click(
      screen.getByRole("button", { name: "controls.campaigns.create" }),
    );
    fireEvent.change(
      screen.getByLabelText(/^controls\.campaigns\.form\.name/),
      {
        target: { value: "Q4 access controls" },
      },
    );
    fireEvent.change(
      screen.getByLabelText(/^controls\.campaigns\.form\.periodStart/),
      { target: { value: "2026-10-01" } },
    );
    fireEvent.change(
      screen.getByLabelText(/^controls\.campaigns\.form\.periodEnd/),
      { target: { value: "2026-12-31" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "controls.campaigns.form.submit" }),
    );

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const call = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(String(call![0])).toBe("/api/v1/control-test-campaigns");
    expect(JSON.parse(String(call![1]!.body))).toEqual({
      name: "Q4 access controls",
      periodStart: "2026-10-01",
      periodEnd: "2026-12-31",
    });
  });

  it("is not offered to a role the route refuses", () => {
    session.role = "control_owner";
    renderButton();
    expect(
      screen.queryByRole("button", { name: "controls.campaigns.create" }),
    ).toBeNull();
  });
});
