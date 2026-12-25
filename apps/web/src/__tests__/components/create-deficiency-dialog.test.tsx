// @vitest-environment jsdom
//
// [OP-517] "Add deficiency" on the deficiency board was a button without a
// handler. It now posts the dialog's fields to /api/v1/ics/deficiencies,
// and is not offered to a role the route refuses.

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

const session = vi.hoisted(() => ({ role: "control_owner" }));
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

import { CreateDeficiencyButton } from "@/components/ics/create-deficiency-dialog";

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/v1/ics/deficiencies" && init?.method === "POST") {
      return new Response(JSON.stringify({ data: { id: "def-1" } }), {
        status: 201,
      });
    }
    if (url.startsWith("/api/v1/controls")) {
      return new Response(
        JSON.stringify({ data: [{ id: "ctl-1", title: "Access review" }] }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  },
);

beforeEach(() => {
  session.role = "control_owner";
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
      <CreateDeficiencyButton onCreated={onCreated} />
    </QueryClientProvider>,
  );
  return onCreated;
}

describe("create control deficiency", () => {
  it("posts control, title, classification and deadline", async () => {
    const onCreated = renderButton();
    fireEvent.click(
      screen.getByRole("button", { name: "icsAdvanced.addDeficiency" }),
    );
    await screen.findByRole("option", { name: "Access review" });
    fireEvent.change(
      screen.getByLabelText(/^icsAdvanced\.deficiencyForm\.control/),
      { target: { value: "ctl-1" } },
    );
    fireEvent.change(
      screen.getByLabelText(/^icsAdvanced\.deficiencyForm\.title/),
      { target: { value: "Leavers keep access" } },
    );
    fireEvent.change(
      screen.getByLabelText(/^icsAdvanced\.deficiencyForm\.classification/),
      { target: { value: "significant_deficiency" } },
    );
    fireEvent.change(
      screen.getByLabelText(/^icsAdvanced\.deficiencyForm\.deadline/),
      { target: { value: "2026-12-31" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "icsAdvanced.deficiencyForm.submit" }),
    );

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const call = fetchMock.mock.calls.find(
      ([, init]) => init?.method === "POST",
    );
    expect(String(call![0])).toBe("/api/v1/ics/deficiencies");
    expect(JSON.parse(String(call![1]!.body))).toEqual({
      controlId: "ctl-1",
      title: "Leavers keep access",
      classification: "significant_deficiency",
      remediationDeadline: "2026-12-31",
    });
  });

  it("is not offered to a role the route refuses", () => {
    session.role = "risk_manager";
    renderButton();
    expect(
      screen.queryByRole("button", { name: "icsAdvanced.addDeficiency" }),
    ).toBeNull();
  });
});
