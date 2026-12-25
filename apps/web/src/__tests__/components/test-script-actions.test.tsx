// @vitest-environment jsdom
//
// [OP-517] "Create script" and "Generate" on the test script list were
// buttons without a handler. They now post to
// /api/v1/control-testing/scripts and .../scripts/generate, and are not
// offered to a role those routes refuse.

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

import { ScriptActions } from "@/components/control/test-script-actions";

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      return new Response(JSON.stringify({ data: { id: "sc-1" } }), {
        status: 201,
      });
    }
    if (String(input).startsWith("/api/v1/controls")) {
      return new Response(
        JSON.stringify({ data: [{ id: "ctl-1", title: "Backup restore" }] }),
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

function renderActions(onCreated = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <ScriptActions onCreated={onCreated} />
    </QueryClientProvider>,
  );
  return onCreated;
}

function postedCall() {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
  return { url: String(call![0]), body: JSON.parse(String(call![1]!.body)) };
}

async function pickControl() {
  await screen.findByRole("option", { name: "Backup restore" });
  fireEvent.change(
    screen.getByLabelText(/^controlTesting\.scripts\.form\.control/),
    { target: { value: "ctl-1" } },
  );
}

describe("test script actions", () => {
  it("creates a manual script with its content and frequency", async () => {
    const onCreated = renderActions();
    fireEvent.click(
      screen.getByRole("button", { name: "controlTesting.scripts.create" }),
    );
    await pickControl();
    fireEvent.change(
      screen.getByLabelText(/^controlTesting\.scripts\.form\.name/),
      { target: { value: "Restore drill" } },
    );
    fireEvent.change(
      screen.getByLabelText(/^controlTesting\.scripts\.form\.scriptContent/),
      { target: { value: "1. Restore the latest backup" } },
    );
    fireEvent.change(
      screen.getByLabelText(/^controlTesting\.scripts\.form\.frequency/),
      { target: { value: "quarterly" } },
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "controlTesting.scripts.form.submit",
      }),
    );

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(postedCall()).toEqual({
      url: "/api/v1/control-testing/scripts",
      body: {
        controlId: "ctl-1",
        name: "Restore drill",
        testType: "manual",
        scriptContent: "1. Restore the latest backup",
        frequency: "quarterly",
      },
    });
  });

  it("generates a hybrid script for the chosen control by default", async () => {
    const onCreated = renderActions();
    fireEvent.click(
      screen.getByRole("button", { name: "controlTesting.scripts.aiGenerate" }),
    );
    await pickControl();
    fireEvent.click(
      screen.getByRole("button", {
        name: "controlTesting.scripts.generateForm.submit",
      }),
    );

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(postedCall()).toEqual({
      url: "/api/v1/control-testing/scripts/generate",
      body: { controlId: "ctl-1", testType: "hybrid", locale: "de" },
    });
  });

  it("is not offered to a role the routes refuse", () => {
    session.role = "viewer";
    renderActions();
    expect(
      screen.queryByRole("button", { name: "controlTesting.scripts.create" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "controlTesting.scripts.aiGenerate",
      }),
    ).toBeNull();
  });
});
