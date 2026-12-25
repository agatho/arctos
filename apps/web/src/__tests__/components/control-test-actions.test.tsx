// @vitest-environment jsdom
//
// [OP-515] A control test's result is recorded from the control page
// (PUT /api/v1/control-tests/:id) and a new test can be planned
// (POST /api/v1/control-tests). First-line users only see "record result"
// on tests they perform, as the route (OP-513) refuses the others.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import React from "react";

const auth = vi.hoisted(() => ({
  userId: "user-me",
  roles: ["risk_manager"] as string[],
}));

vi.mock("next-intl", () => ({
  useTranslations:
    (ns?: string) => (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    },
  useLocale: () => "de",
}));

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: {
      user: {
        id: auth.userId,
        currentOrgId: "org-1",
        roles: auth.roles.map((role) => ({ orgId: "org-1", role })),
      },
    },
  }),
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

import {
  PlanControlTestButton,
  RecordTestResultButton,
} from "@/components/control/control-test-actions";
import type { ControlTest } from "@grc/shared";

const TEST: ControlTest = {
  id: "t-1",
  orgId: "org-1",
  controlId: "c-1",
  testType: "operating_effectiveness",
  status: "planned",
  testerId: "user-tester",
  testDate: "2026-11-15",
  sampleSize: 10,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === "/api/v1/control-tests/t-1" && !init?.method) {
      return new Response(
        JSON.stringify({ data: { sampleDescription: "Ten invoices" } }),
        { status: 200 },
      );
    }
    if (init?.method === "PUT" || init?.method === "POST") {
      return new Response(JSON.stringify({ data: { id: "t-1" } }), {
        status: init.method === "POST" ? 201 : 200,
      });
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  },
);

function callWith(method: string) {
  return fetchMock.mock.calls.find(([, init]) => init?.method === method);
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  auth.userId = "user-me";
  auth.roles = ["risk_manager"];
});
afterEach(cleanup);

describe("record test result", () => {
  it("sends the results and only the changed fields", async () => {
    const onSaved = vi.fn();
    render(<RecordTestResultButton test={TEST} onSaved={onSaved} />);

    fireEvent.click(screen.getByText("controls.tests.actions.recordResult"));
    // The stored sample description is loaded, and not sent back unchanged.
    await waitFor(() =>
      expect(
        (
          screen.getByLabelText(
            "controls.tests.actions.sampleDescription",
          ) as HTMLTextAreaElement
        ).value,
      ).toBe("Ten invoices"),
    );

    fireEvent.change(
      screen.getByLabelText("controls.tests.actions.todResult"),
      { target: { value: "effective" } },
    );
    fireEvent.change(
      screen.getByLabelText("controls.tests.actions.toeResult"),
      { target: { value: "partially_effective" } },
    );
    fireEvent.change(
      screen.getByLabelText("controls.tests.actions.conclusion"),
      { target: { value: "Two of ten invoices lacked a second signature." } },
    );
    fireEvent.click(screen.getByText("controls.tests.actions.save"));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const call = callWith("PUT");
    expect(String(call![0])).toBe("/api/v1/control-tests/t-1");
    expect(JSON.parse(String(call![1]!.body))).toEqual({
      todResult: "effective",
      toeResult: "partially_effective",
      conclusion: "Two of ten invoices lacked a second signature.",
    });
  });

  it("is hidden from a first-line user who is not the tester", () => {
    auth.roles = ["control_owner"];
    render(<RecordTestResultButton test={TEST} onSaved={vi.fn()} />);
    expect(screen.queryByText("controls.tests.actions.recordResult")).toBe(
      null,
    );
  });

  it("is shown to a first-line user who is the tester", () => {
    auth.roles = ["control_owner"];
    auth.userId = "user-tester";
    render(<RecordTestResultButton test={TEST} onSaved={vi.fn()} />);
    expect(
      screen.getByText("controls.tests.actions.recordResult"),
    ).toBeTruthy();
  });

  it("is shown to the CISO, whom the ICS matrix admits (OP-519)", () => {
    auth.roles = ["ciso"];
    render(<RecordTestResultButton test={TEST} onSaved={vi.fn()} />);
    expect(
      screen.getByText("controls.tests.actions.recordResult"),
    ).toBeTruthy();
  });

  it("is hidden from roles the route does not admit", () => {
    auth.roles = ["viewer"];
    render(<RecordTestResultButton test={TEST} onSaved={vi.fn()} />);
    expect(screen.queryByText("controls.tests.actions.recordResult")).toBe(
      null,
    );
  });

  it("shows the translated error, not the server text", async () => {
    fetchMock.mockImplementationOnce(
      async () => new Response(JSON.stringify({}), { status: 200 }),
    );
    fetchMock.mockImplementationOnce(
      async () =>
        new Response(
          JSON.stringify({
            error: "Only the owner or an oversight role may change this record",
            code: "not_owner",
          }),
          { status: 403 },
        ),
    );
    render(<RecordTestResultButton test={TEST} onSaved={vi.fn()} />);
    fireEvent.click(screen.getByText("controls.tests.actions.recordResult"));
    fireEvent.click(screen.getByText("controls.tests.actions.save"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("oversight role");
  });
});

describe("plan test", () => {
  it("posts the new test for the control", async () => {
    auth.roles = ["auditor"];
    const onSaved = vi.fn();
    render(<PlanControlTestButton controlId="c-1" onSaved={onSaved} />);
    fireEvent.click(screen.getByText("controls.tests.actions.planTest"));
    fireEvent.change(screen.getByLabelText("controls.tests.typeLabel"), {
      target: { value: "operating_effectiveness" },
    });
    fireEvent.change(screen.getByLabelText("controls.tests.sampleSize"), {
      target: { value: "25" },
    });
    const buttons = screen.getAllByText("controls.tests.actions.planTest");
    fireEvent.click(buttons[buttons.length - 1]);

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const call = callWith("POST");
    expect(String(call![0])).toBe("/api/v1/control-tests");
    expect(JSON.parse(String(call![1]!.body))).toEqual({
      controlId: "c-1",
      testType: "operating_effectiveness",
      sampleSize: 25,
    });
  });

  it("is hidden from roles the route does not admit", () => {
    auth.roles = ["process_owner"];
    render(<PlanControlTestButton controlId="c-1" onSaved={vi.fn()} />);
    expect(screen.queryByText("controls.tests.actions.planTest")).toBe(null);
  });
});
