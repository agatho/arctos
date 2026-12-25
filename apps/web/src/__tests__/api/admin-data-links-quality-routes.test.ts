// [OP-470] Live data links and data-quality rules — route contract: the
// registry is the only way to address a field, links are checked on
// creation, KPIs come from the stored run state, and a rule that cannot be
// evaluated is recorded as a failed run rather than as zero violations.

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  dbFns,
  ENTITY_ID,
  ID,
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
const TARGET = "77777777-7777-4777-8777-777777777777";

function link(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    orgId: ORG_ID,
    sourceType: "risk",
    sourceId: ENTITY_ID,
    sourceField: "financial_impact_expected",
    targetType: "contract",
    targetId: TARGET,
    targetField: "total_value",
    linkType: "mirror",
    isBidirectional: false,
    isActive: true,
    createdAt: NOW,
    createdBy: USER_ID,
    lastCheckedAt: NOW,
    lastCheckStatus: "ok",
    lastCheckMessage: null,
    updatedAt: NOW,
    updatedBy: USER_ID,
    ...overrides,
  };
}

function rule(overrides: Record<string, unknown> = {}) {
  return {
    id: ID,
    orgId: ORG_ID,
    name: "Owner required",
    description: null,
    entityType: "risk",
    fieldName: "owner_id",
    ruleType: "required",
    configuration: {},
    severity: "high",
    isActive: true,
    createdAt: NOW,
    createdBy: USER_ID,
    lastRunAt: NOW,
    lastRunStatus: "ok",
    lastRunError: null,
    lastCheckedCount: 40,
    lastViolationCount: 4,
    lastViolationSample: [],
    updatedAt: NOW,
    updatedBy: USER_ID,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  reset();
});

describe("/api/v1/data-links", () => {
  it("lists links with the page KPIs", async () => {
    state.selects = [
      [link()],
      [{ value: 2 }],
      [
        {
          sourceType: "risk",
          targetType: "contract",
          isActive: true,
          isBidirectional: true,
          lastCheckedAt: NOW,
        },
        {
          sourceType: "control",
          targetType: "risk",
          isActive: false,
          isBidirectional: false,
          lastCheckedAt: null,
        },
      ],
    ];
    const { GET } = await import("@/app/api/v1/data-links/route");
    const res = await GET(req("/data-links"), undefined as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.stats).toMatchObject({
      activeLinks: 1,
      bidirectional: 1,
      // risk → erm, contract → contract
      modulesLinked: 2,
    });
    expect(body.data[0]).toMatchObject({
      status: "active",
      linkType: "mirror",
    });
  });

  it("refuses a field the registry does not list", async () => {
    const { POST } = await import("@/app/api/v1/data-links/route");
    const res = await POST(
      req("/data-links", {
        method: "POST",
        body: {
          sourceType: "risk",
          sourceId: ENTITY_ID,
          sourceField: "password_hash",
          targetType: "contract",
          targetId: TARGET,
          targetField: "total_value",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
    expect(state.calls.insert).toBe(0);
  });

  it("refuses a link to a record that does not exist", async () => {
    dbFns.workflowEntityExists
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);
    const { POST } = await import("@/app/api/v1/data-links/route");
    const res = await POST(
      req("/data-links", {
        method: "POST",
        body: {
          sourceType: "risk",
          sourceId: ENTITY_ID,
          sourceField: "title",
          targetType: "contract",
          targetId: TARGET,
          targetField: "title",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
  });

  it("creates a mirror link and records a failed check when the values differ", async () => {
    dbFns.readWorkflowEntityField
      .mockResolvedValueOnce({ found: true, value: "100" })
      .mockResolvedValueOnce({ found: true, value: "250" });
    state.writes = [
      [link({ lastCheckedAt: null, lastCheckStatus: null })],
      [
        link({
          lastCheckStatus: "error",
          lastCheckMessage: "mirror_differs",
        }),
      ],
    ];
    const { POST } = await import("@/app/api/v1/data-links/route");
    const res = await POST(
      req("/data-links", {
        method: "POST",
        body: {
          sourceType: "risk",
          sourceId: ENTITY_ID,
          sourceField: "financial_impact_expected",
          targetType: "contract",
          targetId: TARGET,
          targetField: "total_value",
          linkType: "mirror",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    expect(state.sets[0]).toMatchObject({ lastCheckStatus: "error" });
    expect((await res.json()).data.status).toBe("error");
  });

  it("answers 404 when switching off an unknown link", async () => {
    state.writes = [[]];
    const { PATCH } = await import("@/app/api/v1/data-links/[id]/route");
    const res = await PATCH(
      req(`/data-links/${ID}`, { method: "PATCH", body: { isActive: false } }),
      params({ id: ID }),
    );
    expect(res.status).toBe(404);
  });

  it("checks one link and reports a vanished record", async () => {
    dbFns.readWorkflowEntityField
      .mockResolvedValueOnce({ found: false, value: null })
      .mockResolvedValueOnce({ found: true, value: "1" });
    state.selects = [[link()]];
    state.writes = [
      [
        link({
          lastCheckStatus: "error",
          lastCheckMessage: "source_missing",
        }),
      ],
    ];
    const { POST } = await import("@/app/api/v1/data-links/[id]/check/route");
    const res = await POST(
      req(`/data-links/${ID}/check`, { method: "POST" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(200);
    expect(state.sets[0]).toMatchObject({
      lastCheckStatus: "error",
      lastCheckMessage: "source_missing",
    });
  });

  it("checks every active link", async () => {
    state.selects = [[link(), link({ id: TARGET })]];
    state.writes = [[link()], [link({ id: TARGET, lastCheckStatus: "error" })]];
    dbFns.readWorkflowEntityField.mockResolvedValue({
      found: true,
      value: "5",
    });
    const { POST } = await import("@/app/api/v1/data-links/check/route");
    const res = await POST(
      req("/data-links/check", { method: "POST" }),
      undefined as never,
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({ checked: 2, ok: 1, errors: 1 });
  });
});

describe("/api/v1/data-quality", () => {
  it("lists rules with KPIs from the stored run state", async () => {
    state.selects = [
      [rule()],
      [{ value: 2 }],
      [
        rule(),
        rule({
          id: TARGET,
          isActive: false,
          lastViolationCount: 9,
          lastCheckedCount: 9,
        }),
      ],
    ];
    const { GET } = await import("@/app/api/v1/data-quality/rules/route");
    const res = await GET(req("/data-quality/rules"), undefined as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.stats).toMatchObject({
      activeRules: 1,
      openViolations: 4,
      errorRate: 10,
    });
    expect(body.data[0]).toMatchObject({
      field: "owner_id",
      violationCount: 4,
      status: "active",
    });
  });

  it("refuses a range rule on a text field", async () => {
    const { POST } = await import("@/app/api/v1/data-quality/rules/route");
    const res = await POST(
      req("/data-quality/rules", {
        method: "POST",
        body: {
          name: "x",
          entityType: "risk",
          fieldName: "title",
          ruleType: "range",
          configuration: { min: 1 },
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(422);
    expect(state.calls.insert).toBe(0);
  });

  it("creates a rule and evaluates it right away", async () => {
    state.writes = [
      [rule({ lastRunAt: null, lastRunStatus: null })],
      [rule({ lastViolationCount: 2, lastCheckedCount: 10 })],
    ];
    const { POST } = await import("@/app/api/v1/data-quality/rules/route");
    const res = await POST(
      req("/data-quality/rules", {
        method: "POST",
        body: {
          name: "Owner required",
          entityType: "risk",
          fieldName: "owner_id",
          ruleType: "required",
        },
      }),
      undefined as never,
    );
    expect(res.status).toBe(201);
    expect(dbFns.evaluateDataQualityRule).toHaveBeenCalledWith(
      expect.anything(),
      ORG_ID,
      expect.objectContaining({
        entityType: "risk",
        fieldName: "owner_id",
        ruleType: "required",
      }),
    );
    expect(state.sets[0]).toMatchObject({
      lastRunStatus: "ok",
      lastCheckedCount: 10,
      lastViolationCount: 2,
    });
  });

  it("records a rule that cannot be evaluated as a failed run", async () => {
    dbFns.evaluateDataQualityRule.mockRejectedValue(
      new Error("invalid regular expression"),
    );
    state.selects = [
      [
        rule({
          ruleType: "pattern",
          fieldName: "title",
          configuration: { pattern: "(" },
        }),
      ],
    ];
    state.writes = [
      [
        rule({
          lastRunStatus: "error",
          lastRunError: "invalid regular expression",
        }),
      ],
    ];
    const { POST } =
      await import("@/app/api/v1/data-quality/rules/[id]/run/route");
    const res = await POST(
      req(`/data-quality/rules/${ID}/run`, { method: "POST" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(200);
    expect(state.sets[0]).toMatchObject({
      lastRunStatus: "error",
      lastRunError: "invalid regular expression",
    });
    expect(state.sets[0]).not.toHaveProperty("lastViolationCount");
  });

  it("answers 404 for running an unknown rule", async () => {
    state.selects = [[]];
    const { POST } =
      await import("@/app/api/v1/data-quality/rules/[id]/run/route");
    const res = await POST(
      req(`/data-quality/rules/${ID}/run`, { method: "POST" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(404);
  });

  it("refuses a configuration that does not fit the rule", async () => {
    state.selects = [
      [rule({ ruleType: "range", fieldName: "risk_score_residual" })],
    ];
    const { PATCH } =
      await import("@/app/api/v1/data-quality/rules/[id]/route");
    const res = await PATCH(
      req(`/data-quality/rules/${ID}`, {
        method: "PATCH",
        body: { configuration: { min: 10, max: 1 } },
      }),
      params({ id: ID }),
    );
    expect(res.status).toBe(422);
  });

  it("runs every active rule", async () => {
    state.selects = [[rule(), rule({ id: TARGET })]];
    state.writes = [
      [rule({ lastViolationCount: 2 })],
      [rule({ id: TARGET, lastViolationCount: 2 })],
    ];
    const { POST } = await import("@/app/api/v1/data-quality/run/route");
    const res = await POST(
      req("/data-quality/run", { method: "POST" }),
      undefined as never,
    );
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual({
      rules: 2,
      failed: 0,
      violations: 4,
    });
  });

  it("deletes a rule and answers 404 for an unknown one", async () => {
    state.writes = [[]];
    const { DELETE } =
      await import("@/app/api/v1/data-quality/rules/[id]/route");
    const res = await DELETE(
      req(`/data-quality/rules/${ID}`, { method: "DELETE" }),
      params({ id: ID }),
    );
    expect(res.status).toBe(404);
  });
});
