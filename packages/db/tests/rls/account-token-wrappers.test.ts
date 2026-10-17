import { describe, it, expect, afterAll } from "vitest";
import { createTestDb } from "../helpers";
import {
  generateAccountToken,
  issueAccountToken,
  consumeAccountToken,
  acceptInvitation,
  ACCOUNT_TOKEN_TTL,
} from "../../../auth/src/account-token";

const admin = createTestDb();
const suffix = Date.now();
const email = `wrap-${suffix}@example.com`;

const ORG = "77777777-0000-4000-8000-" + String(suffix).slice(-12);

afterAll(async () => {
  // Replica mode skips the audit triggers that would otherwise write new
  // audit_log rows pointing at what is being removed; audit_log is
  // append-only, so its own deletes are refused with a warning by design.
  await admin.client.unsafe(
    `SET session_replication_role = 'replica';
     DELETE FROM account_token WHERE email LIKE '%-${suffix}@example.com';
     DELETE FROM audit_log WHERE org_id = '${ORG}';
     DELETE FROM user_organization_role WHERE org_id = '${ORG}';
     DELETE FROM invitation WHERE org_id = '${ORG}';
     DELETE FROM "user" WHERE email LIKE '%-${suffix}@example.com';
     DELETE FROM organization WHERE id = '${ORG}';
     SET session_replication_role = 'origin';`,
  );
  await admin.client.end({ timeout: 5 });
});

describe("OP-284 typed wrappers against the live functions", () => {
  it("issues, consumes once, then refuses a replay", async () => {
    const { hash } = generateAccountToken();
    const id = await issueAccountToken({
      purpose: "password_reset",
      email: `  ${email.toUpperCase()} `,
      tokenHash: hash,
      ttlSeconds: ACCOUNT_TOKEN_TTL.password_reset,
    });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);

    const first = await consumeAccountToken("password_reset", hash);
    expect(first).toEqual({
      id,
      userId: null,
      email,
      invitationId: null,
    });
    expect(await consumeAccountToken("password_reset", hash)).toBeNull();
  });

  it("returns null from issue once the per-address cap is hit", async () => {
    const capped = `cap-${suffix}@example.com`;
    const ids: (string | null)[] = [];
    for (let i = 0; i < 4; i++) {
      ids.push(
        await issueAccountToken({
          purpose: "email_verify",
          email: capped,
          tokenHash: generateAccountToken().hash,
          ttlSeconds: 60,
        }),
      );
    }
    expect(ids.slice(0, 3).every((v) => v !== null)).toBe(true);
    expect(ids[3]).toBeNull();
  });

  // [OP-285] `acceptInvitation` maps `password_set` to `passwordSet`. That one
  // line had no test: hardcoding `passwordSet: true` in the wrapper left 2 547
  // tests green across auth, RLS and the web API, because every suite that
  // reaches it mocks it. The SQL function's own behaviour is covered in
  // account-appliers; this covers the TYPESCRIPT mapping, against the real
  // function, which is the only place the two can disagree.
  describe("acceptInvitation maps password_set", () => {
    const makeInvitation = async (addr: string) => {
      await admin.client.unsafe(
        `INSERT INTO organization (id, name) VALUES ($1, $2)
         ON CONFLICT (id) DO NOTHING`,
        [ORG, `Wrapper Org ${suffix}`],
      );
      const rows = await admin.client.unsafe<{ id: string }[]>(
        `INSERT INTO invitation (org_id, email, role, status, expires_at)
         VALUES ($1, $2, 'viewer', 'pending', now() + interval '7 days')
         RETURNING id`,
        [ORG, addr],
      );
      const id = rows[0]?.id;
      if (!id) throw new Error("fixture did not create an invitation");
      return id;
    };

    it("returns passwordSet true for a new account", async () => {
      const addr = `wrapnew-${suffix}@example.com`;
      const invId = await makeInvitation(addr);

      const result = await acceptInvitation(invId, "New", "$2b$12$wrapperhash");

      expect(result).not.toBeNull();
      expect(result?.passwordSet).toBe(true);
    });

    it("returns passwordSet false when an existing credential was kept", async () => {
      const addr = `wrapexisting-${suffix}@example.com`;
      await admin.client.unsafe(
        `INSERT INTO "user" (email, name, is_active, password_hash)
         VALUES ($1, 'Existing', true, 'ORIGINAL')`,
        [addr],
      );
      const invId = await makeInvitation(addr);

      const result = await acceptInvitation(invId, "X", "$2b$12$wrapperhash");

      expect(result).not.toBeNull();
      // The mapping, not the SQL: a wrapper hardcoding true passes every
      // other test in the repository and fails this one.
      expect(result?.passwordSet).toBe(false);
    });

    it("returns null when the function refuses", async () => {
      const addr = `wrapdeleted-${suffix}@example.com`;
      await admin.client.unsafe(
        `INSERT INTO "user" (email, name, is_active, password_hash, deleted_at)
         VALUES ($1, 'Deleted', true, 'ORIGINAL', now())`,
        [addr],
      );
      const invId = await makeInvitation(addr);

      await expect(
        acceptInvitation(invId, "X", "$2b$12$wrapperhash"),
      ).resolves.toBeNull();
    });
  });
});
