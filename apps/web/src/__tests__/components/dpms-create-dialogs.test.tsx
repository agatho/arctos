// @vitest-environment jsdom
//
// [OP-516] "Add schedule" on the retention page had no handler and the
// consent page could only list. Both now open a create dialog that posts the
// fields of the route's zod schema, shown only to the roles the route admits
// (admin, dpo).

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";

vi.mock("next-intl", () => {
  const make = (ns?: string) => {
    const t = (key: string, params?: Record<string, unknown>) => {
      const full = ns ? `${ns}.${key}` : key;
      return params ? `${full}(${JSON.stringify(params)})` : full;
    };
    t.has = () => true;
    return t;
  };
  return { useTranslations: make, useLocale: () => "de" };
});

const session = vi.hoisted(() => ({ role: "dpo" }));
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

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/layout/module-tab-nav", () => ({
  ModuleTabNav: () => null,
}));

const fetchMock = vi.fn(
  async (_input: RequestInfo | URL, init?: RequestInit) =>
    new Response(
      JSON.stringify(init?.method === "POST" ? { data: {} } : { data: [] }),
      {
        status: init?.method === "POST" ? 201 : 200,
        headers: { "Content-Type": "application/json" },
      },
    ),
);

const postBody = (suffix: string) => {
  const call = fetchMock.mock.calls.find(
    ([u, init]) => String(u).endsWith(suffix) && init?.method === "POST",
  );
  return call ? JSON.parse(String(call[1]?.body)) : undefined;
};

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  session.role = "dpo";
});
afterEach(cleanup);

const change = (label: RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe("retention schedule dialog", () => {
  it("opens from the retention page and posts the schedule", async () => {
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/retention/page");
    render(<Page />);
    fireEvent.click(await screen.findByText("dpmsAdvanced.addSchedule"));

    change(/^dpmsAdvanced\.retentionForm\.name$/, " Personnel files ");
    change(/dpmsAdvanced\.retentionForm\.dataCategory/, "employee_data");
    change(/^dpmsAdvanced\.retentionForm\.retentionPeriodMonths$/, "120");
    change(
      /dpmsAdvanced\.retentionForm\.retentionStartEvent/,
      "employment_end",
    );
    change(/dpmsAdvanced\.retentionForm\.deletionMethod/, "manual");
    change(
      /^dpmsAdvanced\.retentionForm\.legalBasisReference$/,
      "Statutory retention rule",
    );
    fireEvent.click(screen.getByText("dpmsAdvanced.retentionForm.create"));

    await waitFor(() =>
      expect(postBody("/api/v1/dpms/retention-schedules")).toEqual({
        name: "Personnel files",
        dataCategory: "employee_data",
        retentionPeriodMonths: 120,
        retentionStartEvent: "employment_end",
        deletionMethod: "manual",
        legalBasisReference: "Statutory retention rule",
      }),
    );
  });

  it("keeps create disabled until the required fields are set", async () => {
    const { RetentionScheduleDialog } =
      await import("@/components/dpms/retention-schedule-dialog");
    render(
      <RetentionScheduleDialog
        open
        onOpenChange={() => {}}
        onCreated={() => {}}
      />,
    );
    change(/^dpmsAdvanced\.retentionForm\.name$/, "Applicant files");
    const create = screen
      .getByText("dpmsAdvanced.retentionForm.create")
      .closest("button") as HTMLButtonElement;
    expect(create.disabled).toBe(true);
  });

  it("is not offered to a role the route does not admit", async () => {
    session.role = "viewer";
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/retention/page");
    render(<Page />);
    await screen.findByText("dpmsAdvanced.retentionManagement");
    expect(screen.queryByText("dpmsAdvanced.addSchedule")).toBeNull();
  });
});

describe("consent type dialog", () => {
  it("opens from the consent page and posts the consent type", async () => {
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/consent/page");
    render(<Page />);
    fireEvent.click(await screen.findByText("dpmsAdvanced.addConsentType"));

    change(/^dpmsAdvanced\.consentForm\.name$/, "Newsletter");
    change(/dpmsAdvanced\.consentForm\.purpose/, "marketing");
    change(/dpmsAdvanced\.consentForm\.collectionPoint/, "website");
    change(/^dpmsAdvanced\.consentForm\.description$/, "Monthly product news");
    fireEvent.click(
      screen.getByLabelText(
        /^dpmsAdvanced\.consentForm\.requirement\.doubleOptIn$/,
      ),
    );
    fireEvent.click(screen.getByText("dpmsAdvanced.consentForm.create"));

    await waitFor(() =>
      expect(postBody("/api/v1/dpms/consent-types")).toEqual({
        name: "Newsletter",
        purpose: "marketing",
        collectionPoint: "website",
        description: "Monthly product news",
        legalRequirements: {
          granular: true,
          withdrawable: true,
          ageVerification: false,
          doubleOptIn: true,
        },
      }),
    );
  });

  it("is not offered to a role the route does not admit", async () => {
    session.role = "risk_manager";
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/consent/page");
    render(<Page />);
    await screen.findByText("dpmsAdvanced.consentDashboard");
    expect(screen.queryByText("dpmsAdvanced.addConsentType")).toBeNull();
  });
});
