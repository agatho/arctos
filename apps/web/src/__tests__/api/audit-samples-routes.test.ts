// [OP-472] /api/v1/audit/samples — planning with a computed sample size,
// reproducible draw, results and conclusion.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { drawSample } from "@grc/shared";
import { makeRequest, makeParams } from "./helpers/mock-context";
import { makeQueueDb } from "./helpers/queue-db";

const q = makeQueueDb();
const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();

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
  checkOrgRefs: async () => null,
  checkOrgMember: async () => null,
}));

const ORG = "11111111-1111-4111-8111-111111111111";
const ME = "22222222-2222-4222-8222-222222222222";
const SAMPLE = "33333333-3333-4333-8333-333333333333";
const BASE = "http://localhost/api/v1/audit/samples";

beforeEach(() => {
  q.reset();
  withAuthMock.mockReset().mockResolvedValue({
    session: { user: { id: ME } },
    orgId: ORG,
    userId: ME,
    roles: ["auditor"],
  });
  requireModuleMock.mockReset().mockResolvedValue(null);
});

function storedSample(over: Record<string, unknown> = {}) {
  return {
    id: SAMPLE,
    orgId: ORG,
    controlId: null,
    sampleMethod: "random",
    populationSize: 1000,
    sampleSize: 59,
    confidenceLevel: "95.00",
    tolerableError: "5.00",
    sampleItems: [],
    results: { expectedDeviationRate: 0 },
    status: "planned",
    ...over,
  };
}

describe("GET /audit/samples", () => {
  it("lists samples in the page's shape", async () => {
    q.queue(
      [
        {
          id: SAMPLE,
          controlTitle: "Purchase approval",
          sampleMethod: "random",
          populationSize: 1000,
          sampleSize: 59,
          confidenceLevel: "95.00",
          tolerableError: "5.00",
          exceptionsFound: 2,
          status: "in_progress",
          sampledAt: null,
          sampleItems: [{ position: 1 }],
          results: { selection: { seed: "abc" } },
        },
      ],
      [{ total: 1 }],
    );
    const { GET } = await import("@/app/api/v1/audit/samples/route");
    const res = await GET(makeRequest(`${BASE}?limit=50`), undefined as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data[0]).toMatchObject({
      controlTitle: "Purchase approval",
      confidenceLevel: 95,
      tolerableDeviationRate: 5,
      exceptionsFound: 2,
      seed: "abc",
      itemsDrawn: 1,
    });
    expect(body.data[0].sampleItems).toBeUndefined();
  });

  it("is hidden when the audit module is off", async () => {
    requireModuleMock.mockResolvedValue(new Response(null, { status: 404 }));
    const { GET } = await import("@/app/api/v1/audit/samples/route");
    const res = await GET(makeRequest(BASE), undefined as never);
    expect(res.status).toBe(404);
    expect(requireModuleMock).toHaveBeenCalledWith("audit", ORG, "GET");
  });
});

describe("POST /audit/samples/calculate", () => {
  const call = async (body: unknown) => {
    const { POST } = await import("@/app/api/v1/audit/samples/calculate/route");
    return POST(
      makeRequest(`${BASE}/calculate`, { method: "POST", body }),
      undefined as never,
    );
  };

  it("computes the attribute sample size", async () => {
    const res = await call({
      populationSize: 100_000,
      confidenceLevel: 95,
      tolerableDeviationRate: 5,
    });
    expect(res.status).toBe(200);
    const { data } = await res.json();
    expect(data.sampleSize).toBe(59);
    expect(data.allowableDeviations).toBe(0);
  });

  it("422s inconsistent rates", async () => {
    const res = await call({
      populationSize: 100,
      tolerableDeviationRate: 2,
      expectedDeviationRate: 3,
    });
    expect(res.status).toBe(422);
  });
});

describe("POST /audit/samples", () => {
  const call = async (body: unknown) => {
    const { POST } = await import("@/app/api/v1/audit/samples/route");
    return POST(
      makeRequest(BASE, { method: "POST", body }),
      undefined as never,
    );
  };

  it("stores the calculated size and the calculation", async () => {
    q.queue([{ id: SAMPLE }]);
    const res = await call({ populationSize: 100_000 });
    expect(res.status).toBe(201);
    expect(q.inserts[0]).toMatchObject({
      sampleSize: 59,
      status: "planned",
      confidenceLevel: "95",
      tolerableError: "5",
      results: { expectedDeviationRate: 0, calculation: { sampleSize: 59 } },
    });
  });

  it("refuses an explicit size below the statistical minimum", async () => {
    const res = await call({ populationSize: 100_000, sampleSize: 20 });
    expect(res.status).toBe(422);
    expect(q.inserts).toHaveLength(0);
  });

  it("422s a judgmental sample without a size", async () => {
    const res = await call({ populationSize: 100, sampleMethod: "judgmental" });
    expect(res.status).toBe(422);
  });

  it("passes the role refusal through", async () => {
    withAuthMock.mockResolvedValue(new Response(null, { status: 403 }));
    expect((await call({ populationSize: 10 })).status).toBe(403);
  });
});

describe("POST /audit/samples/:id/draw", () => {
  const params = makeParams({ id: SAMPLE });
  const call = async (body: unknown) => {
    const { POST } = await import("@/app/api/v1/audit/samples/[id]/draw/route");
    return POST(
      makeRequest(`${BASE}/${SAMPLE}/draw`, { method: "POST", body }),
      {
        params,
      },
    );
  };

  it("draws reproducibly from the given seed", async () => {
    q.queue([storedSample()], [storedSample({ status: "in_progress" })]);
    const res = await call({ seed: "fy2026-q3" });
    expect(res.status).toBe(200);
    const written = q.updates[0] as {
      sampleItems: unknown[];
      status: string;
      results: { selection: { seed: string; algorithm: string } };
    };
    expect(written.status).toBe("in_progress");
    expect(written.results.selection.seed).toBe("fy2026-q3");
    expect(written.sampleItems).toEqual(
      drawSample({
        method: "random",
        populationSize: 1000,
        sampleSize: 59,
        seed: "fy2026-q3",
      }),
    );
  });

  it("generates and records a seed when none is given", async () => {
    q.queue([storedSample()], [storedSample({ status: "in_progress" })]);
    await call({});
    const written = q.updates[0] as {
      results: { selection: { seed: string } };
    };
    expect(written.results.selection.seed).toMatch(/^[0-9a-f]{32}$/);
  });

  it("only draws a planned sample", async () => {
    q.queue([storedSample({ status: "completed" })]);
    expect((await call({})).status).toBe(422);
  });

  it("checks the population listing against the planned size", async () => {
    q.queue([storedSample()]);
    const res = await call({ population: [{ ref: "a" }] });
    expect(res.status).toBe(422);
  });

  it("takes the auditor's positions for a judgmental sample", async () => {
    q.queue(
      [storedSample({ sampleMethod: "judgmental", sampleSize: 2 })],
      [storedSample({ status: "in_progress" })],
    );
    const res = await call({ selectedPositions: [7, 3] });
    expect(res.status).toBe(200);
    expect((q.updates[0] as { sampleItems: unknown[] }).sampleItems).toEqual([
      { position: 3, ref: "3" },
      { position: 7, ref: "7" },
    ]);
  });

  it("404s an unknown sample", async () => {
    expect((await call({})).status).toBe(404);
  });
});

describe("POST /audit/samples/:id/results", () => {
  const params = makeParams({ id: SAMPLE });
  const call = async (body: unknown) => {
    const { POST } =
      await import("@/app/api/v1/audit/samples/[id]/results/route");
    return POST(
      makeRequest(`${BASE}/${SAMPLE}/results`, { method: "POST", body }),
      { params },
    );
  };
  const drawn = (n: number) =>
    storedSample({
      status: "in_progress",
      sampleSize: n,
      sampleItems: Array.from({ length: n }, (_, i) => ({
        position: i + 1,
        ref: String(i + 1),
      })),
    });

  it("stays in progress until every item has a result", async () => {
    q.queue([drawn(3)], [{ id: SAMPLE }]);
    const res = await call({ results: [{ position: 1, exception: false }] });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.itemsTested).toBe(1);
    expect((q.updates[0] as { status?: string }).status).toBeUndefined();
  });

  it("concludes completed when the upper deviation limit holds", async () => {
    const results = Array.from({ length: 59 }, (_, i) => ({
      position: i + 1,
      exception: false,
    }));
    q.queue([drawn(59)], [{ id: SAMPLE }]);
    const res = await call({ results });
    expect(res.status).toBe(200);
    expect(q.updates[0]).toMatchObject({
      status: "completed",
      exceptionsFound: 0,
    });
    expect(q.inserts).toHaveLength(0);
  });

  it("fails the sample and raises an exception report", async () => {
    const results = Array.from({ length: 59 }, (_, i) => ({
      position: i + 1,
      exception: i < 3,
    }));
    q.queue([drawn(59)], [{ id: SAMPLE }]);
    const res = await call({ results });
    expect(res.status).toBe(200);
    expect(q.updates[0]).toMatchObject({
      status: "failed",
      exceptionsFound: 3,
    });
    expect(q.inserts[0]).toMatchObject({
      entityType: "audit_sample",
      entityId: SAMPLE,
      detectedMethod: "sampling",
      exceptionType: "control_failure",
    });
  });

  it("rejects positions that were not drawn", async () => {
    q.queue([drawn(3)]);
    const res = await call({ results: [{ position: 9, exception: false }] });
    expect(res.status).toBe(422);
  });

  it("only records results for a drawn sample", async () => {
    q.queue([storedSample()]);
    const res = await call({ results: [{ position: 1, exception: false }] });
    expect(res.status).toBe(422);
  });
});

describe("/audit/samples/:id", () => {
  const params = makeParams({ id: SAMPLE });

  it("404s an unknown sample", async () => {
    const { GET } = await import("@/app/api/v1/audit/samples/[id]/route");
    expect(
      (await GET(makeRequest(`${BASE}/${SAMPLE}`), { params })).status,
    ).toBe(404);
  });

  it("re-plans only a planned sample", async () => {
    const { PATCH } = await import("@/app/api/v1/audit/samples/[id]/route");
    q.queue([storedSample({ status: "in_progress" })]);
    let res = await PATCH(
      makeRequest(`${BASE}/${SAMPLE}`, {
        method: "PATCH",
        body: { confidenceLevel: 99 },
      }),
      { params },
    );
    expect(res.status).toBe(422);

    q.queue([storedSample()], [{ id: SAMPLE }]);
    res = await PATCH(
      makeRequest(`${BASE}/${SAMPLE}`, {
        method: "PATCH",
        body: { confidenceLevel: 99 },
      }),
      { params },
    );
    expect(res.status).toBe(200);
    const written = q.updates.at(-1) as { sampleSize: number };
    expect(written.sampleSize).toBeGreaterThan(59);
  });

  it("keeps a concluded sample", async () => {
    const { DELETE } = await import("@/app/api/v1/audit/samples/[id]/route");
    q.queue([{ status: "failed" }]);
    const res = await DELETE(
      makeRequest(`${BASE}/${SAMPLE}`, { method: "DELETE" }),
      { params },
    );
    expect(res.status).toBe(422);
  });
});

describe("POST /audit/samples/:id/reset", () => {
  const params = makeParams({ id: SAMPLE });
  const call = async () => {
    const { POST } =
      await import("@/app/api/v1/audit/samples/[id]/reset/route");
    return POST(makeRequest(`${BASE}/${SAMPLE}/reset`, { method: "POST" }), {
      params,
    });
  };

  it("discards an untested draw", async () => {
    q.queue([storedSample({ status: "in_progress" })], [{ id: SAMPLE }]);
    expect((await call()).status).toBe(200);
    expect(q.updates[0]).toMatchObject({ status: "planned", sampleItems: [] });
  });

  it("refuses once results exist", async () => {
    q.queue([
      storedSample({
        status: "in_progress",
        results: { testResults: { "1": { exception: false } } },
      }),
    ]);
    expect((await call()).status).toBe(422);
  });
});
