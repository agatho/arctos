// @vitest-environment jsdom
//
// [OP-517] "Create checklist" and "Generate" on the test checklist list were
// buttons without a handler. They now post to
// /api/v1/control-testing/checklists and .../checklists/generate, and are
// not offered to a role those routes refuse.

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
  useLocale: () => "en",
}));

const session = vi.hoisted(() => ({ role: "auditor" }));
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

import { ChecklistActions } from "@/components/control/test-checklist-actions";

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "POST") {
      return new Response(JSON.stringify({ data: { id: "cl-1" } }), {
        status: 201,
      });
    }
    if (String(input).startsWith("/api/v1/controls")) {
      return new Response(
        JSON.stringify({ data: [{ id: "ctl-1", title: "Access review" }] }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  },
);

beforeEach(() => {
  session.role = "auditor";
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
      <ChecklistActions onCreated={onCreated} />
    </QueryClientProvider>,
  );
  return onCreated;
}

function postedCall() {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
  return { url: String(call![0]), body: JSON.parse(String(call![1]!.body)) };
}

async function pickControl() {
  await screen.findByRole("option", { name: "Access review" });
  fireEvent.change(
    screen.getByLabelText(/^controlTesting\.checklists\.form\.control/),
    { target: { value: "ctl-1" } },
  );
}

describe("test checklist actions", () => {
  it("creates a checklist with one item per non-empty line", async () => {
    const onCreated = renderActions();
    fireEvent.click(
      screen.getByRole("button", { name: "controlTesting.checklists.create" }),
    );
    await pickControl();
    fireEvent.change(
      screen.getByLabelText(/^controlTesting\.checklists\.form\.name/),
      { target: { value: "Quarterly access review" } },
    );
    fireEvent.change(
      screen.getByLabelText(/^controlTesting\.checklists\.form\.questions/),
      {
        target: {
          value: "Was every leaver removed?\n\n  Is the review signed? ",
        },
      },
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "controlTesting.checklists.form.submit",
      }),
    );

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(postedCall()).toEqual({
      url: "/api/v1/control-testing/checklists",
      body: {
        controlId: "ctl-1",
        name: "Quarterly access review",
        items: [
          {
            order: 1,
            question: "Was every leaver removed?",
            evidenceRequired: false,
          },
          {
            order: 2,
            question: "Is the review signed?",
            evidenceRequired: false,
          },
        ],
      },
    });
  });

  it("generates a checklist for the chosen control", async () => {
    const onCreated = renderActions();
    fireEvent.click(
      screen.getByRole("button", {
        name: "controlTesting.checklists.aiGenerate",
      }),
    );
    await pickControl();
    fireEvent.change(
      screen.getByLabelText(
        /^controlTesting\.checklists\.generateForm\.context/,
      ),
      { target: { value: "Cloud tenant only" } },
    );
    fireEvent.click(
      screen.getByRole("button", {
        name: "controlTesting.checklists.generateForm.submit",
      }),
    );

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(postedCall()).toEqual({
      url: "/api/v1/control-testing/checklists/generate",
      body: { controlId: "ctl-1", context: "Cloud tenant only", locale: "en" },
    });
  });

  it("is not offered to a role the routes refuse", () => {
    session.role = "risk_manager";
    renderActions();
    expect(
      screen.queryByRole("button", {
        name: "controlTesting.checklists.create",
      }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "controlTesting.checklists.aiGenerate",
      }),
    ).toBeNull();
  });
});
