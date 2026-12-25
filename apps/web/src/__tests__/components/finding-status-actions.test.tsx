// @vitest-environment jsdom
//
// [OP-515] The finding page offers the status transitions of
// VALID_FINDING_TRANSITIONS, minus those the route refuses the user:
// verified, accepted and closed need admin, risk_manager, auditor or ciso
// (OP-513). A click sends PUT /api/v1/findings/:id/status with { status }.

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
  FindingStatusActions,
  allowedFindingTargets,
} from "@/components/control/finding-status-actions";
import { VALID_FINDING_TRANSITIONS } from "@grc/shared";

const fetchMock = vi.fn(
  async () => new Response(JSON.stringify({ data: {} }), { status: 200 }),
);

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  auth.roles = ["risk_manager"];
});
afterEach(cleanup);

const label = (status: string) => `findings.transitions.to.${status}`;

describe("allowedFindingTargets", () => {
  it("gives an independent role every valid transition", () => {
    for (const [from, targets] of Object.entries(VALID_FINDING_TRANSITIONS)) {
      expect(allowedFindingTargets(from, ["auditor"])).toEqual(targets);
    }
  });

  it("keeps verified, accepted and closed from the first line", () => {
    expect(allowedFindingTargets("identified", ["control_owner"])).toEqual([
      "in_remediation",
    ]);
    expect(allowedFindingTargets("remediated", ["process_owner"])).toEqual([
      "in_remediation",
    ]);
    expect(allowedFindingTargets("in_remediation", ["control_owner"])).toEqual([
      "remediated",
      "identified",
    ]);
  });

  it("offers nothing to roles outside the route and from closed", () => {
    expect(allowedFindingTargets("identified", ["viewer"])).toEqual([]);
    expect(allowedFindingTargets("identified", ["dpo"])).toEqual([]);
    expect(allowedFindingTargets("closed", ["admin"])).toEqual([]);
  });
});

describe("FindingStatusActions", () => {
  it("first line: only remediation, and the click sends the status", async () => {
    auth.roles = ["control_owner"];
    const onChanged = vi.fn();
    render(
      <FindingStatusActions
        findingId="f-1"
        status="identified"
        onChanged={onChanged}
      />,
    );
    expect(screen.queryByText(label("accepted"))).toBe(null);
    expect(screen.queryByText(label("closed"))).toBe(null);

    fireEvent.click(screen.getByText(label("in_remediation")));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("/api/v1/findings/f-1/status");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(String(init.body))).toEqual({
      status: "in_remediation",
    });
  });

  it("verifier: closing is confirmed before it is sent", async () => {
    const onChanged = vi.fn();
    render(
      <FindingStatusActions
        findingId="f-1"
        status="verified"
        onChanged={onChanged}
      />,
    );
    expect(screen.getByText(label("in_remediation"))).toBeTruthy();

    fireEvent.click(screen.getByText(label("closed")));
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("findings.transitions.confirmClose"));

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(init.body))).toEqual({ status: "closed" });
  });

  it("renders nothing for a closed finding", () => {
    const { container } = render(
      <FindingStatusActions
        findingId="f-1"
        status="closed"
        onChanged={vi.fn()}
      />,
    );
    expect(container.textContent).toBe("");
  });

  it("shows the translated error, not the server text", async () => {
    fetchMock.mockImplementationOnce(
      async () =>
        new Response(
          JSON.stringify({
            error: "Moving a finding to 'verified' needs a second-line role",
            code: "finding_needs_independent_role",
          }),
          { status: 403 },
        ),
    );
    render(
      <FindingStatusActions
        findingId="f-1"
        status="remediated"
        onChanged={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByText(label("verified")));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("second-line role");
  });
});
