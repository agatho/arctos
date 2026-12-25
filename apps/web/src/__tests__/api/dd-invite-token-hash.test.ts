// POST /api/v1/vendors/:id/dd/invite -- the session it creates must be one
// the supplier portal can find (OP-348), and the supplier must learn of it
// (OP-484).
//
// The portal resolves a link's token by its SHA-256 hash and by nothing else
// (validateDdToken -> auth_resolve_dd_session_token, which matches
// `access_token_hash`). Migration 0411 introduced the hash column and
// backfilled it for the rows that existed then, but the invite route kept
// writing only the plaintext token, so every link sent afterwards answered
// 401 "Invalid or expired token".
//
// [OP-484] The route also kept the plaintext (on the session and on the
// legacy record, whose GET handed it to every member of the organisation),
// sent no mail, and built the link from PORTAL_BASE_URL / NEXTAUTH_URL,
// neither of which a tenant sets -- every link pointed at localhost.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { hashOpaqueToken } from "@grc/auth/anonymous-token";

const withAuthMock = vi.fn();
const enqueueEmailMock = vi.fn();
const inserted: Array<{ table: string; values: Record<string, unknown> }> = [];

vi.mock("@grc/db", () => ({
  db: {
    query: {
      vendor: {
        findFirst: vi.fn(async () => ({ id: VENDOR_ID, name: "Cloud Host" })),
      },
      questionnaireTemplate: {
        findFirst: vi.fn(async () => ({ id: TEMPLATE_ID, version: 2 })),
      },
    },
    select: () => ({
      from: () => ({
        where: () => ({ limit: async () => [{ name: "Demo Org" }] }),
      }),
    }),
  },
  vendor: { id: "id", orgId: "orgId", deletedAt: "deletedAt" },
  organization: { id: "id", name: "name" },
  questionnaireTemplate: {
    id: "id",
    orgId: "orgId",
    status: "status",
    deletedAt: "deletedAt",
  },
  vendorDueDiligence: { __table: "vendor_due_diligence" },
  ddSession: { __table: "dd_session" },
}));

vi.mock("@grc/mail", () => ({
  get enqueueEmail() {
    return enqueueEmailMock;
  },
  MAIL_PRIORITY: { operational: 50 },
}));

vi.mock("@grc/auth", () => ({
  requireModule: vi.fn(async () => null),
}));

vi.mock("@/lib/api", () => ({
  get withAuth() {
    return withAuthMock;
  },
  withAuditContext: async (
    _ctx: unknown,
    fn: (tx: unknown) => Promise<unknown>,
  ) =>
    fn({
      insert(table: { __table: string }) {
        return {
          values(values: Record<string, unknown>) {
            inserted.push({ table: table.__table, values });
            return {
              returning: async () => [{ id: `${table.__table}-1`, ...values }],
            };
          },
        };
      },
    }),
  PaginationError: class PaginationError extends Error {},
}));

vi.mock("drizzle-orm", () => {
  const noop = () => ({}) as unknown;
  return { eq: noop, and: noop, isNull: noop };
});

const ORG_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const VENDOR_ID = "33333333-3333-4333-8333-333333333333";
const TEMPLATE_ID = "44444444-4444-4444-8444-444444444444";

async function invite(deadline = "2030-01-31T00:00:00.000Z") {
  const { POST } =
    await import("../../app/api/v1/vendors/[id]/dd/invite/route");
  return POST(
    new Request(`http://localhost/api/v1/vendors/${VENDOR_ID}/dd/invite`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        templateId: TEMPLATE_ID,
        supplierEmail: "security@supplier.example",
        supplierName: "Supplier Example",
        language: "en",
        deadline,
      }),
    }),
    { params: Promise.resolve({ id: VENDOR_ID }) },
  );
}

describe("POST /api/v1/vendors/:id/dd/invite -- token hash (OP-348)", () => {
  beforeEach(() => {
    inserted.length = 0;
    withAuthMock.mockReset();
    withAuthMock.mockResolvedValue({
      session: { user: { id: USER_ID, email: "risk@demo.example" } },
      orgId: ORG_ID,
      userId: USER_ID,
    });
    enqueueEmailMock.mockReset();
    enqueueEmailMock.mockResolvedValue({ enqueued: true, id: "mail-1" });
    vi.stubEnv("AUTH_URL", "https://tenant.example.org/");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("stores the hash the portal looks the link's token up by", async () => {
    const res = await invite();
    expect(res.status).toBe(201);
    const body = (await res.json()) as { portalUrl: string };
    const tokenInLink = body.portalUrl.split("/dd/")[1];
    expect(tokenInLink).toBeTruthy();

    const session = inserted.find((i) => i.table === "dd_session");
    expect(session).toBeDefined();
    expect(session!.values.accessTokenHash).toBe(hashOpaqueToken(tokenInLink));
  });

  it("gives every invitation its own hash", async () => {
    await invite();
    await invite();
    const hashes = inserted
      .filter((i) => i.table === "dd_session")
      .map((i) => i.values.accessTokenHash);
    expect(hashes).toHaveLength(2);
    expect(hashes[0]).not.toBe(hashes[1]);
  });

  it("[OP-484] keeps the plaintext token nowhere but in the link", async () => {
    const res = await invite();
    const body = (await res.json()) as {
      portalUrl: string;
      data: Record<string, unknown>;
    };
    const token = body.portalUrl.split("/dd/")[1];
    for (const row of inserted) {
      expect(Object.values(row.values)).not.toContain(token);
    }
    const legacy = inserted.find((i) => i.table === "vendor_due_diligence");
    expect(legacy!.values.accessToken).toBeUndefined();
    expect(body.data.accessToken).toBeUndefined();
    expect(body.data.accessTokenHash).toBeUndefined();
  });

  it("[OP-484] mails the supplier a link on the deployment's public URL", async () => {
    const res = await invite();
    const body = (await res.json()) as {
      portalUrl: string;
      mailStatus: string;
    };
    expect(body.portalUrl).toMatch(/^https:\/\/tenant\.example\.org\/dd\//);
    expect(body.mailStatus).toBe("queued");
    expect(enqueueEmailMock).toHaveBeenCalledTimes(1);
    const mail = enqueueEmailMock.mock.calls[0]![0] as {
      to: string;
      templateKey: string;
      locale: string;
      tx: unknown;
      data: Record<string, unknown>;
    };
    expect(mail).toMatchObject({
      to: "security@supplier.example",
      templateKey: "vendor_dd_questionnaire",
      locale: "en",
    });
    // Queued on the transaction that creates the session.
    expect(mail.tx).toBeDefined();
    expect(mail.data).toMatchObject({
      vendorName: "Cloud Host",
      requestingOrgName: "Demo Org",
      questionnaireUrl: body.portalUrl,
      contactEmail: "risk@demo.example",
      deadline: "01/31/2030",
    });
  });

  it("[OP-484] reports a suppressed address instead of claiming a mail", async () => {
    enqueueEmailMock.mockResolvedValue({
      enqueued: false,
      reason: "suppressed",
    });
    const res = await invite();
    expect(res.status).toBe(201);
    expect(((await res.json()) as { mailStatus: string }).mailStatus).toBe(
      "suppressed",
    );
  });

  it("[OP-484] rejects a deadline in the past with 422", async () => {
    const res = await invite("2020-01-01T00:00:00.000Z");
    expect(res.status).toBe(422);
    expect(inserted).toHaveLength(0);
  });
});
