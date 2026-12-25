// [OP-491] POST /api/v1/dd-sessions/:id/request-clarification
//
// The reviewer sends a submitted, not yet accepted questionnaire back to the
// supplier. These tests pin the state machine (only 'submitted' and not
// accepted; 409 otherwise, also when a concurrent request won), the reopening
// (status back to in_progress), the token rotation (the stored hash changes,
// the mail carries the new link, the old hash is gone), the deadline rule and
// the validation of the body.

import { describe, it, expect, beforeEach, vi } from "vitest";
import { hashOpaqueToken } from "@grc/auth/anonymous-token";
import { chainable, getMockDb, resetMockDb } from "./helpers/db-proxy";
import { makeParams, makeRequest } from "./helpers/mock-context";

const withAuthMock = vi.fn();
const requireModuleMock = vi.fn();
const enqueueEmailMock = vi.fn();

vi.mock("@grc/db", async () => {
  const { dbMockFactory } = await import("./helpers/db-proxy");
  return dbMockFactory();
});

vi.mock("@grc/auth", () => ({
  get requireModule() {
    return requireModuleMock;
  },
}));

vi.mock("@grc/mail", () => ({
  get enqueueEmail() {
    return enqueueEmailMock;
  },
  MAIL_PRIORITY: { operational: 50 },
}));

vi.mock("@/lib/base-url", () => ({
  getBaseUrl: () => "https://grc.example.test",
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
    PaginationError: class PaginationError extends Error {},
  };
});

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const Q1 = "66666666-6666-4666-8666-666666666666";
const Q2 = "77777777-7777-4777-8777-777777777777";
const OLD_HASH = "a".repeat(64);
const AUTH = {
  session: { user: { id: USER_ID, email: "reviewer@example.com" } },
  orgId: ORG_ID,
  userId: USER_ID,
};

function session(overrides: Record<string, unknown> = {}) {
  return {
    id: SESSION_ID,
    orgId: ORG_ID,
    vendorId: "v-1",
    templateId: "t-1",
    status: "submitted",
    language: "de",
    submittedAt: new Date("2026-10-01T00:00:00Z"),
    acceptedAt: null,
    accessToken: OLD_HASH,
    accessTokenHash: OLD_HASH,
    tokenExpiresAt: new Date(Date.now() + 2 * 86_400_000),
    supplierEmail: "security@supplier.example",
    supplierName: "Supplier contact",
    ...overrides,
  };
}

function setFindFirst(row: unknown) {
  getMockDb().query = {
    ddSession: {
      findFirst: vi.fn().mockResolvedValue(row),
      findMany: vi.fn(),
    },
  } as never;
}

/** Each select() call answers the next queued result. */
function queueSelects(results: unknown[][]) {
  let i = 0;
  getMockDb().select.mockImplementation(() => chainable(results[i++] ?? []));
}

const NAMES = [
  [{ name: "Example Hosting" }], // vendor
  [{ name: "Example Org" }], // organization
  [{ name: "Security questionnaire" }], // template
];

/** Capture the values written by update().set() and insert().values(). */
function captureWrites(reopened: unknown[] = [{ id: SESSION_ID }]) {
  const sets: Array<Record<string, unknown>> = [];
  const inserts: Array<Record<string, unknown>> = [];
  const db = getMockDb();
  db.update.mockImplementation(() => {
    const chain = chainable(
      reopened.map((r) => ({
        ...(r as object),
        status: "in_progress",
        tokenExpiresAt: new Date(),
      })),
    );
    (chain.set as ReturnType<typeof vi.fn>).mockImplementation((v) => {
      sets.push(v as Record<string, unknown>);
      return chain;
    });
    return chain;
  });
  db.insert.mockImplementation(() => {
    const chain = chainable([{ id: "req-1", sessionId: SESSION_ID }]);
    (chain.values as ReturnType<typeof vi.fn>).mockImplementation((v) => {
      inserts.push(v as Record<string, unknown>);
      return chain;
    });
    return chain;
  });
  return { sets, inserts };
}

async function clarify(body?: unknown, id = SESSION_ID) {
  const { POST } =
    await import("@/app/api/v1/dd-sessions/[id]/request-clarification/route");
  return (await POST(
    makeRequest(
      `http://localhost/api/v1/dd-sessions/${id}/request-clarification`,
      { method: "POST", body },
    ),
    { params: makeParams({ id }) },
  )) as Response;
}

beforeEach(() => {
  resetMockDb();
  vi.clearAllMocks();
  withAuthMock.mockResolvedValue(AUTH);
  requireModuleMock.mockResolvedValue(null);
  enqueueEmailMock.mockResolvedValue({ enqueued: true, id: "mail-1" });
});

describe("POST /dd-sessions/:id/request-clarification", () => {
  it("reopens the session, rotates the token and mails the new link", async () => {
    setFindFirst(session());
    queueSelects([[{ id: Q1 }], ...NAMES]);
    const { sets, inserts } = captureWrites();

    const res = await clarify({
      message: "  Please upload the current certificate.  ",
      questionIds: [Q1, Q1],
    });
    expect(res.status).toBe(201);
    const json = (await res.json()) as {
      portalUrl: string;
      mailStatus: string;
      data: { session: { status: string } };
    };
    expect(json.mailStatus).toBe("queued");
    expect(json.data.session.status).toBe("in_progress");

    const token = json.portalUrl.split("/dd/")[1]!;
    expect(json.portalUrl).toBe(`https://grc.example.test/dd/${token}`);
    expect(token.length).toBeGreaterThanOrEqual(32);

    // Reopened, with the NEW token's hash in both columns.
    expect(sets).toHaveLength(1);
    expect(sets[0]).toMatchObject({
      status: "in_progress",
      accessToken: hashOpaqueToken(token),
      accessTokenHash: hashOpaqueToken(token),
      tokenUsedAt: null,
    });
    expect(sets[0]!.accessTokenHash).not.toBe(OLD_HASH);

    // The request is recorded, trimmed and with distinct question ids.
    expect(inserts).toEqual([
      expect.objectContaining({
        orgId: ORG_ID,
        sessionId: SESSION_ID,
        message: "Please upload the current certificate.",
        questionIds: [Q1],
        requestedBy: USER_ID,
      }),
    ]);

    expect(enqueueEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "security@supplier.example",
        templateKey: "vendor_dd_clarification",
        locale: "de",
        orgId: ORG_ID,
        idempotencyKey: "dd-clarification:req-1",
        data: expect.objectContaining({
          bodyKey: "dd_clarification_requested",
          actionUrl: json.portalUrl,
          bodyParams: expect.objectContaining({
            vendorName: "Example Hosting",
            requestingOrgName: "Example Org",
            questionnaireName: "Security questionnaire",
            clarificationMessage: "Please upload the current certificate.",
            contactEmail: "reviewer@example.com",
          }),
        }),
      }),
    );
  });

  it("extends a deadline that has passed or is close to a 14-day window", async () => {
    setFindFirst(
      session({ tokenExpiresAt: new Date(Date.now() - 86_400_000) }),
    );
    queueSelects(NAMES);
    const { sets } = captureWrites();
    const before = Date.now();
    expect((await clarify({ message: "Please clarify." })).status).toBe(201);
    const expiry = (sets[0]!.tokenExpiresAt as Date).getTime();
    expect(expiry).toBeGreaterThanOrEqual(before + 14 * 86_400_000 - 1000);
    expect(expiry).toBeLessThanOrEqual(Date.now() + 14 * 86_400_000 + 1000);
  });

  it("keeps a deadline further out than the minimum window", async () => {
    const far = new Date(Date.now() + 60 * 86_400_000);
    setFindFirst(session({ tokenExpiresAt: far }));
    queueSelects(NAMES);
    const { sets } = captureWrites();
    expect((await clarify({ message: "Please clarify." })).status).toBe(201);
    expect((sets[0]!.tokenExpiresAt as Date).getTime()).toBe(far.getTime());
  });

  it("takes an explicit deadline and refuses one in the past", async () => {
    const wanted = new Date(Date.now() + 30 * 86_400_000).toISOString();
    setFindFirst(session());
    queueSelects(NAMES);
    const { sets } = captureWrites();
    expect(
      (await clarify({ message: "Please clarify.", deadline: wanted })).status,
    ).toBe(201);
    expect((sets[0]!.tokenExpiresAt as Date).toISOString()).toBe(wanted);

    const past = new Date(Date.now() - 86_400_000).toISOString();
    expect(
      (await clarify({ message: "Please clarify.", deadline: past })).status,
    ).toBe(422);
  });

  it.each([["in_progress"], ["invited"], ["expired"], ["revoked"]])(
    "refuses a session in status %s with 409",
    async (status) => {
      setFindFirst(session({ status }));
      captureWrites();
      const res = await clarify({ message: "Please clarify." });
      expect(res.status).toBe(409);
      expect(((await res.json()) as { code: string }).code).toBe(
        "not_submitted",
      );
      expect(getMockDb().update).not.toHaveBeenCalled();
      expect(enqueueEmailMock).not.toHaveBeenCalled();
    },
  );

  it("refuses an accepted questionnaire with 409", async () => {
    setFindFirst(session({ acceptedAt: new Date() }));
    const res = await clarify({ message: "Please clarify." });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { code: string }).code).toBe(
      "already_accepted",
    );
  });

  it("answers 409 when a concurrent accept or request won the update", async () => {
    setFindFirst(session());
    queueSelects(NAMES);
    const { inserts } = captureWrites([]);
    const res = await clarify({ message: "Please clarify." });
    expect(res.status).toBe(409);
    expect(inserts).toHaveLength(0);
    expect(enqueueEmailMock).not.toHaveBeenCalled();
  });

  it("refuses questions that are not part of the questionnaire", async () => {
    setFindFirst(session());
    queueSelects([[{ id: Q1 }]]);
    captureWrites();
    const res = await clarify({
      message: "Please clarify.",
      questionIds: [Q1, Q2],
    });
    expect(res.status).toBe(422);
    const json = (await res.json()) as {
      details: { fieldErrors: { questionIds: string[] } };
    };
    expect(json.details.fieldErrors.questionIds).toEqual([Q2]);
    expect(getMockDb().update).not.toHaveBeenCalled();
  });

  it("validates the body (422)", async () => {
    setFindFirst(session());
    expect((await clarify({})).status).toBe(422);
    expect((await clarify({ message: "   " })).status).toBe(422);
    expect((await clarify({ message: "x".repeat(4001) })).status).toBe(422);
    expect(
      (await clarify({ message: "ok", questionIds: ["not-a-uuid"] })).status,
    ).toBe(422);
    expect((await clarify("{not json")).status).toBe(422);
  });

  it("reports a mail that could not be queued, and still reopens", async () => {
    setFindFirst(session());
    queueSelects(NAMES);
    captureWrites();
    enqueueEmailMock.mockResolvedValue({
      enqueued: false,
      reason: "suppressed",
    });
    const res = await clarify({ message: "Please clarify." });
    expect(res.status).toBe(201);
    const json = (await res.json()) as {
      mailStatus: string;
      portalUrl: string;
    };
    expect(json.mailStatus).toBe("suppressed");
    expect(json.portalUrl).toContain("/dd/");
  });

  it("answers 404 for an unknown session and 422 for a malformed id", async () => {
    setFindFirst(undefined);
    expect((await clarify({ message: "Please clarify." })).status).toBe(404);
    expect(
      (await clarify({ message: "Please clarify." }, "not-a-uuid")).status,
    ).toBe(422);
  });

  it("passes the role refusal and the module guard through", async () => {
    withAuthMock.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await clarify({ message: "Please clarify." })).status).toBe(403);
    expect(withAuthMock).toHaveBeenCalledWith(
      "admin",
      "risk_manager",
      "vendor_manager",
    );
    requireModuleMock.mockResolvedValueOnce(
      new Response(null, { status: 404 }),
    );
    expect((await clarify({ message: "Please clarify." })).status).toBe(404);
    expect(requireModuleMock).toHaveBeenCalledWith("tprm", ORG_ID, "POST");
  });
});
