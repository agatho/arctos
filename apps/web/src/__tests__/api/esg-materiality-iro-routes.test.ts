// [OP-536] IROs and stakeholder engagements of a materiality year had no
// writer. These tests pin the create/update/delete routes under
// /api/v1/esg/materiality/[year]/iro and /engagements: roles, module gate,
// Zod validation, the locked state of a completed assessment, org scoping and
// the IRO container (materiality_assessment) created on demand.

import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  makeMockDb,
  chainable,
  type MockDb,
  makeRequest,
  makeParams,
} from "./helpers/mock-context";

let mockDb: MockDb;
let withAuthMock: ReturnType<typeof vi.fn>;
let withAuditCtxMock: ReturnType<typeof vi.fn>;
let requireModuleMock: ReturnType<typeof vi.fn>;

const tables = new Map<string, Record<string, unknown>>();
function tableStub(name: string): Record<string, unknown> {
  let t = tables.get(name);
  if (!t) {
    t = new Proxy(
      { __table: name },
      {
        get: (target, p) =>
          p === "__table"
            ? target.__table
            : typeof p === "symbol"
              ? undefined
              : `${name}.${String(p)}`,
      },
    );
    tables.set(name, t);
  }
  return t;
}

vi.mock(
  "@grc/db",
  () =>
    new Proxy(
      {},
      {
        get(_t, prop) {
          if (prop === "db") return mockDb;
          if (prop === "__esModule") return true;
          if (typeof prop === "symbol") return undefined;
          return tableStub(String(prop));
        },
        has: (_t, prop) => typeof prop === "string",
      },
    ),
);

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
}));

vi.mock("@/lib/api", () => ({
  PaginationError: class PaginationError extends Error {},
  get withAuth() {
    return withAuthMock;
  },
  get withAuditContext() {
    return withAuditCtxMock;
  },
}));

vi.mock("drizzle-orm", () => {
  const op = (name: string) =>
    vi.fn((...args: unknown[]) => ({ op: name, args }));
  const sql = Object.assign(
    vi.fn((strings: TemplateStringsArray, ...values: unknown[]) => ({
      op: "sql",
      strings: [...strings],
      values,
    })),
    { raw: op("raw") },
  );
  return {
    eq: op("eq"),
    and: op("and"),
    asc: op("asc"),
    desc: op("desc"),
    inArray: op("inArray"),
    sql,
  };
});

const IRO_ROUTE = "../../app/api/v1/esg/materiality/[year]/iro/route";
const IRO_ITEM_ROUTE = "../../app/api/v1/esg/materiality/[year]/iro/[id]/route";
const ENG_ROUTE = "../../app/api/v1/esg/materiality/[year]/engagements/route";
const ENG_ITEM_ROUTE =
  "../../app/api/v1/esg/materiality/[year]/engagements/[id]/route";
const BASE = "http://localhost/api/v1/esg/materiality/2026";
const IRO_ID = "a1b2c3d4-e5f6-4789-9abc-def012345678";
const ENG_ID = "b1b2c3d4-e5f6-4789-9abc-def012345678";
const CONTAINER = "c0000000-0000-4000-8000-000000000001";

const WRITE_ROLES = ["admin", "risk_manager", "esg_manager", "esg_contributor"];
const DELETE_ROLES = ["admin", "risk_manager", "esg_manager"];

const VALID_IRO = {
  esrsTopic: "E1",
  iroType: "risk",
  title: "Carbon price exposure",
  financialMaterialityScore: 70,
  impactMaterialityScore: 40,
};

function tableOf(arg: unknown): string | undefined {
  return (arg as { __table?: string } | undefined)?.__table;
}

beforeEach(() => {
  mockDb = makeMockDb();
  withAuthMock = vi.fn().mockResolvedValue({
    session: { user: { id: "u1", email: "u1@example.test", name: "Dana" } },
    orgId: "o1",
    userId: "u1",
  });
  withAuditCtxMock = vi.fn(
    async (_ctx: unknown, fn: (tx: MockDb) => Promise<unknown>) => fn(mockDb),
  );
  requireModuleMock = vi.fn().mockResolvedValue(undefined);
});

/** The year's assessment lookup (esg_materiality_assessment). */
function yearRow(status = "in_progress") {
  return chainable([{ id: "esg-1", status }]);
}

describe("POST /esg/materiality/[year]/iro", () => {
  async function post(body: unknown, year = "2026") {
    const { POST } = await import(IRO_ROUTE);
    return (await POST(makeRequest(`${BASE}/iro`, { method: "POST", body }), {
      params: makeParams({ year }),
    })) as Response;
  }

  it("creates the IRO in the existing container of the year", async () => {
    mockDb.select
      .mockReturnValueOnce(yearRow())
      .mockReturnValueOnce(chainable([{ id: CONTAINER }]));
    const insertChain = chainable([{ id: IRO_ID, ...VALID_IRO }]);
    mockDb.insert.mockReturnValueOnce(insertChain);

    const res = await post(VALID_IRO);
    expect(res.status).toBe(201);
    expect(withAuthMock).toHaveBeenCalledWith(...WRITE_ROLES);
    expect(requireModuleMock).toHaveBeenCalledWith("esg", "o1", "POST");
    expect(mockDb.insert).toHaveBeenCalledTimes(1);
    expect(tableOf(mockDb.insert.mock.calls[0][0])).toBe("materialityIro");
    const values = (insertChain.values as ReturnType<typeof vi.fn>).mock
      .calls[0][0];
    expect(values).toMatchObject({
      ...VALID_IRO,
      assessmentId: CONTAINER,
      orgId: "o1",
      createdBy: "u1",
      isPositiveImpact: false,
    });
  });

  it("creates the container on demand for the first IRO of a year", async () => {
    mockDb.select
      .mockReturnValueOnce(yearRow("draft"))
      .mockReturnValueOnce(chainable([]));
    const containerInsert = chainable([{ id: CONTAINER }]);
    const iroInsert = chainable([{ id: IRO_ID }]);
    mockDb.insert
      .mockReturnValueOnce(containerInsert)
      .mockReturnValueOnce(iroInsert);

    const res = await post(VALID_IRO);
    expect(res.status).toBe(201);
    expect(tableOf(mockDb.insert.mock.calls[0][0])).toBe(
      "materialityAssessment",
    );
    expect(
      (containerInsert.values as ReturnType<typeof vi.fn>).mock.calls[0][0],
    ).toEqual({
      orgId: "o1",
      reportingPeriodYear: 2026,
      status: "draft",
      financialThreshold: { scoreThreshold: 50 },
      impactThreshold: { scoreThreshold: 50 },
      createdBy: "u1",
    });
    expect(tableOf(mockDb.insert.mock.calls[1][0])).toBe("materialityIro");
    expect(
      (iroInsert.values as ReturnType<typeof vi.fn>).mock.calls[0][0]
        .assessmentId,
    ).toBe(CONTAINER);
  });

  it("answers 404 when the year has no assessment", async () => {
    mockDb.select.mockReturnValueOnce(chainable([]));
    const res = await post(VALID_IRO);
    expect(res.status).toBe(404);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("answers 409 when the assessment is completed", async () => {
    mockDb.select.mockReturnValueOnce(yearRow("completed"));
    const res = await post(VALID_IRO);
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("materiality_completed");
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("rejects an invalid body with 422", async () => {
    const res = await post({ ...VALID_IRO, esrsTopic: "X9", title: "" });
    expect(res.status).toBe(422);
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it("rejects a malformed year with 400", async () => {
    const res = await post(VALID_IRO, "20x6");
    expect(res.status).toBe(400);
  });

  it("answers 404 when the module is disabled", async () => {
    requireModuleMock.mockResolvedValueOnce(
      Response.json({ error: "Module not enabled" }, { status: 404 }),
    );
    const res = await post(VALID_IRO);
    expect(res.status).toBe(404);
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it("passes a role refusal through", async () => {
    withAuthMock.mockResolvedValueOnce(
      Response.json({ error: "Forbidden" }, { status: 403 }),
    );
    const res = await post(VALID_IRO);
    expect(res.status).toBe(403);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });
});

describe("GET /esg/materiality/[year]/iro", () => {
  it("lists the IROs of the year through the container", async () => {
    const rows = chainable([{ id: IRO_ID, title: "Carbon price exposure" }]);
    mockDb.select.mockReturnValueOnce(rows);
    const { GET } = await import(IRO_ROUTE);
    const res = (await GET(makeRequest(`${BASE}/iro`), {
      params: makeParams({ year: "2026" }),
    })) as Response;
    expect(res.status).toBe(200);
    expect((await res.json()).data).toHaveLength(1);
    expect(
      tableOf((rows.from as ReturnType<typeof vi.fn>).mock.calls[0][0]),
    ).toBe("materialityIro");
    expect(
      tableOf((rows.innerJoin as ReturnType<typeof vi.fn>).mock.calls[0][0]),
    ).toBe("materialityAssessment");
  });
});

describe("PATCH and DELETE /esg/materiality/[year]/iro/[id]", () => {
  async function patch(body: unknown, id = IRO_ID) {
    const { PATCH } = await import(IRO_ITEM_ROUTE);
    return (await PATCH(
      makeRequest(`${BASE}/iro/${id}`, { method: "PATCH", body }),
      { params: makeParams({ year: "2026", id }) },
    )) as Response;
  }
  async function del(id = IRO_ID) {
    const { DELETE } = await import(IRO_ITEM_ROUTE);
    return (await DELETE(
      makeRequest(`${BASE}/iro/${id}`, { method: "DELETE" }),
      {
        params: makeParams({ year: "2026", id }),
      },
    )) as Response;
  }

  it("updates only the named fields (no default reset of isPositiveImpact)", async () => {
    mockDb.select
      .mockReturnValueOnce(yearRow())
      .mockReturnValueOnce(chainable([{ id: IRO_ID }]));
    const upd = chainable([{ id: IRO_ID, financialMaterialityScore: 80 }]);
    mockDb.update.mockReturnValueOnce(upd);
    const res = await patch({ financialMaterialityScore: 80 });
    expect(res.status).toBe(200);
    const set = (upd.set as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(set.financialMaterialityScore).toBe(80);
    expect(set).not.toHaveProperty("isPositiveImpact");
    expect(set.updatedAt).toBeInstanceOf(Date);
  });

  it("answers 404 for an IRO outside the org or year", async () => {
    mockDb.select
      .mockReturnValueOnce(yearRow())
      .mockReturnValueOnce(chainable([]));
    const res = await patch({ title: "x" });
    expect(res.status).toBe(404);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("rejects an empty update and a malformed id with 422", async () => {
    expect((await patch({})).status).toBe(422);
    expect((await patch({ title: "x" }, "not-a-uuid")).status).toBe(422);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("deletes the IRO and drops it from linked engagements", async () => {
    mockDb.select
      .mockReturnValueOnce(yearRow())
      .mockReturnValueOnce(chainable([{ id: IRO_ID }]));
    const res = await del();
    expect(res.status).toBe(200);
    expect(withAuthMock).toHaveBeenCalledWith(...DELETE_ROLES);
    expect(tableOf(mockDb.update.mock.calls[0][0])).toBe(
      "materialityStakeholderEngagement",
    );
    expect(tableOf(mockDb.delete.mock.calls[0][0])).toBe("materialityIro");
  });

  it("does not delete from a completed assessment", async () => {
    mockDb.select.mockReturnValueOnce(yearRow("completed"));
    const res = await del();
    expect(res.status).toBe(409);
    expect(mockDb.delete).not.toHaveBeenCalled();
  });
});

describe("/esg/materiality/[year]/engagements", () => {
  const VALID_ENG = {
    stakeholderGroup: "employees",
    engagementMethod: "survey",
    participantCount: 120,
    engagementDate: "2026-03-10",
    keyConcerns: "Working conditions",
  };

  async function post(body: unknown) {
    const { POST } = await import(ENG_ROUTE);
    return (await POST(
      makeRequest(`${BASE}/engagements`, { method: "POST", body }),
      { params: makeParams({ year: "2026" }) },
    )) as Response;
  }

  it("creates an engagement with IROs of the same year", async () => {
    mockDb.select
      .mockReturnValueOnce(yearRow())
      .mockReturnValueOnce(chainable([{ id: CONTAINER }]))
      .mockReturnValueOnce(chainable([{ id: IRO_ID }]))
      .mockReturnValueOnce(chainable([{ id: CONTAINER }]));
    const ins = chainable([{ id: ENG_ID }]);
    mockDb.insert.mockReturnValueOnce(ins);
    const res = await post({ ...VALID_ENG, linkedIroIds: [IRO_ID, IRO_ID] });
    expect(res.status).toBe(201);
    expect(tableOf(mockDb.insert.mock.calls[0][0])).toBe(
      "materialityStakeholderEngagement",
    );
    expect(
      (ins.values as ReturnType<typeof vi.fn>).mock.calls[0][0],
    ).toMatchObject({
      ...VALID_ENG,
      linkedIroIds: [IRO_ID],
      assessmentId: CONTAINER,
      orgId: "o1",
    });
  });

  it("rejects a link to an IRO of another year or org with 422", async () => {
    mockDb.select
      .mockReturnValueOnce(yearRow())
      .mockReturnValueOnce(chainable([{ id: CONTAINER }]))
      .mockReturnValueOnce(chainable([]));
    const res = await post({ ...VALID_ENG, linkedIroIds: [IRO_ID] });
    expect(res.status).toBe(422);
    expect((await res.json()).details.linkedIroIds).toEqual([IRO_ID]);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("rejects an unknown stakeholder group with 422", async () => {
    const res = await post({ ...VALID_ENG, stakeholderGroup: "aliens" });
    expect(res.status).toBe(422);
  });

  it("lists the engagements of the year", async () => {
    mockDb.select.mockReturnValueOnce(chainable([{ id: ENG_ID }]));
    const { GET } = await import(ENG_ROUTE);
    const res = (await GET(makeRequest(`${BASE}/engagements`), {
      params: makeParams({ year: "2026" }),
    })) as Response;
    expect(res.status).toBe(200);
    expect((await res.json()).data).toEqual([{ id: ENG_ID }]);
  });

  it("updates and deletes an engagement of the year", async () => {
    const { PATCH, DELETE } = await import(ENG_ITEM_ROUTE);
    mockDb.select
      .mockReturnValueOnce(yearRow())
      .mockReturnValueOnce(chainable([{ id: ENG_ID }]));
    const upd = chainable([{ id: ENG_ID, participantCount: 5 }]);
    mockDb.update.mockReturnValueOnce(upd);
    const r1 = (await PATCH(
      makeRequest(`${BASE}/engagements/${ENG_ID}`, {
        method: "PATCH",
        body: { participantCount: 5 },
      }),
      { params: makeParams({ year: "2026", id: ENG_ID }) },
    )) as Response;
    expect(r1.status).toBe(200);
    expect((upd.set as ReturnType<typeof vi.fn>).mock.calls[0][0]).toEqual({
      participantCount: 5,
    });

    mockDb.select
      .mockReturnValueOnce(yearRow())
      .mockReturnValueOnce(chainable([{ id: ENG_ID }]));
    const r2 = (await DELETE(
      makeRequest(`${BASE}/engagements/${ENG_ID}`, { method: "DELETE" }),
      { params: makeParams({ year: "2026", id: ENG_ID }) },
    )) as Response;
    expect(r2.status).toBe(200);
    expect(tableOf(mockDb.delete.mock.calls[0][0])).toBe(
      "materialityStakeholderEngagement",
    );
  });

  it("answers 404 for an engagement outside the org or year", async () => {
    const { DELETE } = await import(ENG_ITEM_ROUTE);
    mockDb.select
      .mockReturnValueOnce(yearRow())
      .mockReturnValueOnce(chainable([]));
    const res = (await DELETE(
      makeRequest(`${BASE}/engagements/${ENG_ID}`, { method: "DELETE" }),
      { params: makeParams({ year: "2026", id: ENG_ID }) },
    )) as Response;
    expect(res.status).toBe(404);
    expect(mockDb.delete).not.toHaveBeenCalled();
  });
});
