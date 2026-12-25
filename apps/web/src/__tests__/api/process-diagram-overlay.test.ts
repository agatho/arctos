/**
 * `GET /api/v1/processes/:id/diagram-overlay` — the overlay endpoint from
 * plan §3.3.6.
 *
 * What is checked is the **route**, not the mapping (that lives in
 * `__tests__/lib/grc-overlay.test.ts`): that it sits behind `withErrorHandler`
 * and `withAuth`, that it does not deliver a foreign process, that it rejects
 * an unknown layer group instead of silently swallowing it, and that with
 * `?layers=` it really queries less instead of merely delivering less.
 */

import { describe, it, expect, beforeEach, vi } from "vitest";
import { makeRequest, makeParams } from "./helpers/mock-context";

const executeMock = vi.fn();
const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();

vi.mock("@grc/db", () => ({
  db: {
    get execute() {
      return executeMock;
    },
  },
  toRows: (result: unknown) => (Array.isArray(result) ? result : []),
  // [OP-463] The route builds its id arrays with pgArray from @grc/db.
  pgArray: (values: readonly string[], cast: string) => ({ values, cast }),
}));

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
}));

vi.mock("drizzle-orm", () => ({
  sql: Object.assign(
    (strings: TemplateStringsArray, ...values: unknown[]) => ({
      strings: [...strings],
      values,
    }),
    { raw: (text: string) => ({ raw: text }) },
  ),
}));

const AUTH_CTX = {
  session: { user: { id: "user-1" } },
  orgId: "org-1",
  userId: "user-1",
};

const PROCESS_ID = "11111111-1111-4111-8111-111111111111";
const URL_BASE = `http://localhost/api/v1/processes/${PROCESS_ID}/diagram-overlay`;

/** The prepared results in turn; everything after that is empty. */
function queue(results: unknown[][]): void {
  let call = 0;
  executeMock.mockImplementation(() => {
    const value = results[call] ?? [];
    call += 1;
    return Promise.resolve(value);
  });
}

async function callRoute(url = URL_BASE) {
  const { GET } =
    await import("@/app/api/v1/processes/[id]/diagram-overlay/route");
  return (await GET(makeRequest(url), {
    params: makeParams({ id: PROCESS_ID }),
  })) as Response;
}

describe("GET /processes/:id/diagram-overlay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    withAuthMock.mockResolvedValue(AUTH_CTX);
    requireModuleMock.mockResolvedValue(null);
    executeMock.mockResolvedValue([]);
  });

  it("passes the withAuth response through unchanged", async () => {
    withAuthMock.mockResolvedValue(new Response(null, { status: 401 }));
    const res = await callRoute();
    expect(res.status).toBe(401);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it("puts the module guard before every query", async () => {
    requireModuleMock.mockResolvedValue(new Response(null, { status: 404 }));
    const res = await callRoute();
    expect(res.status).toBe(404);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it("answers 404 when the process does not belong to the organisation", async () => {
    queue([[]]);
    const res = await callRoute();
    expect(res.status).toBe(404);
    // Exactly one query: the existence check. No step, no risk.
    expect(executeMock).toHaveBeenCalledTimes(1);
  });

  it("rejects an unknown layer group with 422", async () => {
    // [STUFE2-E] The earlier case was `ropa` — it was unknown because the
    // schema did not have the table. Since migration 0448 it is a valid
    // group (see the test below), and the guard needs a name that really
    // does not exist. The test's statement is unchanged: an unknown group
    // is rejected, not silently swallowed.
    queue([[{ id: PROCESS_ID, name: "P" }]]);
    const res = await callRoute(`${URL_BASE}?layers=hellsehen`);
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("Validation failed");
  });

  it("knows the groups of the ten layers added later", async () => {
    queue([[{ id: PROCESS_ID, name: "P" }], []]);
    const res = await callRoute(
      `${URL_BASE}?layers=lane,sod,ropa,bia,document,conformance`,
    );
    expect(res.status).toBe(200);
  });

  it("rejects an outage selection that is not a UUID", async () => {
    queue([[{ id: PROCESS_ID, name: "P" }]]);
    const res = await callRoute(`${URL_BASE}?outage=SAP-FI`);
    expect(res.status).toBe(422);
  });

  it("rejects a version that does not belong to this process", async () => {
    queue([[{ id: PROCESS_ID, name: "P" }], []]);
    const res = await callRoute(
      `${URL_BASE}?version=22222222-2222-4222-8222-222222222222`,
    );
    expect(res.status).toBe(404);
  });

  it("returns a record with computedAt, even without a single step", async () => {
    queue([[{ id: PROCESS_ID, name: "Beschaffung" }], []]);
    const res = await callRoute();
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        computedAt: string;
        ttlSeconds: number;
        elements: Record<string, unknown>;
        diagram: { processId: string; processName: string };
      };
    };
    expect(typeof body.data.computedAt).toBe("string");
    expect(Number.isFinite(Date.parse(body.data.computedAt))).toBe(true);
    expect(body.data.elements).toEqual({});
    expect(body.data.diagram.processId).toBe(PROCESS_ID);
    expect(body.data.diagram.processName).toBe("Beschaffung");
    expect(body.data.ttlSeconds).toBe(60);
    // User-dependent because RLS-filtered — never into a shared cache.
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=60");
  });

  it("OP-016: takes the framework selection from the parameter", async () => {
    const step = {
      id: "step-1",
      bpmnElementId: "Task_1",
      lineOfDefense: null,
      calledProcessId: null,
      raciResponsibleRoleId: null,
      raciAccountableRoleId: null,
    };
    queue([
      [{ id: PROCESS_ID, name: "P" }],
      [step],
      [
        {
          processStepId: "step-1",
          id: "fw-1",
          frameworkCode: "iso-27001",
          entryCode: "A.5.1",
          entryTitle: "Richtlinien",
          mappingStrength: "covers",
          frameworkName: "ISO/IEC 27001:2022 Annex A",
        },
      ],
    ]);
    const res = await callRoute(
      `${URL_BASE}?layers=framework&framework=iso-27001`,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: {
        diagram: {
          framework?: { frameworkId: string; frameworkName?: string };
        };
      };
    };
    expect(body.data.diagram.framework).toEqual({
      frameworkId: "iso-27001",
      frameworkName: "ISO/IEC 27001:2022 Annex A",
    });
    // Process, steps, mappings — the preference is not even read, because
    // the parameter overrides it.
    expect(executeMock).toHaveBeenCalledTimes(3);
  });

  it("OP-016: falls back to the saved choice without a parameter", async () => {
    const step = {
      id: "step-1",
      bpmnElementId: "Task_1",
      lineOfDefense: null,
      calledProcessId: null,
      raciResponsibleRoleId: null,
      raciAccountableRoleId: null,
    };
    queue([
      [{ id: PROCESS_ID, name: "P" }],
      [step],
      [],
      [{ frameworkCode: "eu-dora" }],
    ]);
    const res = await callRoute(`${URL_BASE}?layers=framework`);
    const body = (await res.json()) as {
      data: { diagram: { framework?: { frameworkId: string } } };
    };
    // No display name: the code is not mapped to any step of this process.
    // Inventing a name would be exactly the kind of claim this endpoint is
    // built against.
    expect(body.data.diagram.framework).toEqual({ frameworkId: "eu-dora" });
  });

  it("OP-016: without a selection diagram.framework is omitted", async () => {
    queue([[{ id: PROCESS_ID, name: "P" }], [], [], []]);
    const res = await callRoute(`${URL_BASE}?layers=framework`);
    const body = (await res.json()) as {
      data: { diagram: Record<string, unknown> };
    };
    expect(body.data.diagram).not.toHaveProperty("framework");
  });

  it("OP-016: queries the preference only when the group is wanted", async () => {
    // Otherwise `?layers=lane` would cost a query for a value that does not
    // even appear in the response — and the counting test below would be a lie.
    queue([[{ id: PROCESS_ID, name: "P" }], []]);
    await callRoute(`${URL_BASE}?layers=line-of-defense`);
    expect(executeMock).toHaveBeenCalledTimes(2);
  });

  it("with ?layers= really queries less, not just outputs less", async () => {
    const step = {
      id: "step-1",
      bpmnElementId: "Task_1",
      lineOfDefense: "first",
      calledProcessId: null,
      raciResponsibleRoleId: null,
      raciAccountableRoleId: null,
    };
    queue([[{ id: PROCESS_ID, name: "P" }], [step]]);
    const res = await callRoute(`${URL_BASE}?layers=line-of-defense`);
    expect(res.status).toBe(200);
    // Process + steps. Risks, controls, findings, assets, comments,
    // simulation, DMN — and since STUFE2-E also lanes, SoD, ROPA,
    // categories, recipients, BIA, documents and the two conformance
    // queries — are dropped entirely.
    expect(executeMock).toHaveBeenCalledTimes(2);
    const body = (await res.json()) as {
      data: { elements: Record<string, { lineOfDefense?: string }> };
    };
    expect(body.data.elements["Task_1"]?.lineOfDefense).toBe("first");
  });

  it("for ?layers=lane queries only the lane chain, not the element tables", async () => {
    // The lane query does not depend on the steps (a lane is not an
    // activity), the quota query only on the lane roles found. Without a
    // lane with a role, the second one must not run at all.
    queue([
      [{ id: PROCESS_ID, name: "P" }],
      [],
      [
        {
          bpmnElementId: "Lane_1",
          name: "Einkauf",
          kind: "lane",
          roleId: null,
        },
      ],
    ]);
    const res = await callRoute(`${URL_BASE}?layers=lane`);
    expect(res.status).toBe(200);
    // Process + steps + lanes. No roles (no role on the lane), no quotas,
    // nothing else.
    expect(executeMock).toHaveBeenCalledTimes(3);
    const body = (await res.json()) as {
      data: { lanes?: Record<string, { name?: string }> };
    };
    expect(body.data.lanes?.["Lane_1"]?.name).toBe("Einkauf");
  });
});
