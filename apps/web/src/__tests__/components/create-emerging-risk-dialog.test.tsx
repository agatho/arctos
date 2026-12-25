// @vitest-environment jsdom
//
// [OP-517] "Add emerging risk" on the radar was a button without a handler.
// It now posts the dialog's fields (with the schema's required enums
// preset) to /api/v1/erm/emerging-risks, and is not offered to a role the
// route refuses.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import React from "react";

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

import { CreateEmergingRiskButton } from "@/components/risk/create-emerging-risk-dialog";

const fetchMock = vi.fn(
  async (_input: RequestInfo | URL, _init?: RequestInit) =>
    new Response(JSON.stringify({ data: { id: "er-1" } }), { status: 201 }),
);

beforeEach(() => {
  session.role = "risk_manager";
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
});
afterEach(cleanup);

describe("create emerging risk", () => {
  it("posts title, category and the preset assessment", async () => {
    const onCreated = vi.fn();
    render(<CreateEmergingRiskButton onCreated={onCreated} />);
    fireEvent.click(
      screen.getByRole("button", { name: "ermAdvanced.addEmergingRisk" }),
    );
    fireEvent.change(
      screen.getByLabelText(/^ermAdvanced\.emergingForm\.title/),
      { target: { value: "Quantum-safe cryptography deadline" } },
    );
    fireEvent.change(screen.getByLabelText(/^ermAdvanced\.category/), {
      target: { value: "cyber" },
    });
    fireEvent.change(screen.getByLabelText(/^ermAdvanced\.timeHorizon/), {
      target: { value: "5y" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "ermAdvanced.emergingForm.submit" }),
    );

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("/api/v1/erm/emerging-risks");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init!.body))).toEqual({
      title: "Quantum-safe cryptography deadline",
      category: "cyber",
      timeHorizon: "5y",
      potentialImpact: "moderate",
      probabilityTrend: "stable",
    });
  });

  it("is not offered to a role the route refuses", () => {
    session.role = "control_owner";
    render(<CreateEmergingRiskButton onCreated={vi.fn()} />);
    expect(
      screen.queryByRole("button", { name: "ermAdvanced.addEmergingRisk" }),
    ).toBeNull();
  });
});
