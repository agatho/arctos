// @vitest-environment jsdom
//
// [OP-515] A risk treatment is progressed from the risk page with
// PUT /api/v1/risks/:id/treatments/:treatmentId. First-line users see the
// edit action only on treatments they are responsible for or of risks they
// own (OP-513 refuses the rest with 403 `not_owner`).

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

import { EditTreatmentButton } from "@/components/risk/treatment-edit-dialog";
import type { RiskTreatment } from "@grc/shared";

const TREATMENT: RiskTreatment & { responsibleName?: string } = {
  id: "tr-1",
  orgId: "org-1",
  riskId: "r-1",
  description: "Introduce dual control for payments",
  responsibleId: "user-resp",
  responsibleName: "Alex Example",
  status: "planned",
  dueDate: "2026-12-31",
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith("/api/v1/users")) {
      return new Response(
        JSON.stringify({
          data: [
            { id: "user-resp", name: "Alex Example" },
            { id: "user-other", name: "Sam Sample" },
          ],
          pagination: { totalPages: 1 },
        }),
        { status: 200 },
      );
    }
    if (init?.method === "PUT") {
      return new Response(JSON.stringify({ data: { id: "tr-1" } }), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({ data: [] }), { status: 200 });
  },
);

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  auth.userId = "user-me";
  auth.roles = ["risk_manager"];
});
afterEach(cleanup);

function renderButton(riskOwnerId: string | null = "user-owner") {
  const onSaved = vi.fn();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <EditTreatmentButton
        riskId="r-1"
        riskOwnerId={riskOwnerId}
        treatment={TREATMENT}
        onSaved={onSaved}
      />
    </QueryClientProvider>,
  );
  return onSaved;
}

const EDIT = "risk.detail.editTreatment";

describe("edit treatment", () => {
  it("sends status, due date and responsible person that changed", async () => {
    const onSaved = renderButton();
    fireEvent.click(screen.getByLabelText(EDIT));
    await screen.findByText("Sam Sample");

    fireEvent.change(screen.getByLabelText("risk.detail.treatmentStatus"), {
      target: { value: "in_progress" },
    });
    fireEvent.change(screen.getByLabelText("risk.detail.treatmentDueDate"), {
      target: { value: "2027-01-31" },
    });
    fireEvent.change(
      screen.getByLabelText("risk.detail.treatmentResponsible"),
      { target: { value: "user-other" } },
    );
    fireEvent.click(screen.getByText("risk.detail.treatmentSave"));

    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    const call = fetchMock.mock.calls.find(([, i]) => i?.method === "PUT");
    expect(String(call![0])).toBe("/api/v1/risks/r-1/treatments/tr-1");
    expect(JSON.parse(String(call![1]!.body))).toEqual({
      status: "in_progress",
      dueDate: "2027-01-31",
      responsibleId: "user-other",
    });
  });

  it("is hidden from a first-line user with no stake in it", () => {
    auth.roles = ["control_owner"];
    renderButton();
    expect(screen.queryByLabelText(EDIT)).toBe(null);
  });

  it("is shown to the responsible person and to the risk owner", () => {
    auth.roles = ["process_owner"];
    auth.userId = "user-resp";
    renderButton();
    expect(screen.getByLabelText(EDIT)).toBeTruthy();
    cleanup();

    auth.userId = "user-owner";
    renderButton("user-owner");
    expect(screen.getByLabelText(EDIT)).toBeTruthy();
  });

  it("is hidden from roles the route does not admit", () => {
    auth.roles = ["ciso"];
    renderButton();
    expect(screen.queryByLabelText(EDIT)).toBe(null);
  });
});
