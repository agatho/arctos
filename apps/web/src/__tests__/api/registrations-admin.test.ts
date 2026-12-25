import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  listRegistrations: vi.fn(),
  approveRegistration: vi.fn(),
  rejectRegistration: vi.fn(),
  sendAccountMail: vi.fn(),
  withAuth: vi.fn(),
  isPlatformAdmin: vi.fn(),
  writeAuditEntry: vi.fn(async () => {}),
  seedDefaultTemplates: vi.fn(async () => 8),
  seedDefaultThreatFeeds: vi.fn(async () => 3),
  auditContextOrgIds: [] as string[],
}));

vi.mock("@/auth", () => ({ auth: vi.fn() }));
vi.mock("@grc/auth", () => ({
  listRegistrations: m.listRegistrations,
  approveRegistration: m.approveRegistration,
  rejectRegistration: m.rejectRegistration,
}));
vi.mock("@/lib/account-mail", () => ({ sendAccountMail: m.sendAccountMail }));
vi.mock("@grc/reporting", () => ({
  seedDefaultTemplates: m.seedDefaultTemplates,
  seedDefaultThreatFeeds: m.seedDefaultThreatFeeds,
}));
vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  withAuth: m.withAuth,
  isPlatformAdmin: m.isPlatformAdmin,
  withAuditContext: async (
    ctx: { orgId: string },
    fn: (tx: unknown) => unknown,
  ) => {
    m.auditContextOrgIds.push(ctx.orgId);
    return fn({});
  },
}));
vi.mock("@/lib/audit-entry", () => ({ writeAuditEntry: m.writeAuditEntry }));

const ID = "44444444-4444-4444-4444-444444444444";
const CTX = {
  userId: "33333333-3333-3333-3333-333333333333",
  orgId: "org-1",
  session: { user: { email: "owner@example.test", name: "Owner" } },
};
const params = { params: Promise.resolve({ id: ID }) };
const post = (body?: unknown) =>
  new Request("http://localhost/x", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const APPROVED = {
  userId: "u1",
  orgId: "o1",
  email: "a@b.test",
  fullName: "A B",
  // [OP-326] The applicant's language, which `auth_approve_registration`
  // returns with the account it creates. German on purpose: the reviewer in
  // these tests is not German, so an assertion of "de" can only be satisfied
  // by reading the request row.
  locale: "de",
};

// The first import pulls the real @/lib/api graph (partial mock); warm it once.
beforeAll(async () => {
  await import("@/lib/registration-admin");
}, 180_000);

beforeEach(() => {
  vi.clearAllMocks();
  m.withAuth.mockResolvedValue(CTX);
  m.isPlatformAdmin.mockResolvedValue(true);
  m.sendAccountMail.mockResolvedValue(true);
});

describe("GET /api/v1/registrations", () => {
  it("returns the queue for a platform admin", async () => {
    m.listRegistrations.mockResolvedValue([{ id: "r1", email: "a@b.test" }]);
    const { GET } = await import("@/app/api/v1/registrations/route");
    const res = await GET(new Request("http://localhost/api/v1/registrations"));
    expect(res.status).toBe(200);
    expect((await res.json()).data).toHaveLength(1);
  });

  it("refuses an organization admin who is not a platform admin", async () => {
    m.isPlatformAdmin.mockResolvedValue(false);
    const { GET } = await import("@/app/api/v1/registrations/route");
    const res = await GET(new Request("http://localhost/api/v1/registrations"));
    expect(res.status).toBe(403);
    expect(m.listRegistrations).not.toHaveBeenCalled();
  });

  it("passes the auth failure through untouched", async () => {
    m.withAuth.mockResolvedValue(new Response(null, { status: 401 }));
    const { GET } = await import("@/app/api/v1/registrations/route");
    const res = await GET(new Request("http://localhost/api/v1/registrations"));
    expect(res.status).toBe(401);
    expect(m.isPlatformAdmin).not.toHaveBeenCalled();
  });

  it("answers 422 for an unknown status filter", async () => {
    const { GET } = await import("@/app/api/v1/registrations/route");
    const res = await GET(
      new Request("http://localhost/api/v1/registrations?status=bogus"),
    );
    expect(res.status).toBe(422);
    expect(m.listRegistrations).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/registrations/[id]/approve", () => {
  it("approves, mails the password_set link and audits", async () => {
    m.approveRegistration.mockResolvedValue(APPROVED);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/approve/route");
    const res = await POST(post(), params);
    expect(res.status).toBe(201);
    expect(m.approveRegistration).toHaveBeenCalledWith(ID, CTX.userId);
    expect(m.sendAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({
        templateKey: "account_registration_approved",
        purpose: "password_set",
        path: "set-password",
        // [OP-326] Was a hardcoded "en". The reviewer pressing the button is
        // not the recipient, so this has to come from the request row.
        locale: "de",
      }),
    );
    expect(m.writeAuditEntry).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entityType: "registration_request",
        entityId: ID,
        action: "approve",
      }),
    );
  });

  it("refuses a non platform admin before touching the database", async () => {
    m.isPlatformAdmin.mockResolvedValue(false);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/approve/route");
    const res = await POST(post(), params);
    expect(res.status).toBe(403);
    expect(m.approveRegistration).not.toHaveBeenCalled();
  });

  it("returns 409 when the request is not verified", async () => {
    m.approveRegistration.mockResolvedValue(null);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/approve/route");
    const res = await POST(post(), params);
    expect(res.status).toBe(409);
    expect(m.sendAccountMail).not.toHaveBeenCalled();
    expect(m.writeAuditEntry).not.toHaveBeenCalled();
  });

  it("does not turn a revoked-admin throw into a 403 or 409", async () => {
    m.approveRegistration.mockRejectedValue(new Error("not a platform admin"));
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/approve/route");
    const res = await POST(post(), params);
    expect(res.status).toBe(500);
    expect(m.sendAccountMail).not.toHaveBeenCalled();
  });

  it("answers 422 for a malformed id", async () => {
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/approve/route");
    const res = await POST(post(), { params: Promise.resolve({ id: "x" }) });
    expect(res.status).toBe(422);
    expect(m.approveRegistration).not.toHaveBeenCalled();
  });

  it("stays approved when the mail fails, so resend is the remedy", async () => {
    m.approveRegistration.mockResolvedValue(APPROVED);
    m.sendAccountMail.mockResolvedValue(false);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/approve/route");
    const res = await POST(post(), params);
    expect(res.status).toBe(201);
    expect((await res.json()).data.mailQueued).toBe(false);
  });

  // [OP-349] The new organization gets the default report templates and
  // threat feeds, written under ITS context, not the reviewer's: the insert
  // policies accept only rows of the current org.
  it("installs the default templates and feeds in the new organization's context", async () => {
    m.approveRegistration.mockResolvedValue(APPROVED);
    m.auditContextOrgIds.length = 0;
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/approve/route");
    const res = await POST(post(), params);
    expect(res.status).toBe(201);
    expect(m.seedDefaultTemplates).toHaveBeenCalledWith(
      APPROVED.orgId,
      expect.anything(),
    );
    expect(m.seedDefaultThreatFeeds).toHaveBeenCalledWith(
      APPROVED.orgId,
      expect.anything(),
    );
    expect(m.auditContextOrgIds).toContain(APPROVED.orgId);
    expect((await res.json()).data.defaultsInstalled).toBe(true);
  });

  it("stays approved and still mails when the defaults fail", async () => {
    m.approveRegistration.mockResolvedValue(APPROVED);
    m.seedDefaultTemplates.mockRejectedValueOnce(new Error("boom"));
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/approve/route");
    const res = await POST(post(), params);
    expect(res.status).toBe(201);
    expect(m.sendAccountMail).toHaveBeenCalled();
    expect((await res.json()).data.defaultsInstalled).toBe(false);
  });
});

describe("POST /api/v1/registrations/[id]/resend", () => {
  it("issues a fresh password_set token and audits", async () => {
    m.listRegistrations.mockResolvedValue([
      {
        id: ID,
        status: "approved",
        email: "a@b.test",
        userId: "u1",
        locale: "de",
      },
    ]);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/resend/route");
    const res = await POST(post(), params);
    expect(res.status).toBe(204);
    expect(m.sendAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({
        purpose: "password_set",
        userId: "u1",
        // [OP-326] From the row, not from the reviewer.
        locale: "de",
      }),
    );
    expect(m.writeAuditEntry).toHaveBeenCalledOnce();
  });

  it("resolves a region variant on the row onto a locale we can send", async () => {
    // [OP-341] A row may hold `de-AT`, or a tag from a language that has since
    // been removed from the platform. `negotiateLocale` is what keeps that
    // from reaching the mail layer as a template lookup key.
    m.listRegistrations.mockResolvedValue([
      {
        id: ID,
        status: "approved",
        email: "a@b.test",
        userId: "u1",
        locale: "de-AT",
      },
    ]);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/resend/route");
    await POST(post(), params);
    expect(m.sendAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "de" }),
    );
  });

  it("falls back to the platform default for a locale it cannot serve", async () => {
    m.listRegistrations.mockResolvedValue([
      {
        id: ID,
        status: "approved",
        email: "a@b.test",
        userId: "u1",
        locale: "fr",
      },
    ]);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/resend/route");
    await POST(post(), params);
    expect(m.sendAccountMail).toHaveBeenCalledWith(
      expect.objectContaining({ locale: "en" }),
    );
  });

  it("returns 409 for a registration that is not approved", async () => {
    m.listRegistrations.mockResolvedValue([]);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/resend/route");
    const res = await POST(post(), params);
    expect(res.status).toBe(409);
    expect(m.sendAccountMail).not.toHaveBeenCalled();
  });

  it("does not claim success when the token was refused", async () => {
    m.listRegistrations.mockResolvedValue([
      { id: ID, status: "approved", email: "a@b.test", userId: "u1" },
    ]);
    m.sendAccountMail.mockResolvedValue(false);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/resend/route");
    const res = await POST(post(), params);
    expect(res.status).toBe(429);
  });

  it("refuses a non platform admin", async () => {
    m.isPlatformAdmin.mockResolvedValue(false);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/resend/route");
    const res = await POST(post(), params);
    expect(res.status).toBe(403);
    expect(m.sendAccountMail).not.toHaveBeenCalled();
  });
});

describe("POST /api/v1/registrations/[id]/reject", () => {
  it("rejects with a reason, audits, and sends no mail", async () => {
    m.rejectRegistration.mockResolvedValue(true);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/reject/route");
    const res = await POST(post({ reason: "not a colleague" }), params);
    expect(res.status).toBe(204);
    expect(m.rejectRegistration).toHaveBeenCalledWith(
      ID,
      CTX.userId,
      "not a colleague",
    );
    expect(m.sendAccountMail).not.toHaveBeenCalled();
    expect(m.writeAuditEntry).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: "reject", entityId: ID }),
    );
  });

  it("returns 409 when the request was already decided", async () => {
    m.rejectRegistration.mockResolvedValue(false);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/reject/route");
    const res = await POST(post({}), params);
    expect(res.status).toBe(409);
    expect(m.writeAuditEntry).not.toHaveBeenCalled();
  });

  it("answers 422 for an over-long reason", async () => {
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/reject/route");
    const res = await POST(post({ reason: "x".repeat(2001) }), params);
    expect(res.status).toBe(422);
    expect(m.rejectRegistration).not.toHaveBeenCalled();
  });

  it("refuses a non platform admin", async () => {
    m.isPlatformAdmin.mockResolvedValue(false);
    const { POST } =
      await import("@/app/api/v1/registrations/[id]/reject/route");
    const res = await POST(post({}), params);
    expect(res.status).toBe(403);
    expect(m.rejectRegistration).not.toHaveBeenCalled();
  });
});
