// [OP-472] /api/v1/exception-reports and /api/v1/root-cause-analysis.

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
const ENTITY = "33333333-3333-4333-8333-333333333333";
const ID = "44444444-4444-4444-8444-444444444444";

const ctx = (roles: string[]) => ({
  session: { user: { id: ME } },
  orgId: ORG,
  userId: ME,
  roles,
});

beforeEach(() => {
  q.reset();
  withAuthMock.mockReset().mockResolvedValue(ctx(["auditor"]));
  requireModuleMock.mockReset().mockResolvedValue(null);
  checkOrgRefsMock.mockReset().mockResolvedValue(null);
  checkOrgMemberMock.mockReset().mockResolvedValue(null);
});

describe("exception reports", () => {
  const BASE = "http://localhost/api/v1/exception-reports";
  const params = makeParams({ id: ID });

  it("lists with a numeric deviation and filters by resolution", async () => {
    q.queue(
      [
        {
          id: ID,
          title: "MFA below target",
          severity: "high",
          isResolved: false,
          deviation: "-3.50",
        },
      ],
      [{ total: 1 }],
    );
    const { GET } = await import("@/app/api/v1/exception-reports/route");
    const res = await GET(
      makeRequest(`${BASE}?limit=50&isResolved=false`),
      undefined as never,
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0].deviation).toBe(-3.5);
    expect(requireModuleMock).toHaveBeenCalledWith("audit", ORG, "GET");
  });

  it("422s an unknown severity filter", async () => {
    const { GET } = await import("@/app/api/v1/exception-reports/route");
    const res = await GET(
      makeRequest(`${BASE}?severity=apocalyptic`),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("creates a report after checking the referenced object", async () => {
    q.queue([{ id: ID, deviation: null }]);
    const { POST } = await import("@/app/api/v1/exception-reports/route");
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: {
          entityType: "control",
          entityId: ENTITY,
          exceptionType: "control_failure",
          title: "Approval missing",
          deviation: 12.5,
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    expect(checkOrgRefsMock.mock.calls[0][1][0]).toMatchObject({
      field: "entityId",
      id: ENTITY,
    });
    expect(q.inserts[0]).toMatchObject({
      entityType: "control",
      deviation: "12.5",
      isResolved: false,
      createdBy: ME,
    });
  });

  it("refuses a reference to another organisation's object", async () => {
    checkOrgRefsMock.mockResolvedValue(
      Response.json({ error: "foreign" }, { status: 422 }),
    );
    const { POST } = await import("@/app/api/v1/exception-reports/route");
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: {
          entityType: "risk",
          entityId: ENTITY,
          exceptionType: "variance",
          title: "x",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
    expect(q.inserts).toHaveLength(0);
  });

  it("resolves an open exception and refuses a second resolution", async () => {
    const { POST } =
      await import("@/app/api/v1/exception-reports/[id]/resolve/route");
    q.queue([{ isResolved: false }], [{ id: ID, deviation: null }]);
    let res = await POST(
      makeRequest(`${BASE}/${ID}/resolve`, {
        method: "POST",
        body: { resolutionNote: "Threshold restored" },
      }),
      { params },
    );
    expect(res.status).toBe(200);
    expect(q.updates[0]).toMatchObject({
      isResolved: true,
      resolvedBy: ME,
      resolutionNote: "Threshold restored",
    });

    q.queue([{ isResolved: true }]);
    res = await POST(
      makeRequest(`${BASE}/${ID}/resolve`, {
        method: "POST",
        body: { resolutionNote: "again" },
      }),
      { params },
    );
    expect(res.status).toBe(422);
  });

  it("reopens only a resolved exception, with a reason", async () => {
    const { POST } =
      await import("@/app/api/v1/exception-reports/[id]/reopen/route");
    q.queue([{ isResolved: true }]);
    let res = await POST(
      makeRequest(`${BASE}/${ID}/reopen`, { method: "POST", body: {} }),
      { params },
    );
    expect(res.status).toBe(422);

    q.queue([{ isResolved: false }]);
    res = await POST(
      makeRequest(`${BASE}/${ID}/reopen`, {
        method: "POST",
        body: { reason: "recurred" },
      }),
      { params },
    );
    expect(res.status).toBe(422);
  });

  it("does not edit or delete a resolved exception, and 404s unknown ids", async () => {
    const mod = await import("@/app/api/v1/exception-reports/[id]/route");
    q.queue([{ isResolved: true }]);
    expect(
      (
        await mod.PATCH(
          makeRequest(`${BASE}/${ID}`, {
            method: "PATCH",
            body: { title: "y" },
          }),
          { params },
        )
      ).status,
    ).toBe(422);
    q.queue([{ isResolved: true }]);
    expect(
      (
        await mod.DELETE(makeRequest(`${BASE}/${ID}`, { method: "DELETE" }), {
          params,
        })
      ).status,
    ).toBe(422);
    expect(
      (await mod.GET(makeRequest(`${BASE}/${ID}`), { params })).status,
    ).toBe(404);
  });
});

describe("root cause analyses", () => {
  const BASE = "http://localhost/api/v1/root-cause-analysis";
  const params = makeParams({ id: ID });

  it("lists with the root-cause count the page shows", async () => {
    q.queue(
      [
        {
          id: ID,
          title: "Late deprovisioning",
          methodology: "5_why",
          status: "open",
          ownerName: "Olga Owner",
          rootCauses: [{ description: "a" }, { description: "b" }],
          contributingFactors: null,
        },
      ],
      [{ total: 1 }],
    );
    const { GET } = await import("@/app/api/v1/root-cause-analysis/route");
    const res = await GET(makeRequest(`${BASE}?limit=50`), undefined as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0]).toMatchObject({
      rootCausesCount: 2,
      ownerName: "Olga Owner",
      contributingFactors: [],
    });
  });

  it("creates an analysis owned by the caller by default", async () => {
    q.queue([{ id: ID }]);
    const { POST } = await import("@/app/api/v1/root-cause-analysis/route");
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { title: "Late deprovisioning", methodology: "fishbone" },
      }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    expect(q.inserts[0]).toMatchObject({
      methodology: "fishbone",
      status: "open",
      ownerId: ME,
      rootCauses: [],
    });
  });

  it("422s an unknown methodology", async () => {
    const { POST } = await import("@/app/api/v1/root-cause-analysis/route");
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { title: "x", methodology: "astrology" },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("checks action owners against the organisation", async () => {
    checkOrgMemberMock.mockResolvedValue(
      Response.json({ error: "not a member" }, { status: 422 }),
    );
    const { POST } = await import("@/app/api/v1/root-cause-analysis/route");
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: {
          title: "x",
          correctiveActions: [{ description: "fix", ownerId: ENTITY }],
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
    expect(q.inserts).toHaveLength(0);
  });

  describe("transition", () => {
    const call = async (body: unknown) => {
      const { POST } =
        await import("@/app/api/v1/root-cause-analysis/[id]/transition/route");
      return POST(
        makeRequest(`${BASE}/${ID}/transition`, { method: "POST", body }),
        { params },
      );
    };

    it("needs a root cause before completion", async () => {
      q.queue([{ status: "in_progress", rootCauses: [] }]);
      expect((await call({ status: "completed" })).status).toBe(422);
    });

    it("completes with a root cause and stamps completedAt", async () => {
      q.queue(
        [{ status: "in_progress", rootCauses: [{ description: "x" }] }],
        [{ id: ID, status: "completed" }],
      );
      expect((await call({ status: "completed" })).status).toBe(200);
      expect(q.updates[0]).toMatchObject({ status: "completed" });
      expect(
        (q.updates[0] as { completedAt: unknown }).completedAt,
      ).toBeInstanceOf(Date);
    });

    it("rejects a skipped step", async () => {
      q.queue([{ status: "open", rootCauses: [] }]);
      expect((await call({ status: "closed" })).status).toBe(422);
    });

    it("reserves closing for reviewers", async () => {
      withAuthMock.mockResolvedValue(ctx(["control_owner"]));
      q.queue([{ status: "completed", rootCauses: [{ description: "x" }] }]);
      expect((await call({ status: "closed" })).status).toBe(403);
    });

    it("404s an unknown analysis", async () => {
      expect((await call({ status: "in_progress" })).status).toBe(404);
    });
  });

  it("keeps a closed analysis read-only", async () => {
    const mod = await import("@/app/api/v1/root-cause-analysis/[id]/route");
    q.queue([{ status: "closed" }]);
    expect(
      (
        await mod.PATCH(
          makeRequest(`${BASE}/${ID}`, {
            method: "PATCH",
            body: { title: "y" },
          }),
          { params },
        )
      ).status,
    ).toBe(422);
    q.queue([{ status: "closed" }]);
    expect(
      (
        await mod.DELETE(makeRequest(`${BASE}/${ID}`, { method: "DELETE" }), {
          params,
        })
      ).status,
    ).toBe(422);
  });

  it("is hidden when the audit module is off", async () => {
    requireModuleMock.mockResolvedValue(new Response(null, { status: 404 }));
    const { GET } = await import("@/app/api/v1/root-cause-analysis/route");
    expect((await GET(makeRequest(BASE), undefined as never)).status).toBe(404);
  });
});
