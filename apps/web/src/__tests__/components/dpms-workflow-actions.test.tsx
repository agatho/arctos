// @vitest-environment jsdom
//
// [OP-516] The data protection detail pages move their records through
// the routes that really change the status:
//   - a verified data subject request starts processing through
//     POST /dsr/:id/process (it used to send an empty PUT and an activity,
//     which left the request "verified" for ever);
//   - a data breach offers the next statuses of BREACH_STATUS_TRANSITIONS
//     through POST /breaches/:id/transition, so "remediation" and closing
//     are reachable, and a refused gate is shown as translated blockers;
//   - a DPIA can be submitted for DPO review through
//     POST /dpia/:id/transition, which the approval needs.
// Actions are shown only to the roles the routes admit.
//
// [OP-523] Closing a breach straight from the assessment asks for the
// written reason (Art. 33(5) GDPR); a DSR is rejected with a reason and the
// recorded notice to the data subject (Art. 12(4) GDPR) and can be
// reopened; a DPIA in progress goes only to the DPO's review.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType, ReactNode } from "react";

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

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "rec-1" }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => "/dpms",
}));

vi.mock("@/components/module/module-gate", () => ({
  ModuleGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

type Handler = (
  url: string,
  init?: RequestInit,
) => Response | undefined | Promise<Response | undefined>;
let record: Record<string, unknown> = {};
let handler: Handler = () => undefined;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const custom = await handler(url, init);
    if (custom) return custom;
    if (!init?.method || init.method === "GET") {
      if (url.endsWith("/rec-1")) return json({ data: record });
      return json({ data: [] });
    }
    return json({ data: {} });
  },
);

const posts = (suffix: string) =>
  fetchMock.mock.calls.filter(
    ([u, init]) => String(u).endsWith(suffix) && init?.method === "POST",
  );

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockClear();
  session.role = "dpo";
  handler = () => undefined;
});
afterEach(cleanup);

function renderPage(Page: ComponentType) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

const DSR = {
  id: "rec-1",
  requestType: "access",
  subjectName: "Jane Example",
  subjectEmail: "jane@example.test",
  status: "verified",
  receivedAt: "2026-10-20T10:00:00.000Z",
  deadline: "2026-11-19T10:00:00.000Z",
  verifiedAt: "2026-10-21T10:00:00.000Z",
  activities: [],
};

describe("data subject request: start processing", () => {
  it("posts to the process route, not an empty PUT", async () => {
    record = { ...DSR };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/dsr/[id]/page");
    renderPage(Page);
    fireEvent.click(await screen.findByText("dpms.dsr.startProcessing"));
    await waitFor(() => expect(posts("/dsr/rec-1/process")).toHaveLength(1));
    expect(
      fetchMock.mock.calls.some(([, init]) => init?.method === "PUT"),
    ).toBe(false);
    expect(posts("/activity")).toHaveLength(0);
  });

  it("offers send-response and close through their own routes", async () => {
    record = { ...DSR, status: "processing" };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/dsr/[id]/page");
    renderPage(Page);
    fireEvent.click(await screen.findByText("dpms.dsr.sendResponse"));
    await waitFor(() => expect(posts("/dsr/rec-1/respond")).toHaveLength(1));
  });

  it("shows a refusal instead of swallowing it", async () => {
    record = { ...DSR };
    handler = (url, init) =>
      url.endsWith("/process") && init?.method === "POST"
        ? json({ error: "x", detailCode: "status_precondition" }, 422)
        : undefined;
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/dsr/[id]/page");
    renderPage(Page);
    fireEvent.click(await screen.findByText("dpms.dsr.startProcessing"));
    expect(
      await screen.findByText("apiErrors.details.status_precondition"),
    ).toBeTruthy();
  });

  it("shows no action to a role the routes do not admit", async () => {
    session.role = "viewer";
    record = { ...DSR };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/dsr/[id]/page");
    renderPage(Page);
    await screen.findByText("dpms.dsr.actions");
    expect(screen.queryByText("dpms.dsr.startProcessing")).toBeNull();
  });
});

describe("data subject request: rejection and reopening", () => {
  it("rejects only with a reason and the recorded notice", async () => {
    record = { ...DSR, status: "received" };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/dsr/[id]/page");
    renderPage(Page);
    fireEvent.click(
      await screen.findByText("dpmsAdvanced.dsrRejection.reject"),
    );
    const confirm = (
      await screen.findByText("dpmsAdvanced.dsrRejection.confirm")
    ).closest("button")!;
    expect(confirm.disabled).toBe(true);

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Identity could not be verified" },
    });
    expect(confirm.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);

    await waitFor(() => expect(posts("/dsr/rec-1/transition")).toHaveLength(1));
    const [, init] = posts("/dsr/rec-1/transition")[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({
      targetStatus: "rejected",
      rejectionReason: "Identity could not be verified",
      subjectNotified: true,
    });
  });

  it("shows the refusal of the route in the dialog", async () => {
    record = { ...DSR, status: "received" };
    handler = (url, init) =>
      url.endsWith("/transition") && init?.method === "POST"
        ? json({ error: "x", detailCode: "dsr_rejection_notice_required" }, 422)
        : undefined;
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/dsr/[id]/page");
    renderPage(Page);
    fireEvent.click(
      await screen.findByText("dpmsAdvanced.dsrRejection.reject"),
    );
    fireEvent.change(await screen.findByRole("textbox"), {
      target: { value: "Manifestly unfounded" },
    });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("dpmsAdvanced.dsrRejection.confirm"));
    expect(
      await screen.findByText(
        "apiErrors.details.dsr_rejection_notice_required",
      ),
    ).toBeTruthy();
  });

  it("shows the reason of a rejected request and offers reopening", async () => {
    record = {
      ...DSR,
      status: "rejected",
      rejectionReason: "Identity could not be verified",
      rejectionNotifiedAt: "2026-10-22T10:00:00.000Z",
    };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/dsr/[id]/page");
    renderPage(Page);
    expect(
      await screen.findByText("Identity could not be verified"),
    ).toBeTruthy();
    expect(
      screen.getByText("dpmsAdvanced.dsrRejection.notifiedShown"),
    ).toBeTruthy();
    expect(screen.queryByText("dpmsAdvanced.dsrRejection.reject")).toBeNull();
    fireEvent.click(screen.getByText("dpmsAdvanced.dsrRejection.reopen"));
    await waitFor(() => expect(posts("/dsr/rec-1/transition")).toHaveLength(1));
    const [, init] = posts("/dsr/rec-1/transition")[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({
      targetStatus: "received",
    });
  });

  it("offers no rejection to a role the route does not admit", async () => {
    session.role = "auditor";
    record = { ...DSR, status: "received" };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/dsr/[id]/page");
    renderPage(Page);
    await screen.findByText("dpms.dsr.actions");
    expect(screen.queryByText("dpmsAdvanced.dsrRejection.reject")).toBeNull();
  });
});

const BREACH = {
  id: "rec-1",
  title: "Lost laptop",
  severity: "high",
  status: "assessing",
  detectedAt: new Date().toISOString(),
  isDpaNotificationRequired: true,
  isIndividualNotificationRequired: false,
  notifications: [],
};

describe("data breach: status transitions", () => {
  it("offers exactly the next statuses of the transition table", async () => {
    record = { ...BREACH, status: "assessing" };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/breaches/[id]/page");
    renderPage(Page);
    await screen.findByText("dpms.transitions.breach.remediation");
    expect(
      screen.getByText("dpms.transitions.breach.notifying_dpa"),
    ).toBeTruthy();
    expect(screen.queryByText("dpms.transitions.breach.assessing")).toBeNull();
    expect(
      screen.queryByText("dpms.transitions.breach.notifying_individuals"),
    ).toBeNull();
    // [OP-523] assessing -> closed is in the table now (with a reason).
    expect(screen.getByText("dpms.breaches.closeBreach")).toBeTruthy();
  });

  it("asks for the reason when closing from the assessment and posts it", async () => {
    record = { ...BREACH, status: "assessing" };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/breaches/[id]/page");
    renderPage(Page);
    fireEvent.click(await screen.findByText("dpms.breaches.closeBreach"));
    expect(posts("/breaches/rec-1/transition")).toHaveLength(0);
    const confirm = screen
      .getByText("dpmsAdvanced.breachClosure.confirm")
      .closest("button")!;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(
      screen.getByLabelText("dpmsAdvanced.breachClosure.reasonLabel"),
      { target: { value: "Encrypted device, key not compromised." } },
    );
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(posts("/breaches/rec-1/transition")).toHaveLength(1),
    );
    const [, init] = posts("/breaches/rec-1/transition")[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({
      targetStatus: "closed",
      closureReason: "Encrypted device, key not compromised.",
    });
  });

  it("shows the reason of a breach closed from the assessment", async () => {
    record = {
      ...BREACH,
      status: "closed",
      closureReason: "Encrypted device, key not compromised.",
    };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/breaches/[id]/page");
    renderPage(Page);
    expect(
      await screen.findByText("Encrypted device, key not compromised."),
    ).toBeTruthy();
    expect(
      screen.getByText("dpmsAdvanced.breachClosure.reasonShown"),
    ).toBeTruthy();
  });

  it("moves the breach through the transition route", async () => {
    record = { ...BREACH, status: "assessing" };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/breaches/[id]/page");
    renderPage(Page);
    fireEvent.click(
      await screen.findByText("dpms.transitions.breach.remediation"),
    );
    await waitFor(() =>
      expect(posts("/breaches/rec-1/transition")).toHaveLength(1),
    );
    const [, init] = posts("/breaches/rec-1/transition")[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({
      targetStatus: "remediation",
    });
  });

  it("closes a breach in remediation through the transition route and lists refused gates", async () => {
    record = { ...BREACH, status: "remediation" };
    handler = (url, init) =>
      url.endsWith("/transition") && init?.method === "POST"
        ? json(
            {
              blocked: true,
              blockers: [
                {
                  code: "missing_remediation",
                  message: "server text",
                  severity: "error",
                },
              ],
            },
            422,
          )
        : undefined;
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/breaches/[id]/page");
    renderPage(Page);
    expect(
      screen.queryByText("dpms.transitions.breach.remediation"),
    ).toBeNull();
    fireEvent.click(await screen.findByText("dpms.breaches.closeBreach"));
    expect(
      await screen.findByText("dpms.transitions.blockers.missing_remediation"),
    ).toBeTruthy();
    expect(screen.queryByText("server text")).toBeNull();
    const [, init] = posts("/breaches/rec-1/transition")[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({ targetStatus: "closed" });
    expect(posts("/close")).toHaveLength(0);
  });

  it("shows no transition to a role the route does not admit", async () => {
    session.role = "auditor";
    record = { ...BREACH, status: "assessing" };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/breaches/[id]/page");
    renderPage(Page);
    await screen.findByText("Lost laptop");
    expect(
      screen.queryByText("dpms.transitions.breach.remediation"),
    ).toBeNull();
    expect(screen.queryByText("dpms.breaches.dpaNotification")).toBeNull();
  });
});

const DPIA = {
  id: "rec-1",
  title: "Video surveillance",
  status: "in_progress",
  dpoConsultationRequired: false,
  createdAt: "2026-10-01T10:00:00.000Z",
  updatedAt: "2026-10-02T10:00:00.000Z",
  risks: [],
  measures: [],
};

describe("DPIA: submit for DPO review", () => {
  it("posts the transition to pending_dpo_review", async () => {
    record = { ...DPIA, status: "in_progress" };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/dpia/[id]/page");
    renderPage(Page);
    fireEvent.click(
      await screen.findByText("dpms.transitions.dpia.pending_dpo_review"),
    );
    await waitFor(() =>
      expect(posts("/dpia/rec-1/transition")).toHaveLength(1),
    );
    const [, init] = posts("/dpia/rec-1/transition")[0]!;
    expect(JSON.parse(String(init?.body))).toEqual({
      targetStatus: "pending_dpo_review",
    });
  });

  // [OP-523] The only way out of in_progress is the DPO's review.
  it("follows the route's table: an assessment in progress goes only to the DPO review", async () => {
    record = { ...DPIA, status: "in_progress" };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/dpia/[id]/page");
    renderPage(Page);
    await screen.findByText("dpms.transitions.dpia.pending_dpo_review");
    expect(screen.queryByText("dpms.transitions.dpia.completed")).toBeNull();
    expect(screen.queryByText("dpms.transitions.dpia.draft")).toBeNull();
  });

  it("leaves rejection to the DPO roles", async () => {
    session.role = "risk_manager";
    record = { ...DPIA, status: "pending_dpo_review" };
    const { default: Page } =
      await import("@/app/(dashboard)/dpms/dpia/[id]/page");
    renderPage(Page);
    await screen.findByText("dpms.transitions.dpia.in_progress");
    expect(screen.queryByText("dpms.transitions.dpia.rejected")).toBeNull();
    expect(screen.queryByText("dpms.transitions.dpia.approved")).toBeNull();
  });
});
