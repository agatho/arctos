import { describe, it, expect, vi, beforeEach } from "vitest";

const sent: unknown[] = [];
const inserted: Record<string, unknown>[] = [];

vi.mock("@/auth", () => ({ auth: vi.fn() }));

vi.mock("@/lib/api", () => ({
  withAuth: async () => ({
    userId: "u-admin",
    orgId: "o-1",
    session: { user: { name: "Admin Person" } },
  }),
  withAuditContext: async (_ctx: unknown, fn: (tx: unknown) => unknown) =>
    fn({
      insert: () => ({
        values: (v: Record<string, unknown>) => ({
          returning: async () => {
            inserted.push(v);
            return [{ ...v, id: "inv-new" }];
          },
        }),
      }),
    }),
  PaginationError: class PaginationError extends Error {},
  paginate: () => ({ limit: 20, offset: 0 }),
  paginatedResponse: (rows: unknown) => Response.json({ data: rows }),
}));

vi.mock("@grc/db", () => ({
  db: {
    select: () => ({
      from: () => ({ where: () => ({ limit: async () => [] }) }),
    }),
  },
  invitation: {},
  organization: {},
  user: {},
}));

vi.mock("@/lib/account-mail", () => ({
  sendAccountMail: async (input: unknown) => {
    sent.push(input);
    return true;
  },
}));

describe("POST /api/v1/invitations", () => {
  beforeEach(() => {
    sent.length = 0;
    inserted.length = 0;
    vi.resetModules();
  });

  it("sends the invitation mail", async () => {
    const { POST } = await import("../../app/api/v1/invitations/route");
    const res = await POST(
      new Request("http://localhost/api/v1/invitations", {
        method: "POST",
        body: JSON.stringify({ email: "guest@example.com", role: "viewer" }),
        headers: { "content-type": "application/json" },
      }),
    );
    expect(res.status).toBe(201);
    expect(sent.length).toBe(1);
    expect(sent[0]).toMatchObject({
      purpose: "password_set",
      templateKey: "user_invited",
      email: "guest@example.com",
      invitationId: "inv-new",
      path: "set-password",
    });
  });

  it("writes no token column and returns no token (OP-288)", async () => {
    const { POST } = await import("../../app/api/v1/invitations/route");
    const res = await POST(
      new Request("http://localhost/api/v1/invitations", {
        method: "POST",
        body: JSON.stringify({ email: "guest2@example.com", role: "viewer" }),
        headers: { "content-type": "application/json" },
      }),
    );
    expect(Object.keys(inserted[0]!)).not.toContain("token");
    const payload = (await res.json()) as { data?: Record<string, unknown> };
    expect(JSON.stringify(payload)).not.toMatch(/"token"/);
  });

  // OP-439: the language the admin picked must reach the invitation row too,
  // because the account created on acceptance takes its language from there.
  it("stores the chosen language on the invitation and mails in it", async () => {
    const { POST } = await import("../../app/api/v1/invitations/route");
    const res = await POST(
      new Request("http://localhost/api/v1/invitations", {
        method: "POST",
        body: JSON.stringify({
          email: "guest3@example.com",
          role: "viewer",
          locale: "en",
        }),
        headers: { "content-type": "application/json" },
      }),
    );
    expect(res.status).toBe(201);
    expect(inserted[0]).toMatchObject({ language: "en" });
    expect(sent[0]).toMatchObject({ locale: "en" });
  });
});
