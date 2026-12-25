// [OP-472] /api/v1/evidence-requests — dashboard list, create with
// notification, edit/delete guards and the request -> submitted ->
// accepted/rejected workflow.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeRequest, makeParams } from "./helpers/mock-context";
import { makeQueueDb } from "./helpers/queue-db";

const q = makeQueueDb();
const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();
const checkOrgRefsMock = vi.fn();
const checkOrgMemberMock = vi.fn();

vi.mock("@grc/db", async () => {
  const actual = await vi.importActual<typeof import("@grc/db")>("@grc/db");
  return {
    ...actual,
    get db() {
      return q.db;
    },
  };
});

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  withAuditContext: async (_ctx: unknown, fn: (tx: unknown) => unknown) =>
    fn(q.db),
  paginate: (req: Request) => ({
    page: 1,
    limit: 50,
    offset: 0,
    searchParams: new URL(req.url).searchParams,
  }),
  PaginationError: class PaginationError extends Error {},
}));

vi.mock("@/lib/org-refs", () => ({
  get checkOrgRefs() {
    return checkOrgRefsMock;
  },
  get checkOrgMember() {
    return checkOrgMemberMock;
  },
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const ME = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const REQ_ID = "44444444-4444-4444-8444-444444444444";
const BASE = "http://localhost/api/v1/evidence-requests";

const ctx = (roles: string[] = ["auditor"]) => ({
  session: { user: { id: ME, email: "me@example.com" } },
  orgId: ORG,
  userId: ME,
  roles,
});

function storedRow(over: Record<string, unknown> = {}) {
  return {
    id: REQ_ID,
    orgId: ORG,
    title: "Q3 access review export",
    requestedBy: ME,
    requestedFrom: OTHER,
    dueDate: "2026-11-30",
    status: "open",
    priority: "high",
    lastReminder: null,
    ...over,
  };
}

beforeEach(() => {
  q.reset();
  withAuthMock.mockReset().mockResolvedValue(ctx());
  requireModuleMock.mockReset().mockResolvedValue(null);
  checkOrgRefsMock.mockReset().mockResolvedValue(null);
  checkOrgMemberMock.mockReset().mockResolvedValue(null);
});

describe("GET /evidence-requests", () => {
  it("answers with the KPI dashboard the page reads", async () => {
    q.queue(
      [
        {
          id: REQ_ID,
          title: "Q3 access review export",
          controlTitle: "Access review",
          controlElementId: "CTL00000007",
          requestedByName: "Ada Auditor",
          dueDate: "2020-01-01",
          priority: "high",
          status: "pending",
        },
      ],
      [{ total: 1 }],
      [{ open: 0, overdue: 1, answered: 3, avgResponseDays: 2.5 }],
    );
    const { GET } = await import("@/app/api/v1/evidence-requests/route");
    const res = await GET(makeRequest(BASE), undefined as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({
      open: 0,
      overdue: 1,
      answered: 3,
      avgResponseDays: 2.5,
    });
    expect(body.data.requests[0]).toMatchObject({
      controlRef: "CTL00000007",
      requestedBy: "Ada Auditor",
      deadline: "2020-01-01",
      status: "overdue",
    });
    expect(body.pagination.total).toBe(1);
  });

  it("refuses an unknown status filter with 422", async () => {
    const { GET } = await import("@/app/api/v1/evidence-requests/route");
    const res = await GET(
      makeRequest(`${BASE}?status=lost`),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("is hidden when the ICS module is off", async () => {
    requireModuleMock.mockResolvedValue(new Response(null, { status: 404 }));
    const { GET } = await import("@/app/api/v1/evidence-requests/route");
    const res = await GET(makeRequest(BASE), undefined as never);
    expect(res.status).toBe(404);
    expect(requireModuleMock).toHaveBeenCalledWith("ics", ORG, "GET");
    expect(q.calls()).toBe(0);
  });
});

describe("POST /evidence-requests", () => {
  it("creates the request and notifies the assignee with a body key", async () => {
    q.queue([{ id: REQ_ID }]);
    const { POST } = await import("@/app/api/v1/evidence-requests/route");
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: {
          title: "Q3 export",
          requestedFrom: OTHER,
          dueDate: "2026-11-30",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    expect(q.inserts[0]).toMatchObject({
      orgId: ORG,
      requestedBy: ME,
      requestedFrom: OTHER,
      status: "open",
      priority: "medium",
    });
    expect(q.inserts[1]).toMatchObject({
      userId: OTHER,
      templateKey: "evidence_request_assigned",
      templateData: { bodyKey: "evidence_request_assigned" },
    });
    expect(withAuthMock.mock.calls[0]).not.toContain("viewer");
  });

  // [OP-497] The reader's language is applied when the row is read; the row
  // carries the key and the ISO date, and its stored fallback text comes from
  // the same catalogue entry with the date formatted.
  it("stores the due date as an ISO param and a formatted fallback text", async () => {
    q.queue([{ id: REQ_ID }]);
    const { POST } = await import("@/app/api/v1/evidence-requests/route");
    await POST(
      makeRequest(BASE, {
        method: "POST",
        body: {
          title: "Q3 export",
          requestedFrom: OTHER,
          dueDate: "2026-11-30",
        },
      }),
      undefined as never,
    );
    const note = q.inserts[1] as {
      title: string;
      message: string;
      templateData: { bodyKey: string; bodyParams: Record<string, unknown> };
    };
    expect(note.templateData.bodyParams).toEqual({
      requestTitle: "Q3 export",
      dueDate: "2026-11-30",
    });
    expect(note.message).toContain("30.11.2026");
    expect(note.message).not.toContain("2026-11-30");
  });

  it("uses the undated key for a request without a due date", async () => {
    q.queue([{ id: REQ_ID }]);
    const { POST } = await import("@/app/api/v1/evidence-requests/route");
    await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { title: "Q3 export", requestedFrom: OTHER },
      }),
      undefined as never,
    );
    const note = q.inserts[1] as {
      message: string;
      templateData: { bodyKey: string; bodyParams: Record<string, unknown> };
    };
    expect(note.templateData.bodyKey).toBe("evidence_request_assigned_undated");
    expect(note.templateData.bodyParams).toEqual({ requestTitle: "Q3 export" });
    expect(note.message).not.toContain("-");
  });

  it("rejects an invalid body with 422", async () => {
    const { POST } = await import("@/app/api/v1/evidence-requests/route");
    const res = await POST(
      makeRequest(BASE, { method: "POST", body: { title: "" } }),
      undefined as never,
    );
    expect(res.status).toBe(422);
    expect(q.inserts).toHaveLength(0);
  });

  it("passes the role refusal through", async () => {
    withAuthMock.mockResolvedValue(new Response(null, { status: 403 }));
    const { POST } = await import("@/app/api/v1/evidence-requests/route");
    const res = await POST(
      makeRequest(BASE, { method: "POST", body: {} }),
      undefined as never,
    );
    expect(res.status).toBe(403);
  });

  it("rejects an assignee outside the organisation", async () => {
    checkOrgMemberMock.mockResolvedValue(
      Response.json({ error: "not a member" }, { status: 422 }),
    );
    const { POST } = await import("@/app/api/v1/evidence-requests/route");
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { title: "x", requestedFrom: OTHER },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
    expect(q.inserts).toHaveLength(0);
  });
});

describe("/evidence-requests/:id", () => {
  const params = makeParams({ id: REQ_ID });

  it("404s an unknown request", async () => {
    const { GET } = await import("@/app/api/v1/evidence-requests/[id]/route");
    const res = await GET(makeRequest(`${BASE}/${REQ_ID}`), { params });
    expect(res.status).toBe(404);
  });

  it("422s a malformed id", async () => {
    const { GET } = await import("@/app/api/v1/evidence-requests/[id]/route");
    const res = await GET(makeRequest(`${BASE}/nope`), {
      params: makeParams({ id: "nope" }),
    });
    expect(res.status).toBe(422);
  });

  it("lets only the requester edit, and only while unanswered", async () => {
    const { PATCH } = await import("@/app/api/v1/evidence-requests/[id]/route");
    q.queue([storedRow({ requestedBy: OTHER })]);
    let res = await PATCH(
      makeRequest(`${BASE}/${REQ_ID}`, {
        method: "PATCH",
        body: { title: "y" },
      }),
      { params },
    );
    expect(res.status).toBe(403);

    q.queue([storedRow({ status: "accepted" })]);
    res = await PATCH(
      makeRequest(`${BASE}/${REQ_ID}`, {
        method: "PATCH",
        body: { title: "y" },
      }),
      { params },
    );
    expect(res.status).toBe(422);

    q.queue([storedRow()], [storedRow({ title: "y" })]);
    res = await PATCH(
      makeRequest(`${BASE}/${REQ_ID}`, {
        method: "PATCH",
        body: { title: "y" },
      }),
      { params },
    );
    expect(res.status).toBe(200);
    expect(q.updates.at(-1)).toEqual({ title: "y" });
  });

  it("refuses to delete an accepted request", async () => {
    const { DELETE } =
      await import("@/app/api/v1/evidence-requests/[id]/route");
    q.queue([storedRow({ status: "accepted" })]);
    const res = await DELETE(
      makeRequest(`${BASE}/${REQ_ID}`, { method: "DELETE" }),
      { params },
    );
    expect(res.status).toBe(422);
  });
});

describe("POST /evidence-requests/:id/transition", () => {
  const params = makeParams({ id: REQ_ID });
  const call = async (body: unknown) => {
    const { POST } =
      await import("@/app/api/v1/evidence-requests/[id]/transition/route");
    return POST(
      makeRequest(`${BASE}/${REQ_ID}/transition`, { method: "POST", body }),
      { params },
    );
  };

  it("lets the assignee submit and notifies the requester", async () => {
    withAuthMock.mockResolvedValue({
      ...ctx(["control_owner"]),
      userId: OTHER,
    });
    q.queue([storedRow()], [storedRow({ status: "submitted" })]);
    const res = await call({ status: "submitted", responseNote: "Attached" });
    expect(res.status).toBe(200);
    expect(q.updates[0]).toMatchObject({
      status: "submitted",
      responseNote: "Attached",
    });
    expect(q.inserts[0]).toMatchObject({
      userId: ME,
      templateKey: "evidence_request_submitted",
    });
  });

  it("does not let the assignee review their own submission", async () => {
    withAuthMock.mockResolvedValue({ ...ctx(["auditor"]), userId: OTHER });
    q.queue([storedRow({ status: "submitted" })]);
    const res = await call({ status: "accepted" });
    expect(res.status).toBe(403);
  });

  it("lets the requester accept and tells the assignee", async () => {
    q.queue([storedRow({ status: "submitted" })], [storedRow()]);
    const res = await call({ status: "accepted" });
    expect(res.status).toBe(200);
    expect(q.inserts[0]).toMatchObject({
      userId: OTHER,
      templateKey: "evidence_request_accepted",
    });
  });

  it("rejects a transition the workflow does not allow", async () => {
    q.queue([storedRow({ status: "accepted" })]);
    const res = await call({ status: "rejected", responseNote: "late" });
    expect(res.status).toBe(422);
    expect(q.updates).toHaveLength(0);
  });

  it("requires a reason for a rejection", async () => {
    q.queue([storedRow({ status: "submitted" })]);
    const res = await call({ status: "rejected" });
    expect(res.status).toBe(422);
  });

  it("404s an unknown request", async () => {
    const res = await call({ status: "cancelled" });
    expect(res.status).toBe(404);
  });
});

describe("POST /evidence-requests/:id/remind", () => {
  const params = makeParams({ id: REQ_ID });
  const call = async () => {
    const { POST } =
      await import("@/app/api/v1/evidence-requests/[id]/remind/route");
    return POST(makeRequest(`${BASE}/${REQ_ID}/remind`, { method: "POST" }), {
      params,
    });
  };

  it("reminds the assignee and counts the reminder", async () => {
    q.queue([storedRow()], [storedRow({ reminderCount: 1 })]);
    const res = await call();
    expect(res.status).toBe(200);
    expect(q.inserts[0]).toMatchObject({
      userId: OTHER,
      templateKey: "evidence_request_reminder",
    });
  });

  it("throttles to one reminder per hour", async () => {
    q.queue([storedRow({ lastReminder: new Date(Date.now() - 60_000) })]);
    const res = await call();
    expect(res.status).toBe(429);
  });
});
