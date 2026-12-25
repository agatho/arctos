// [OP-470] Approval workflows and approval requests — route contract.
//
// The pages /admin/approvals and /admin/approvals/requests called four
// paths that had no route. These tests pin what the routes now do: admin
// guard on the definitions, member check on named approvers, the 409s that
// protect running requests, segregation of duties on decisions, and the
// sequential advance of a request through its steps.

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  apiModule,
  authModule,
  dbModule,
  drizzleModule,
  authCtx,
  ENTITY_ID,
  ID,
  OTHER_USER,
  ORG_ID,
  params,
  req,
  reset,
  state,
  USER_ID,
} from "./helpers/admin-workflows-mock";

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@grc/db", async () =>
  (await import("./helpers/admin-workflows-mock")).dbModule(),
);
vi.mock("@grc/auth", async () =>
  (await import("./helpers/admin-workflows-mock")).authModule(),
);
vi.mock("drizzle-orm", async () =>
  (await import("./helpers/admin-workflows-mock")).drizzleModule(),
);
vi.mock("@/lib/api", async (importOriginal) =>
  (await import("./helpers/admin-workflows-mock")).apiModule(
    await importOriginal(),
  ),
);

// The factories are reached through `await import(...)` inside vi.mock, which
// the dead-export scan cannot follow; this static reference is what it sees.
void [apiModule, authModule, dbModule, drizzleModule];

const NOW = new Date("2026-10-01T10:00:00Z");

function workflow(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    orgId: ORG_ID,
    name: "Two-step sign-off",
    description: null,
    workflowType: "sequential",
    entityType: "risk",
    steps: [
      { name: "Owner", approverIds: [OTHER_USER] },
      { name: "Board", approverIds: [USER_ID] },
    ],
    isTemplate: false,
    isActive: true,
    createdAt: NOW,
    createdBy: USER_ID,
    ...overrides,
  };
}

function request(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    orgId: ORG_ID,
    workflowId: ID,
    entityType: "risk",
    entityId: ENTITY_ID,
    title: "Accept residual risk",
    description: null,
    currentStep: 0,
    status: "pending",
    requestedBy: USER_ID,
    requestedAt: NOW,
    completedAt: null,
    dueDate: null,
    createdAt: NOW,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  reset();
});

describe("GET/POST /api/v1/approvals", () => {
  it("lists workflow definitions with their parsed steps", async () => {
    state.selects = [[workflow()], [{ value: 1 }]];
    const { GET } = await import("@/app/api/v1/approvals/route");
    const res = await GET(req("/approvals?limit=100"), undefined as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0]).toMatchObject({
      name: "Two-step sign-off",
      type: "sequential",
      stepsCount: 2,
      active: true,
    });
    expect(body.pagination.total).toBe(1);
  });

  it("passes the role refusal of withAuth through", async () => {
    state.auth = new Response(null, { status: 403 });
    const { GET } = await import("@/app/api/v1/approvals/route");
    const res = await GET(req("/approvals"), undefined as never);
    expect(res.status).toBe(403);
    expect(state.calls.select).toBe(0);
  });

  it("creates a workflow", async () => {
    // nonMembers: both approvers are members
    state.selects = [[{ userId: OTHER_USER }]];
    state.writes = [
      [workflow({ steps: [{ name: "Owner", approverIds: [OTHER_USER] }] })],
    ];
    const { POST } = await import("@/app/api/v1/approvals/route");
    const res = await POST(
      req("/approvals", {
        method: "POST",
        body: {
          name: "Sign-off",
          steps: [{ name: "Owner", approverIds: [OTHER_USER] }],
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    expect(state.calls.insert).toBe(1);
    expect((await res.json()).data.stepsCount).toBe(1);
  });

  it("refuses a workflow without steps with 422", async () => {
    const { POST } = await import("@/app/api/v1/approvals/route");
    const res = await POST(
      req("/approvals", { method: "POST", body: { name: "x", steps: [] } }),
      undefined as never,
    );
    expect(res.status).toBe(422);
    expect(state.calls.insert).toBe(0);
  });

  it("refuses a step that names neither a role nor an approver", async () => {
    const { POST } = await import("@/app/api/v1/approvals/route");
    const res = await POST(
      req("/approvals", {
        method: "POST",
        body: { name: "x", steps: [{ name: "a" }] },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("refuses a named approver who is not a member", async () => {
    state.selects = [[]];
    const { POST } = await import("@/app/api/v1/approvals/route");
    const res = await POST(
      req("/approvals", {
        method: "POST",
        body: { name: "x", steps: [{ name: "a", approverIds: [OTHER_USER] }] },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
    expect(state.calls.insert).toBe(0);
  });
});

describe("/api/v1/approvals/:id", () => {
  it("answers 404 for an unknown workflow", async () => {
    state.selects = [[]];
    const { PATCH } = await import("@/app/api/v1/approvals/[id]/route");
    const res = await PATCH(
      req(`/approvals/${ID}`, { method: "PATCH", body: { isActive: false } }),
      params({ id: ID }),
    );
    expect(res.status).toBe(404);
  });

  it("answers 422 for an id that is not a UUID", async () => {
    const { GET } = await import("@/app/api/v1/approvals/[id]/route");
    const res = await GET(req("/approvals/abc"), params({ id: "abc" }));
    expect(res.status).toBe(422);
  });

  it("refuses to change the steps while requests are pending", async () => {
    state.selects = [[workflow()], [{ userId: OTHER_USER }], [{ value: 2 }]];
    const { PATCH } = await import("@/app/api/v1/approvals/[id]/route");
    const res = await PATCH(
      req(`/approvals/${ID}`, {
        method: "PATCH",
        body: { steps: [{ name: "Only", approverIds: [OTHER_USER] }] },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(409);
    expect(state.calls.update).toBe(0);
  });

  it("deactivates a workflow", async () => {
    state.selects = [[workflow()]];
    state.writes = [[workflow({ isActive: false })]];
    const { PATCH } = await import("@/app/api/v1/approvals/[id]/route");
    const res = await PATCH(
      req(`/approvals/${ID}`, { method: "PATCH", body: { isActive: false } }),
      params({ id: ID }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.active).toBe(false);
    expect(state.sets).toEqual([{ isActive: false }]);
  });

  it("keeps a workflow that requests have used", async () => {
    state.selects = [[workflow()], [{ value: 3 }]];
    const { DELETE } = await import("@/app/api/v1/approvals/[id]/route");
    const res = await DELETE(
      req(`/approvals/${ID}`, { method: "DELETE" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(409);
    expect(state.calls.delete).toBe(0);
  });

  it("deletes an unused workflow", async () => {
    state.selects = [[workflow()], [{ value: 0 }]];
    const { DELETE } = await import("@/app/api/v1/approvals/[id]/route");
    const res = await DELETE(
      req(`/approvals/${ID}`, { method: "DELETE" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(200);
    expect(state.calls.delete).toBe(1);
  });
});

describe("/api/v1/approvals/requests", () => {
  it("lists the organisation's requests for an admin", async () => {
    state.selects = [
      [{ request: request(), workflow: workflow() }],
      [{ value: 1 }],
      [], // approved steps
      [{ id: USER_ID, name: "Ada", email: "a@example.test" }],
    ];
    const { GET } = await import("@/app/api/v1/approvals/requests/route");
    const res = await GET(
      req("/approvals/requests?status=pending"),
      undefined as never,
    );
    expect(res.status).toBe(200);
    const [dto] = (await res.json()).data;
    expect(dto).toMatchObject({
      title: "Accept residual risk",
      currentStep: "Owner",
      stepsCount: 2,
      requesterName: "Ada",
      // the admin raised it: segregation of duties
      canDecide: false,
      canCancel: true,
    });
  });

  it("refuses an unknown status filter with 422", async () => {
    const { GET } = await import("@/app/api/v1/approvals/requests/route");
    const res = await GET(
      req("/approvals/requests?status=maybe"),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("answers 404 when the workflow does not exist", async () => {
    state.selects = [[]];
    const { POST } = await import("@/app/api/v1/approvals/requests/route");
    const res = await POST(
      req("/approvals/requests", {
        method: "POST",
        body: {
          workflowId: ID,
          entityType: "risk",
          entityId: ENTITY_ID,
          title: "t",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(404);
  });

  it("refuses an inactive workflow with 409", async () => {
    state.selects = [[workflow({ isActive: false })]];
    const { POST } = await import("@/app/api/v1/approvals/requests/route");
    const res = await POST(
      req("/approvals/requests", {
        method: "POST",
        body: {
          workflowId: ID,
          entityType: "risk",
          entityId: ENTITY_ID,
          title: "t",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(409);
  });

  it("refuses a record of another type than the workflow approves", async () => {
    state.selects = [[workflow()]];
    const { POST } = await import("@/app/api/v1/approvals/requests/route");
    const res = await POST(
      req("/approvals/requests", {
        method: "POST",
        body: {
          workflowId: ID,
          entityType: "control",
          entityId: ENTITY_ID,
          title: "t",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("starts a request and notifies the approvers of the first step", async () => {
    state.selects = [
      [workflow()],
      [],
      [{ id: USER_ID, name: "Ada", email: "a@example.test" }],
    ];
    state.writes = [[request()], []];
    const { POST } = await import("@/app/api/v1/approvals/requests/route");
    const res = await POST(
      req("/approvals/requests", {
        method: "POST",
        body: {
          workflowId: ID,
          entityType: "risk",
          entityId: ENTITY_ID,
          title: "Accept residual risk",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    // request + one notification row batch
    expect(state.calls.insert).toBe(2);
    const notifications = state.values[1] as Array<{
      userId: string;
      templateKey: string;
    }>;
    expect(notifications.map((n) => n.userId)).toEqual([OTHER_USER]);
    expect(notifications[0]?.templateKey).toBe("approval_request_assigned");
  });
});

describe("/api/v1/approvals/requests/:id/decide", () => {
  it("does not let the requester decide their own request", async () => {
    state.selects = [[{ request: request(), workflow: workflow() }], []];
    const { POST } =
      await import("@/app/api/v1/approvals/requests/[id]/decide/route");
    const res = await POST(
      req(`/approvals/requests/${ID}/decide`, {
        method: "POST",
        body: { decision: "approved" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(403);
    expect(state.calls.update).toBe(0);
  });

  it("needs a comment for a rejection", async () => {
    const { POST } =
      await import("@/app/api/v1/approvals/requests/[id]/decide/route");
    const res = await POST(
      req(`/approvals/requests/${ID}/decide`, {
        method: "POST",
        body: { decision: "rejected" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(422);
  });

  it("answers 409 for a request that is already decided", async () => {
    state.selects = [
      [
        {
          request: request({ status: "approved", requestedBy: OTHER_USER }),
          workflow: workflow(),
        },
      ],
    ];
    const { POST } =
      await import("@/app/api/v1/approvals/requests/[id]/decide/route");
    const res = await POST(
      req(`/approvals/requests/${ID}/decide`, {
        method: "POST",
        body: { decision: "approved" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(409);
  });

  it("advances a sequential request to the next step", async () => {
    // The caller is OTHER_USER, the named approver of step 1.
    state.auth = authCtx(["risk_manager"], OTHER_USER);
    const pending = request({ requestedBy: USER_ID });
    state.selects = [
      [{ request: pending, workflow: workflow() }], // load
      [], // approved steps (pre-check)
      [pending], // locked row
      [], // approved steps (locked)
      [], // approved steps (dto)
      [{ id: USER_ID, name: "Ada", email: "a@example.test" }], // users (dto)
    ];
    state.writes = [[{ ...pending, currentStep: 1 }], [], []];
    const { POST } =
      await import("@/app/api/v1/approvals/requests/[id]/decide/route");
    const res = await POST(
      req(`/approvals/requests/${ID}/decide`, {
        method: "POST",
        body: { decision: "approved" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(200);
    expect(state.sets[0]).toMatchObject({ status: "pending", currentStep: 1 });
    // decision row recorded for step 0
    expect(state.values[0]).toMatchObject({
      stepNumber: 0,
      decision: "approved",
      approverId: OTHER_USER,
    });
    // the next step's approver (USER_ID) is notified
    const notifications = state.values[1] as Array<{ userId: string }>;
    expect(notifications.map((n) => n.userId)).toEqual([USER_ID]);
    expect((await res.json()).data.currentStep).toBe("Board");
  });
});

describe("/api/v1/approvals/requests/:id (detail, cancel)", () => {
  it("answers 404 for an unknown request", async () => {
    state.selects = [[]];
    const { GET } = await import("@/app/api/v1/approvals/requests/[id]/route");
    const res = await GET(req(`/approvals/requests/${ID}`), params({ id: ID }));
    expect(res.status).toBe(404);
  });

  it("does not let a bystander cancel", async () => {
    state.auth = authCtx(["risk_manager"], OTHER_USER);
    state.selects = [[{ request: request(), workflow: workflow() }]];
    const { POST } =
      await import("@/app/api/v1/approvals/requests/[id]/cancel/route");
    const res = await POST(
      req(`/approvals/requests/${ID}/cancel`, { method: "POST" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(403);
  });

  it("lets the requester withdraw a pending request", async () => {
    state.auth = authCtx(["risk_manager"], USER_ID);
    state.selects = [[{ request: request(), workflow: workflow() }], [], []];
    state.writes = [[request({ status: "cancelled" })]];
    const { POST } =
      await import("@/app/api/v1/approvals/requests/[id]/cancel/route");
    const res = await POST(
      req(`/approvals/requests/${ID}/cancel`, { method: "POST" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.status).toBe("cancelled");
  });
});
