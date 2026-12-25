// [OP-470] Content requests — route contract: creation, the derived
// "overdue" status, the KPI endpoint, and the recipient-only answer that is
// checked against the requested fields.

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  authCtx,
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

function contentRequest(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    orgId: ORG_ID,
    entityType: null,
    entityId: null,
    title: "Headcount per site",
    description: null,
    requestedFields: [
      { key: "headcount", label: "Headcount", required: true },
      { key: "note", label: "Note", required: false },
    ],
    requestedFrom: OTHER_USER,
    requestedBy: USER_ID,
    dueDate: "2020-01-01",
    priority: "high",
    status: "pending",
    responseData: {},
    respondedAt: null,
    reminderCount: 0,
    createdAt: NOW,
    ...overrides,
  };
}

const USERS = [
  { id: USER_ID, name: "Ada", email: "a@example.test" },
  { id: OTHER_USER, name: "Bo", email: "b@example.test" },
];

beforeEach(() => {
  vi.clearAllMocks();
  reset();
});

describe("GET/POST /api/v1/content-requests", () => {
  it("lists requests and derives overdue from the deadline", async () => {
    state.selects = [[contentRequest()], [{ value: 1 }], USERS];
    const { GET } = await import("@/app/api/v1/content-requests/route");
    const res = await GET(req("/content-requests"), undefined as never);
    expect(res.status).toBe(200);
    const [dto] = (await res.json()).data;
    expect(dto).toMatchObject({
      status: "overdue",
      requestedByName: "Ada",
      recipientName: "Bo",
      deadline: "2020-01-01",
      priority: "high",
      canManage: true,
      canRespond: false,
    });
  });

  it("refuses an unknown status filter with 422", async () => {
    const { GET } = await import("@/app/api/v1/content-requests/route");
    const res = await GET(
      req("/content-requests?status=lost"),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("creates a request and notifies the recipient", async () => {
    state.selects = [[{ userId: OTHER_USER }], USERS];
    state.writes = [[contentRequest({ dueDate: "2030-01-01" })], []];
    const { POST } = await import("@/app/api/v1/content-requests/route");
    const res = await POST(
      req("/content-requests", {
        method: "POST",
        body: {
          title: "Headcount per site",
          requestedFrom: OTHER_USER,
          dueDate: "2030-01-01",
          requestedFields: [{ key: "headcount", label: "Headcount" }],
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    expect((await res.json()).data.status).toBe("open");
    const notifications = state.values[1] as Array<{
      userId: string;
      templateKey: string;
    }>;
    expect(notifications[0]).toMatchObject({
      userId: OTHER_USER,
      templateKey: "content_request_assigned",
    });
  });

  it("refuses duplicate field keys with 422", async () => {
    const { POST } = await import("@/app/api/v1/content-requests/route");
    const res = await POST(
      req("/content-requests", {
        method: "POST",
        body: {
          title: "t",
          requestedFrom: OTHER_USER,
          requestedFields: [
            { key: "a", label: "A" },
            { key: "a", label: "B" },
          ],
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("refuses a recipient outside the organisation", async () => {
    state.selects = [[]];
    const { POST } = await import("@/app/api/v1/content-requests/route");
    const res = await POST(
      req("/content-requests", {
        method: "POST",
        body: { title: "t", requestedFrom: OTHER_USER },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
    expect(state.calls.insert).toBe(0);
  });
});

describe("GET /api/v1/content-requests/stats", () => {
  it("returns the four page figures as numbers", async () => {
    state.selects = [
      [{ open: 2, overdue: 1, answered: 3, avgResponseTimeDays: 1.5 }],
    ];
    const { GET } = await import("@/app/api/v1/content-requests/stats/route");
    const res = await GET(req("/content-requests/stats"), undefined as never);
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      open: 2,
      overdue: 1,
      answered: 3,
      avgResponseTimeDays: 1.5,
    });
  });
});

describe("content request actions", () => {
  it("answers 404 for an unknown request", async () => {
    state.selects = [[]];
    const { GET } = await import("@/app/api/v1/content-requests/[id]/route");
    const res = await GET(req(`/content-requests/${ID}`), params({ id: ID }));
    expect(res.status).toBe(404);
  });

  it("lets only the recipient answer", async () => {
    state.auth = authCtx(["admin"], USER_ID);
    state.selects = [[contentRequest()]];
    const { POST } =
      await import("@/app/api/v1/content-requests/[id]/respond/route");
    const res = await POST(
      req(`/content-requests/${ID}/respond`, {
        method: "POST",
        body: { responses: { headcount: "12" } },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(403);
  });

  it("refuses an answer that misses a required field", async () => {
    state.auth = authCtx(["control_owner"], OTHER_USER);
    state.selects = [[contentRequest()]];
    const { POST } =
      await import("@/app/api/v1/content-requests/[id]/respond/route");
    const res = await POST(
      req(`/content-requests/${ID}/respond`, {
        method: "POST",
        body: { responses: { note: "later" } },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(422);
    expect(state.calls.update).toBe(0);
  });

  it("stores the recipient's answer and tells the requester", async () => {
    state.auth = authCtx(["control_owner"], OTHER_USER);
    state.selects = [[contentRequest()], USERS];
    state.writes = [
      [
        contentRequest({
          status: "completed",
          respondedAt: NOW,
          responseData: { responses: { headcount: "12" } },
        }),
      ],
      [],
    ];
    const { POST } =
      await import("@/app/api/v1/content-requests/[id]/respond/route");
    const res = await POST(
      req(`/content-requests/${ID}/respond`, {
        method: "POST",
        body: { responses: { headcount: "12" } },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(200);
    expect(state.sets[0]).toMatchObject({
      status: "completed",
      responseData: { responses: { headcount: "12" } },
    });
    expect((await res.json()).data.status).toBe("answered");
    const notifications = state.values[0] as Array<{ userId: string }>;
    expect(notifications[0]?.userId).toBe(USER_ID);
  });

  it("needs a reason to decline", async () => {
    const { POST } =
      await import("@/app/api/v1/content-requests/[id]/decline/route");
    const res = await POST(
      req(`/content-requests/${ID}/decline`, { method: "POST", body: {} }),
      params({ id: ID }),
    );
    expect(res.status).toBe(422);
  });

  it("refuses to change an answered request", async () => {
    state.selects = [[contentRequest({ status: "completed" })]];
    const { PATCH } = await import("@/app/api/v1/content-requests/[id]/route");
    const res = await PATCH(
      req(`/content-requests/${ID}`, {
        method: "PATCH",
        body: { status: "cancelled" },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(409);
  });

  it("counts a reminder and notifies the recipient", async () => {
    state.selects = [[contentRequest()], USERS];
    state.writes = [[contentRequest({ reminderCount: 1 })], []];
    const { POST } =
      await import("@/app/api/v1/content-requests/[id]/remind/route");
    const res = await POST(
      req(`/content-requests/${ID}/remind`, { method: "POST" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data.reminderCount).toBe(1);
    const notifications = state.values[0] as Array<{
      userId: string;
      templateKey: string;
    }>;
    expect(notifications[0]).toMatchObject({
      userId: OTHER_USER,
      templateKey: "content_request_reminder",
    });
  });
});
