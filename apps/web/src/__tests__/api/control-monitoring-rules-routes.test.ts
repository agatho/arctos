// [OP-472] /api/v1/controls/monitoring/rules — dashboard, CRUD and
// enable/pause.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeRequest, makeParams } from "./helpers/mock-context";
import { makeQueueDb } from "./helpers/queue-db";

const q = makeQueueDb();
const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();
const checkOrgRefsMock = vi.fn();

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
  checkOrgMember: async () => null,
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const ME = "22222222-2222-4222-8222-222222222222";
const CONTROL = "33333333-3333-4333-8333-333333333333";
const RULE = "44444444-4444-4444-8444-444444444444";
const BASE = "http://localhost/api/v1/controls/monitoring/rules";

beforeEach(() => {
  q.reset();
  withAuthMock.mockReset().mockResolvedValue({
    session: { user: { id: ME } },
    orgId: ORG,
    userId: ME,
    roles: ["control_owner"],
  });
  requireModuleMock.mockReset().mockResolvedValue(null);
  checkOrgRefsMock.mockReset().mockResolvedValue(null);
});

const validRule = {
  controlId: CONTROL,
  name: "MFA coverage",
  ruleType: "threshold",
  configuration: { metric: "ccm_score_latest", operator: "gte", value: 98 },
};

describe("GET /controls/monitoring/rules", () => {
  it("answers with the monitoring dashboard", async () => {
    q.queue(
      [
        {
          id: RULE,
          name: "MFA coverage",
          controlTitle: "MFA",
          controlElementId: null,
          checkFrequency: "daily",
          isActive: true,
          lastResult: "critical",
          lastCheckedAt: new Date("2026-10-27T10:00:00Z"),
          consecutiveFailures: 2,
        },
      ],
      [{ total: 1 }],
      [
        {
          activeRules: 1,
          lastCheckAt: "2026-10-27T10:00:00Z",
          maxConsecutiveFailures: 2,
        },
      ],
      [{ checks: 10, failed: 3 }],
    );
    const { GET } =
      await import("@/app/api/v1/controls/monitoring/rules/route");
    const res = await GET(makeRequest(BASE), undefined as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data).toMatchObject({
      activeRules: 1,
      lastCheckAt: "2026-10-27T10:00:00.000Z",
      errorRate: 0.3,
      maxConsecutiveFailures: 2,
    });
    expect(body.data.rules[0]).toMatchObject({
      controlRef: "MFA",
      frequency: "daily",
      lastResult: "fail",
      status: "active",
      consecutiveFailures: 2,
    });
  });

  it("is hidden when the ICS module is off", async () => {
    requireModuleMock.mockResolvedValue(new Response(null, { status: 404 }));
    const { GET } =
      await import("@/app/api/v1/controls/monitoring/rules/route");
    const res = await GET(makeRequest(BASE), undefined as never);
    expect(res.status).toBe(404);
    expect(q.calls()).toBe(0);
  });
});

describe("POST /controls/monitoring/rules", () => {
  it("creates a rule with a validated configuration", async () => {
    q.queue([{ id: RULE }]);
    const { POST } =
      await import("@/app/api/v1/controls/monitoring/rules/route");
    const res = await POST(
      makeRequest(BASE, { method: "POST", body: validRule }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    expect(q.inserts[0]).toMatchObject({
      orgId: ORG,
      controlId: CONTROL,
      ruleType: "threshold",
      checkFrequency: "daily",
      isActive: true,
      createdBy: ME,
    });
    expect(withAuthMock).toHaveBeenCalledWith(
      "admin",
      "risk_manager",
      "control_owner",
      "ciso",
    );
  });

  it("rejects a configuration that does not fit the type", async () => {
    const { POST } =
      await import("@/app/api/v1/controls/monitoring/rules/route");
    const res = await POST(
      makeRequest(BASE, {
        method: "POST",
        body: { ...validRule, configuration: { maxDays: 3 } },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
    expect(q.inserts).toHaveLength(0);
  });

  it("passes the role refusal through", async () => {
    withAuthMock.mockResolvedValue(new Response(null, { status: 403 }));
    const { POST } =
      await import("@/app/api/v1/controls/monitoring/rules/route");
    const res = await POST(
      makeRequest(BASE, { method: "POST", body: validRule }),
      undefined as never,
    );
    expect(res.status).toBe(403);
  });
});

describe("/controls/monitoring/rules/:id", () => {
  const params = makeParams({ id: RULE });

  it("404s an unknown rule", async () => {
    const { GET } =
      await import("@/app/api/v1/controls/monitoring/rules/[id]/route");
    const res = await GET(makeRequest(`${BASE}/${RULE}`), { params });
    expect(res.status).toBe(404);
  });

  it("returns the rule with its recent results", async () => {
    q.queue(
      [{ id: RULE, name: "r", isActive: false, lastResult: null }],
      [{ id: "res-1", result: "ok" }],
    );
    const { GET } =
      await import("@/app/api/v1/controls/monitoring/rules/[id]/route");
    const res = await GET(makeRequest(`${BASE}/${RULE}`), { params });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.status).toBe("paused");
    expect(body.data.lastResult).toBe("pending");
    expect(body.data.results).toHaveLength(1);
  });

  it("validates a new configuration against the stored type and resets the streak", async () => {
    const { PATCH } =
      await import("@/app/api/v1/controls/monitoring/rules/[id]/route");
    q.queue([{ id: RULE, ruleType: "ratio" }]);
    let res = await PATCH(
      makeRequest(`${BASE}/${RULE}`, {
        method: "PATCH",
        body: { configuration: { metric: "x" } },
      }),
      { params },
    );
    expect(res.status).toBe(422);

    q.queue([{ id: RULE, ruleType: "ratio" }], [{ id: RULE }]);
    res = await PATCH(
      makeRequest(`${BASE}/${RULE}`, {
        method: "PATCH",
        body: { configuration: { minRatio: 90 } },
      }),
      { params },
    );
    expect(res.status).toBe(200);
    expect(q.updates.at(-1)).toMatchObject({
      ruleType: "ratio",
      configuration: { minRatio: 90, windowDays: 30 },
      consecutiveFailures: 0,
      lastResult: null,
    });
  });

  it("404s a delete of an unknown rule", async () => {
    const { DELETE } =
      await import("@/app/api/v1/controls/monitoring/rules/[id]/route");
    const res = await DELETE(
      makeRequest(`${BASE}/${RULE}`, { method: "DELETE" }),
      { params },
    );
    expect(res.status).toBe(404);
  });
});

describe("PUT /controls/monitoring/rules/:id/status", () => {
  const params = makeParams({ id: RULE });
  const call = async (body: unknown) => {
    const { PUT } =
      await import("@/app/api/v1/controls/monitoring/rules/[id]/status/route");
    return PUT(makeRequest(`${BASE}/${RULE}/status`, { method: "PUT", body }), {
      params,
    });
  };

  it("pauses an active rule", async () => {
    q.queue([{ isActive: true }], [{ id: RULE, isActive: false }]);
    const res = await call({ status: "paused" });
    expect(res.status).toBe(200);
    expect(q.updates[0]).toEqual({ isActive: false });
  });

  it("re-activates with a fresh streak", async () => {
    q.queue([{ isActive: false }], [{ id: RULE, isActive: true }]);
    const res = await call({ status: "active" });
    expect(res.status).toBe(200);
    expect(q.updates[0]).toEqual({ isActive: true, consecutiveFailures: 0 });
  });

  it("refuses a no-op transition and an unknown status", async () => {
    q.queue([{ isActive: true }]);
    expect((await call({ status: "active" })).status).toBe(422);
    q.queue([{ isActive: true }]);
    expect((await call({ status: "disabled" })).status).toBe(422);
  });

  it("404s an unknown rule", async () => {
    expect((await call({ status: "paused" })).status).toBe(404);
  });
});
