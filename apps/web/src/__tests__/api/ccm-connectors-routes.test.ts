// [OP-483] CCM connector routes:
//   GET/POST /api/v1/ics/ccm/connectors
//   PATCH    /api/v1/ics/ccm/connectors/:id
//   POST     /api/v1/ics/ccm/connectors/:id/run

import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { openSecret, isEncryptedSecret } from "@grc/shared";
import { chainable, getMockDb, resetMockDb } from "./helpers/db-proxy";
import { makeParams, makeRequest } from "./helpers/mock-context";

const withAuthMock = vi.fn();
const { collectMock, recordMock } = vi.hoisted(() => ({
  collectMock: vi.fn(),
  recordMock: vi.fn(),
}));

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("./helpers/db-proxy");
  // The factory is a proxy (its `db` follows resetMockDb); wrap, don't spread.
  const base = dbMockFactory();
  return new Proxy(base, {
    get(target, prop) {
      if (prop === "collectForConnector") return collectMock;
      if (prop === "recordCcmRun") return recordMock;
      return Reflect.get(target, prop);
    },
  });
});

vi.mock("@grc/auth", () => ({
  requireModule: vi.fn(async () => null),
}));

vi.mock("@/lib/api", async () => {
  const { getMockDb: current } = await import("./helpers/db-proxy");
  return {
    get withAuth() {
      return withAuthMock;
    },
    withAuditContext: vi.fn(
      async (_ctx: unknown, fn: (tx: unknown) => unknown) => fn(current()),
    ),
    paginate: () => ({ page: 1, limit: 50, offset: 0 }),
    paginatedResponse: (data: unknown[], total: number) =>
      Response.json({ data, pagination: { total } }),
    PaginationError: class PaginationError extends Error {},
  };
});

process.env.SECRET_ENCRYPTION_KEY = randomBytes(32).toString("base64");

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const CONTROL_ID = "33333333-3333-4333-8333-333333333333";
const CONNECTOR_ID = "44444444-4444-4444-8444-444444444444";
const AUTH = {
  session: { user: { id: USER_ID, email: "c@example.com" } },
  orgId: ORG_ID,
  userId: USER_ID,
};

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: CONNECTOR_ID,
    orgId: ORG_ID,
    name: "Key rotation",
    connectorType: "custom_api",
    config: { url: "https://api.example.com/keys", authHeaderName: "X-Token" },
    credentialRef: "v1:sealed",
    targetControlIds: [CONTROL_ID],
    schedule: "daily",
    evaluationRules: [
      { field: "rotated", operator: "eq", expectedValue: true },
    ],
    isActive: true,
    lastRunAt: null,
    lastRunStatus: null,
    createdBy: USER_ID,
    createdAt: new Date("2026-10-28T08:00:00Z"),
    ...overrides,
  };
}

const VALID = {
  name: "Key rotation",
  config: { url: "https://api.example.com/keys", authHeaderName: "X-Token" },
  credential: "token-123",
  targetControlIds: [CONTROL_ID],
  evaluationRules: [{ field: "rotated", operator: "eq", expectedValue: true }],
};

async function create(body: unknown) {
  const { POST } = await import("@/app/api/v1/ics/ccm/connectors/route");
  return (await POST(
    makeRequest("http://localhost/api/v1/ics/ccm/connectors", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  )) as Response;
}

beforeEach(() => {
  resetMockDb();
  vi.clearAllMocks();
  withAuthMock.mockResolvedValue(AUTH);
});

describe("POST /ics/ccm/connectors", () => {
  it("seals the credential and never answers it", async () => {
    const db = getMockDb();
    db.select.mockReturnValue(chainable([{ id: CONTROL_ID }]));
    let stored: Record<string, unknown> = {};
    db.insert.mockImplementation(() => ({
      values: (v: Record<string, unknown>) => {
        stored = v;
        return {
          returning: async () => [row({ credentialRef: v.credentialRef })],
        };
      },
    }));

    const res = await create(VALID);
    expect(res.status).toBe(201);
    expect(isEncryptedSecret(stored.credentialRef)).toBe(true);
    expect(openSecret(stored.credentialRef as string)?.plaintext).toBe(
      "token-123",
    );
    expect(stored).not.toHaveProperty("credential");

    const body = (await res.json()) as { data: Record<string, unknown> };
    expect(body.data.hasCredential).toBe(true);
    expect(JSON.stringify(body)).not.toContain("token-123");
    expect(body.data).not.toHaveProperty("credentialRef");
  });

  it("refuses loopback and link-local targets the old check let through", async () => {
    for (const url of [
      "https://127.0.0.1/x",
      "https://[::1]/x",
      "https://169.254.169.254/latest",
    ]) {
      const res = await create({ ...VALID, config: { url } });
      expect(res.status, url).toBe(422);
    }
    expect(getMockDb().insert).not.toHaveBeenCalled();
  });

  it("refuses a target that is not a control of the organisation", async () => {
    getMockDb().select.mockReturnValue(chainable([]));
    const res = await create(VALID);
    expect(res.status).toBe(422);
    expect(
      ((await res.json()) as { details: { unknown: string[] } }).details
        .unknown,
    ).toEqual([CONTROL_ID]);
  });

  it("refuses a connector type without a client", async () => {
    const res = await create({ ...VALID, connectorType: "qualys" });
    expect(res.status).toBe(422);
  });

  it("is closed to auditors", async () => {
    withAuthMock.mockResolvedValue(new Response(null, { status: 403 }));
    expect((await create(VALID)).status).toBe(403);
    expect(withAuthMock).toHaveBeenCalledWith("admin", "control_owner", "ciso");
  });
});

describe("GET /ics/ccm/connectors", () => {
  it("answers hasCredential instead of the stored value", async () => {
    getMockDb().select.mockReturnValue(chainable([row()]));
    const { GET } = await import("@/app/api/v1/ics/ccm/connectors/route");
    const res = (await GET(
      makeRequest("http://localhost/api/v1/ics/ccm/connectors"),
    )) as Response;
    const body = (await res.json()) as { data: Array<Record<string, unknown>> };
    expect(body.data[0]).toMatchObject({
      hasCredential: true,
      name: "Key rotation",
    });
    expect(JSON.stringify(body)).not.toContain("v1:sealed");
  });
});

describe("PATCH /ics/ccm/connectors/:id", () => {
  async function patch(body: unknown) {
    const { PATCH } =
      await import("@/app/api/v1/ics/ccm/connectors/[id]/route");
    return (await PATCH(
      makeRequest(
        `http://localhost/api/v1/ics/ccm/connectors/${CONNECTOR_ID}`,
        {
          method: "PATCH",
          body: JSON.stringify(body),
        },
      ),
      { params: makeParams({ id: CONNECTOR_ID }) },
    )) as Response;
  }

  it("pauses a connector and removes a credential with an empty string", async () => {
    let set: Record<string, unknown> = {};
    getMockDb().update.mockImplementation(() => ({
      set: (v: Record<string, unknown>) => {
        set = v;
        return chainable([row({ isActive: false, credentialRef: null })]);
      },
    }));
    const res = await patch({ isActive: false, credential: "" });
    expect(res.status).toBe(200);
    expect(set).toEqual({ isActive: false, credentialRef: null });
    expect(
      ((await res.json()) as { data: { hasCredential: boolean } }).data
        .hasCredential,
    ).toBe(false);
  });

  it("answers 404 for a connector of another organisation", async () => {
    getMockDb().update.mockImplementation(() => ({
      set: () => chainable([]),
    }));
    expect((await patch({ isActive: true })).status).toBe(404);
  });
});

describe("POST /ics/ccm/connectors/:id/run", () => {
  async function run() {
    const { POST } =
      await import("@/app/api/v1/ics/ccm/connectors/[id]/run/route");
    return (await POST(
      makeRequest(
        `http://localhost/api/v1/ics/ccm/connectors/${CONNECTOR_ID}/run`,
        { method: "POST" },
      ),
      { params: makeParams({ id: CONNECTOR_ID }) },
    )) as Response;
  }

  it("collects, records and answers the outcome", async () => {
    getMockDb().select.mockReturnValue(chainable([row()]));
    collectMock.mockResolvedValue({
      evaluationResult: "fail",
      score: 0,
      httpStatus: 200,
      responseTimeMs: 50,
      rules: [],
      detail: "0 of 1 rules passed",
      errorCode: null,
    });
    recordMock.mockResolvedValue(1);

    const res = await run();
    expect(res.status).toBe(200);
    expect(recordMock).toHaveBeenCalledWith(
      getMockDb(),
      expect.objectContaining({ id: CONNECTOR_ID }),
      expect.objectContaining({ evaluationResult: "fail" }),
      expect.any(Date),
    );
    expect(
      ((await res.json()) as { data: Record<string, unknown> }).data,
    ).toMatchObject({
      evaluationResult: "fail",
      errorCode: null,
      evidenceWritten: 1,
    });
  });

  it("does not run a paused connector", async () => {
    getMockDb().select.mockReturnValue(chainable([row({ isActive: false })]));
    expect((await run()).status).toBe(409);
    expect(collectMock).not.toHaveBeenCalled();
  });
});
