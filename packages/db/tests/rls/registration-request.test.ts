import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, createAppDb, requireRow } from "../helpers";
import { createHash, randomBytes } from "node:crypto";

// postgres.js, through the shared helpers -- the same door every other suite
// in this directory uses. `pg` is NOT a dependency of this package; reaching
// for it is how a suite ends up unrunnable.
//
// Both helpers use pool size 1, so a second client is needed wherever two
// statements must genuinely overlap.
const admin = createTestDb();
const admin2 = createTestDb();
const app = createAppDb(process.env["APP_DATABASE_URL"]);

const suffix = Date.now();
const addr = (n: string) => `op318-${n}-${suffix}@example.test`;
const freshHash = () =>
  createHash("sha256").update(randomBytes(32)).digest("hex");

let adminUserId: string;

beforeAll(async () => {
  // [OP-321] Re-assert the deny-all invariant, exactly as account-token.test.ts
  // does, so this file does not depend on run order. Several sibling suites in
  // this directory open with
  //   GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public
  //   TO grc_app;
  // which lands on this table too and undoes what provisioning revoked at the
  // start of the job. Whether the deny-all test below then passes would be
  // decided by which file vitest happens to run first.
  await admin.client.unsafe(`
    REVOKE ALL ON public.registration_request FROM grc_app;
    REVOKE ALL ON public.registration_request FROM PUBLIC;
    DO $$ BEGIN
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grc_worker') THEN
        EXECUTE 'REVOKE ALL ON public.registration_request FROM grc_worker';
      END IF;
    END $$;
  `);

  const u = await admin.client`
    INSERT INTO "user" (email, name)
    VALUES (${addr("decider")}, 'Deciding Admin') RETURNING id`;
  adminUserId = requireRow(u, "decider").id as string;
  await admin.client`
    INSERT INTO platform_admin (user_id) VALUES (${adminUserId})`;
});

afterAll(async () => {
  // Approval creates an org, a user, a role and module_config rows. Delete
  // them children-first; the FKs are ON DELETE SET NULL, so nothing cascades
  // on our behalf.
  const orgs = await admin.client`
    SELECT org_id, user_id FROM registration_request
     WHERE email LIKE ${"%-" + String(suffix) + "@example.test"}
       AND org_id IS NOT NULL`;
  for (const row of orgs) {
    await admin.client`DELETE FROM module_config WHERE org_id = ${row["org_id"]}`;
    await admin.client`
      DELETE FROM user_organization_role WHERE org_id = ${row["org_id"]}`;
    // audit_log is append-only and references the organisation, so the
    // delete is refused once the creation has been audited. Best effort: the
    // org is left behind rather than failing the whole teardown.
    try {
      await admin.client`DELETE FROM organization WHERE id = ${row["org_id"]}`;
    } catch {
      /* retained by the audit trail */
    }
    if (row["user_id"]) {
      try {
        await admin.client`DELETE FROM "user" WHERE id = ${row["user_id"]}`;
      } catch {
        /* retained by the audit trail */
      }
    }
  }
  await admin.client.unsafe(
    `DELETE FROM registration_request WHERE email LIKE '%-${suffix}@example.test'`,
  );
  await admin.client.unsafe(
    `DELETE FROM account_token WHERE email LIKE '%-${suffix}@example.test'`,
  );
  await admin.client`DELETE FROM platform_admin WHERE user_id = ${adminUserId}`;
  await admin.client.unsafe(
    `DELETE FROM "user" WHERE email LIKE '%-${suffix}@example.test'`,
  );
  await admin.client.end({ timeout: 5 });
  await admin2.client.end({ timeout: 5 });
  await app.client.end({ timeout: 5 });
});

async function create(
  email: string,
  name = "A Tester",
  company = "A Company",
  note: string | null = null,
): Promise<string | null> {
  const rows = await admin.client`
    SELECT auth_create_registration_request(
      ${email}, ${name}, ${company}, ${note}, 'en'
    ) AS id`;
  return requireRow(rows, "create result").id as string | null;
}

// [OP-326] auth_create_registration_request takes the applicant's locale as
// a fifth argument since migration 0495; the four-argument form is dropped.
describe("OP-318 - registration_request", () => {
  it("is deny-all for grc_app", async () => {
    await expect(
      app.client`SELECT 1 FROM registration_request`,
    ).rejects.toThrow(/permission denied/i);
  });

  it("lets grc_app execute the accessors it is granted", async () => {
    const email = addr("asapp");
    const rows = await app.client`
      SELECT auth_create_registration_request(
        ${email}, 'App Tester', 'App Company', NULL, 'en') AS id`;
    expect(requireRow(rows, "create as grc_app").id).not.toBeNull();
  });

  it("creates a request and returns its id", async () => {
    const id = await create(addr("create"));
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("returns NULL for a second open request on the same address", async () => {
    const email = addr("double");
    expect(await create(email)).not.toBeNull();
    expect(await create(email)).toBeNull();
  });

  // Review Focus 2
  it("refuses a request for an address that already has a user", async () => {
    const email = addr("existing");
    await admin.client`
      INSERT INTO "user" (email, name) VALUES (${email}, 'Existing User')`;
    expect(await create(email)).toBeNull();
  });

  it("normalises the address", async () => {
    const email = addr("norm");
    const id = await create(`  ${email.toUpperCase()}  `);
    const rows = await admin.client`
      SELECT email FROM registration_request WHERE id = ${id}`;
    expect(requireRow(rows, "stored row").email).toBe(email.toLowerCase());
  });

  it("returns NULL instead of raising for NULL or overlong input", async () => {
    const nullEmail = await admin.client`
      SELECT auth_create_registration_request(
        NULL, 'A Tester', 'A Company', NULL, 'en') AS id`;
    expect(requireRow(nullEmail, "null email").id).toBeNull();

    const long = await admin.client`
      SELECT auth_create_registration_request(
        ${"a".repeat(300) + "-" + suffix + "@example.test"},
        'Long Tester', ${"C".repeat(400)}, NULL, 'en') AS id`;
    // Either NULL or a truncated insert is acceptable; raising is not.
    expect(long).toHaveLength(1);
  });

  it("refuses a blank name or company without creating a row", async () => {
    expect(await create(addr("blank1"), "   ", "A Company")).toBeNull();
    expect(await create(addr("blank2"), "A Tester", "   ")).toBeNull();
  });

  // Single use belongs to auth_consume_account_token (0484), so test THAT
  // directly: the status guard in auth_verify_registration would mask it.
  // Two clients, so the statements really do overlap.
  it("consumes an email_verify token exactly once", async () => {
    const email = addr("consume");
    const hash = freshHash();
    await admin.client`
      SELECT auth_issue_account_token(
        'email_verify'::account_token_purpose, ${email}, ${hash},
        86400, NULL::uuid, NULL::uuid)`;

    const [a, b] = await Promise.all([
      admin.client`
        SELECT * FROM auth_consume_account_token(
          'email_verify'::account_token_purpose, ${hash})`,
      admin2.client`
        SELECT * FROM auth_consume_account_token(
          'email_verify'::account_token_purpose, ${hash})`,
    ]);
    expect(a.length + b.length).toBe(1);

    const t = await admin.client`
      SELECT consumed_at FROM account_token WHERE token_hash = ${hash}`;
    expect(requireRow(t, "token row").consumed_at).not.toBeNull();
  });

  it("verifies the request once and leaves it verified", async () => {
    const email = addr("verifyonce");
    await create(email);
    const hash = freshHash();
    await admin.client`
      SELECT auth_issue_account_token(
        'email_verify'::account_token_purpose, ${email}, ${hash},
        86400, NULL::uuid, NULL::uuid)`;

    const first = await admin.client`
      SELECT * FROM auth_verify_registration(${hash})`;
    expect(first).toHaveLength(1);

    // Second attempt with the same token: the token is spent, so nothing.
    const second = await admin.client`
      SELECT * FROM auth_verify_registration(${hash})`;
    expect(second).toHaveLength(0);

    const r = await admin.client`
      SELECT status FROM registration_request WHERE email = ${email}`;
    expect(requireRow(r, "request row").status).toBe("verified");
  });

  it("approves a verified request into an org, a user and an admin role", async () => {
    const email = addr("approve");
    const id = await create(email, "Approved Tester", "Approved Company");
    await admin.client`
      UPDATE registration_request SET status = 'verified' WHERE id = ${id}`;

    const rows = await admin.client`
      SELECT * FROM auth_approve_registration(${id}::uuid, ${adminUserId}::uuid)`;
    const approved = requireRow(rows, "approval result");

    const role = await admin.client`
      SELECT role FROM user_organization_role
       WHERE user_id = ${approved.user_id} AND org_id = ${approved.org_id}
         AND deleted_at IS NULL`;
    expect(requireRow(role, "role row").role).toBe("admin");

    const mods = await admin.client`
      SELECT count(*)::int AS n FROM module_config
       WHERE org_id = ${approved.org_id}`;
    expect(requireRow(mods, "module count").n).toBeGreaterThan(0);

    const u = await admin.client`
      SELECT password_hash, email_verified FROM "user"
       WHERE id = ${approved.user_id}`;
    const userRow = requireRow(u, "created user");
    expect(userRow.password_hash).toBeNull();
    expect(userRow.email_verified).not.toBeNull();

    const org = await admin.client`
      SELECT name, type, parent_org_id FROM organization
       WHERE id = ${approved.org_id}`;
    const orgRow = requireRow(org, "created org");
    expect(orgRow.name).toBe("Approved Company");
    expect(orgRow.type).toBe("holding");
    expect(orgRow.parent_org_id).toBeNull();
  });

  it("refuses an approval whose actor is not a platform admin", async () => {
    const id = await create(addr("notadmin"));
    await admin.client`
      UPDATE registration_request SET status = 'verified' WHERE id = ${id}`;
    await expect(
      admin.client`
        SELECT * FROM auth_approve_registration(${id}::uuid, NULL::uuid)`,
    ).rejects.toThrow(/platform administrator/i);
  });

  it("does not wedge approval on a soft-deleted user", async () => {
    const email = addr("softdel");
    await admin.client`
      INSERT INTO "user" (email, name, deleted_at)
      VALUES (${email}, 'Gone User', now())`;
    expect(await create(email)).toBeNull();
  });

  it("refuses to approve a request that is not verified", async () => {
    const id = await create(addr("unverified"));
    const rows = await admin.client`
      SELECT * FROM auth_approve_registration(${id}::uuid, ${adminUserId}::uuid)`;
    expect(rows).toHaveLength(0);
  });

  // Review Focus 3
  it("approve after reject changes nothing", async () => {
    const id = await create(addr("raced"));
    await admin.client`
      UPDATE registration_request SET status = 'verified' WHERE id = ${id}`;

    const rejected = await admin.client`
      SELECT auth_reject_registration(${id}::uuid, ${adminUserId}::uuid, 'no') AS ok`;
    expect(requireRow(rejected, "reject result").ok).toBe(true);

    const rows = await admin.client`
      SELECT * FROM auth_approve_registration(${id}::uuid, ${adminUserId}::uuid)`;
    expect(rows).toHaveLength(0);
  });

  // Review Focus 4 -- five approvals of the SAME company name, so the
  // six-character derivation collides every time and only the suffix saves it.
  it("generates an org_code that does not collide", async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 5; i++) {
      const id = await create(addr(`code${i}`), "Code Tester", "Same Company");
      await admin.client`
        UPDATE registration_request SET status = 'verified' WHERE id = ${id}`;
      const rows = await admin.client`
        SELECT * FROM auth_approve_registration(${id}::uuid, ${adminUserId}::uuid)`;
      const approved = requireRow(rows, "approval result");
      const org = await admin.client`
        SELECT org_code FROM organization WHERE id = ${approved.org_id}`;
      const code = requireRow(org, "org row").org_code as string;
      expect(code.length).toBeLessThanOrEqual(10);
      expect(codes.has(code)).toBe(false);
      codes.add(code);
    }
  });

  it("frees the address again after a rejection", async () => {
    const email = addr("freed");
    const id = await create(email);
    await admin.client`
      SELECT auth_reject_registration(${id}::uuid, ${adminUserId}::uuid, 'not now')`;
    expect(await create(email)).not.toBeNull();
  });

  it("lists by status", async () => {
    const email = addr("listed");
    await create(email, "Listed Tester", "Listed Company");
    const rows = await admin.client`
      SELECT * FROM auth_list_registrations(
        'pending_verification'::registration_status)`;
    expect(rows.some((r) => r.email === email)).toBe(true);
  });
});
