// [OP-470] Review cycles — route contract: creation with member check,
// start/cancel transitions, the reviewer whose turn it is, and the ordered
// hand-over to the next reviewer.

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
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

const NOW = new Date("2026-10-01T10:00:00Z");

function cycle(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    orgId: ORG_ID,
    entityType: "document",
    entityId: ENTITY_ID,
    name: "Policy review",
    reviewers: [
      { userId: OTHER_USER, order: 0 },
      { userId: USER_ID, order: 1 },
    ],
    currentReviewerIndex: 0,
    status: "pending",
    escalationDays: 5,
    escalationTo: null,
    startedAt: null,
    completedAt: null,
    dueDate: null,
    createdAt: NOW,
    createdBy: USER_ID,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  reset();
});

describe("GET/POST /api/v1/review-cycles", () => {
  it("lists cycles with reviewer count and entity name", async () => {
    const { dbFns } = await import("./helpers/admin-workflows-mock");
    dbFns.lookupWorkflowEntityLabels.mockResolvedValue(
      new Map([[`document:${ENTITY_ID}`, "Access policy"]]),
    );
    state.selects = [[cycle()], [{ value: 1 }], []];
    const { GET } = await import("@/app/api/v1/review-cycles/route");
    const res = await GET(req("/review-cycles"), undefined as never);
    expect(res.status).toBe(200);
    const [dto] = (await res.json()).data;
    expect(dto).toMatchObject({
      name: "Policy review",
      entityName: "Access policy",
      reviewerCount: 2,
      escalationDays: 5,
      status: "pending",
      canDecide: false,
    });
  });

  it("refuses an empty reviewer list with 422", async () => {
    const { POST } = await import("@/app/api/v1/review-cycles/route");
    const res = await POST(
      req("/review-cycles", {
        method: "POST",
        body: {
          name: "x",
          entityType: "document",
          entityId: ENTITY_ID,
          reviewerIds: [],
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("refuses a reviewer who is not a member", async () => {
    state.selects = [[{ userId: OTHER_USER }]];
    const { POST } = await import("@/app/api/v1/review-cycles/route");
    const res = await POST(
      req("/review-cycles", {
        method: "POST",
        body: {
          name: "x",
          entityType: "document",
          entityId: ENTITY_ID,
          reviewerIds: [OTHER_USER, "66666666-6666-4666-8666-666666666666"],
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
    expect(state.calls.insert).toBe(0);
  });

  it("refuses a record that does not exist", async () => {
    const { dbFns } = await import("./helpers/admin-workflows-mock");
    dbFns.workflowEntityExists.mockResolvedValue(false);
    state.selects = [[{ userId: OTHER_USER }]];
    const { POST } = await import("@/app/api/v1/review-cycles/route");
    const res = await POST(
      req("/review-cycles", {
        method: "POST",
        body: {
          name: "x",
          entityType: "document",
          entityId: ENTITY_ID,
          reviewerIds: [OTHER_USER],
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("creates a pending cycle with the reviewers in order", async () => {
    state.selects = [[{ userId: OTHER_USER }, { userId: USER_ID }], []];
    state.writes = [[cycle()]];
    const { POST } = await import("@/app/api/v1/review-cycles/route");
    const res = await POST(
      req("/review-cycles", {
        method: "POST",
        body: {
          name: "Policy review",
          entityType: "document",
          entityId: ENTITY_ID,
          reviewerIds: [OTHER_USER, USER_ID],
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    expect(state.values[0]).toMatchObject({
      status: "pending",
      reviewers: [
        { userId: OTHER_USER, order: 0 },
        { userId: USER_ID, order: 1 },
      ],
    });
  });

  it("needs the admin role to create", async () => {
    state.auth = new Response(null, { status: 403 });
    const { POST } = await import("@/app/api/v1/review-cycles/route");
    const res = await POST(
      req("/review-cycles", { method: "POST", body: {} }),
      undefined as never,
    );
    expect(res.status).toBe(403);
  });
});

describe("/api/v1/review-cycles/:id", () => {
  it("answers 404 for an unknown cycle", async () => {
    state.selects = [[]];
    const { GET } = await import("@/app/api/v1/review-cycles/[id]/route");
    const res = await GET(req(`/review-cycles/${ID}`), params({ id: ID }));
    expect(res.status).toBe(404);
  });

  it("refuses to edit a cycle that has started", async () => {
    state.selects = [[cycle({ status: "in_review" })]];
    const { PATCH } = await import("@/app/api/v1/review-cycles/[id]/route");
    const res = await PATCH(
      req(`/review-cycles/${ID}`, { method: "PATCH", body: { name: "New" } }),
      params({ id: ID }),
    );
    expect(res.status).toBe(409);
  });

  it("keeps a cycle with decisions", async () => {
    state.selects = [[cycle({ status: "cancelled" })], [{ id: "d1" }]];
    const { DELETE } = await import("@/app/api/v1/review-cycles/[id]/route");
    const res = await DELETE(
      req(`/review-cycles/${ID}`, { method: "DELETE" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(409);
    expect(state.calls.delete).toBe(0);
  });
});

describe("POST /api/v1/review-cycles/:id/status", () => {
  it("starts a pending cycle and notifies the first reviewer", async () => {
    state.selects = [[cycle()], []];
    state.writes = [[cycle({ status: "in_review", startedAt: NOW })], []];
    const { POST } =
      await import("@/app/api/v1/review-cycles/[id]/status/route");
    const res = await POST(
      req(`/review-cycles/${ID}/status`, {
        method: "POST",
        body: { action: "start" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(200);
    expect(state.sets[0]).toMatchObject({
      status: "in_review",
      currentReviewerIndex: 0,
    });
    const notifications = state.values[0] as Array<{
      userId: string;
      templateKey: string;
    }>;
    expect(notifications[0]).toMatchObject({
      userId: OTHER_USER,
      templateKey: "review_cycle_assigned",
    });
  });

  it("does not start a cycle twice", async () => {
    state.selects = [[cycle({ status: "in_review" })]];
    const { POST } =
      await import("@/app/api/v1/review-cycles/[id]/status/route");
    const res = await POST(
      req(`/review-cycles/${ID}/status`, {
        method: "POST",
        body: { action: "start" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(409);
  });

  it("refuses an unknown action with 422", async () => {
    const { POST } =
      await import("@/app/api/v1/review-cycles/[id]/status/route");
    const res = await POST(
      req(`/review-cycles/${ID}/status`, {
        method: "POST",
        body: { action: "approve" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(422);
  });
});

describe("POST /api/v1/review-cycles/:id/decide", () => {
  it("refuses a reviewer whose turn it is not", async () => {
    state.auth = authCtx(["admin"], USER_ID);
    state.selects = [[cycle({ status: "in_review" })]];
    const { POST } =
      await import("@/app/api/v1/review-cycles/[id]/decide/route");
    const res = await POST(
      req(`/review-cycles/${ID}/decide`, {
        method: "POST",
        body: { decision: "approved" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(403);
  });

  it("hands the cycle to the next reviewer on approval", async () => {
    state.auth = authCtx(["control_owner"], OTHER_USER);
    const open = cycle({ status: "in_review", startedAt: NOW });
    state.selects = [[open], [open], []];
    state.writes = [[{ ...open, currentReviewerIndex: 1 }], [], []];
    const { POST } =
      await import("@/app/api/v1/review-cycles/[id]/decide/route");
    const res = await POST(
      req(`/review-cycles/${ID}/decide`, {
        method: "POST",
        body: { decision: "approved" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(200);
    expect(state.sets[0]).toMatchObject({
      status: "in_review",
      currentReviewerIndex: 1,
    });
    expect(state.values[0]).toMatchObject({
      reviewerId: OTHER_USER,
      decision: "approved",
    });
    const notifications = state.values[1] as Array<{ userId: string }>;
    expect(notifications.map((n) => n.userId)).toEqual([USER_ID]);
  });

  it("answers 409 for a cycle that is not open", async () => {
    state.selects = [[cycle({ status: "approved" })]];
    const { POST } =
      await import("@/app/api/v1/review-cycles/[id]/decide/route");
    const res = await POST(
      req(`/review-cycles/${ID}/decide`, {
        method: "POST",
        body: { decision: "approved" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(409);
  });
});
