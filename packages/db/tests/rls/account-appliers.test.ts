import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, createAppDb, requireRow } from "../helpers";

const admin = createTestDb();
const app = createAppDb(process.env.APP_DATABASE_URL);

const suffix = Date.now();
const ORG = "cccccccc-0000-4000-8000-" + String(suffix).slice(-12);
let inviterId: string;

afterAll(async () => {
  // One multi-statement call so the replica setting and the deletes share a
  // connection; replica mode skips the audit triggers that would otherwise
  // write fresh audit_log rows pointing at the organisation being removed.
  await admin.client.unsafe(
    `SET session_replication_role = 'replica';
     DELETE FROM audit_log WHERE org_id = '${ORG}'
       OR user_id IN (SELECT id FROM "user" WHERE email LIKE '%-${suffix}@example.com');
     DELETE FROM account_token WHERE email LIKE '%-${suffix}@example.com';
     DELETE FROM email_delivery WHERE idempotency_key LIKE '%-${suffix}';
     DELETE FROM user_organization_role WHERE org_id = '${ORG}';
     DELETE FROM invitation WHERE org_id = '${ORG}';
     DELETE FROM "user" WHERE email LIKE '%-${suffix}@example.com';
     DELETE FROM organization WHERE id = '${ORG}';
     SET session_replication_role = 'origin';`,
  );
  await admin.client.end({ timeout: 5 });
  await app.client.end({ timeout: 5 });
});

describe("OP-285 — invitation accept and password set", () => {
  beforeAll(async () => {
    await admin.client.unsafe(
      `INSERT INTO organization (id, name, short_name)
         VALUES ('${ORG}', 'Fixture Org ${suffix}', 'fx${String(suffix).slice(-6)}')
         ON CONFLICT (id) DO NOTHING`,
    );
    const row = requireRow(
      await admin.client<{ id: string }[]>`
        INSERT INTO "user" (email, name, is_active)
        VALUES (${`inviter-${suffix}@example.com`}, 'Inviter', true)
        RETURNING id`,
      "row",
    );
    inviterId = row.id;
  }, 180_000);

  async function makeInvitation(email: string, status = "pending") {
    return requireRow(
      await admin.client<{ id: string }[]>`
        INSERT INTO invitation
          (org_id, email, role, status, invited_by, expires_at)
        VALUES (${ORG}, ${email}, 'viewer', ${status}::invitation_status,
                ${inviterId}, now() + interval '7 days')
        RETURNING id`,
      "row",
    ).id;
  }

  it("creates a user WITH a password hash and marks the email verified", async () => {
    const email = `accept-${suffix}@example.com`;
    const invId = await makeInvitation(email);

    const rows = await app.client.unsafe(
      `SELECT * FROM auth_accept_invitation($1, $2, $3)`,
      [
        invId,
        "Accepted Person",
        "$2b$12$fixturehashfixturehashfixturehashfixtu",
      ],
    );
    expect(rows.length).toBe(1);

    const u = requireRow(
      await admin.client<
        { password_hash: string | null; email_verified: Date | null }[]
      >`SELECT password_hash, email_verified FROM "user" WHERE email = ${email}`,
      "row",
    );
    // OP-285: this is the whole defect. The old route inserted a user with a
    // NULL hash, so invited people could not log in at all.
    expect(u.password_hash).not.toBeNull();
    expect(u.email_verified).not.toBeNull();

    const r = requireRow(
      await admin.client<{ n: number }[]>`
        SELECT count(*)::int AS n FROM user_organization_role
         WHERE org_id = ${ORG} AND role = 'viewer'`,
      "row",
    );
    expect(r.n).toBe(1);

    const inv = requireRow(
      await admin.client<{ status: string }[]>`
        SELECT status FROM invitation WHERE id = ${invId}`,
      "row",
    );
    expect(inv.status).toBe("accepted");
  });

  // OP-439: an invitee invited in English read an English mail and then
  // landed in a German interface, because the new account took the column
  // default.
  it("gives a new account the language of its invitation", async () => {
    const email = `lang-new-${suffix}@example.com`;
    const invId = await makeInvitation(email);
    await admin.client`UPDATE invitation SET language = 'en' WHERE id = ${invId}`;

    const rows = await app.client.unsafe(
      `SELECT * FROM auth_accept_invitation($1, $2, $3)`,
      [
        invId,
        "English Invitee",
        "$2b$12$fixturehashfixturehashfixturehashfixtu",
      ],
    );
    expect(rows.length).toBe(1);

    const u = requireRow(
      await admin.client<{ language: string }[]>`
        SELECT language FROM "user" WHERE email = ${email}`,
      "row",
    );
    expect(u.language).toBe("en");
  });

  it("leaves the language of an existing account alone", async () => {
    const email = `lang-existing-${suffix}@example.com`;
    await admin.client`
      INSERT INTO "user" (email, name, is_active, language)
      VALUES (${email}, 'Chose German', true, 'de')`;
    const invId = await makeInvitation(email);
    await admin.client`UPDATE invitation SET language = 'en' WHERE id = ${invId}`;

    const rows = await app.client.unsafe(
      `SELECT * FROM auth_accept_invitation($1, $2, $3)`,
      [invId, "Chose German", "$2b$12$fixturehashfixturehashfixturehashfixtu"],
    );
    expect(rows.length).toBe(1);

    const u = requireRow(
      await admin.client<{ language: string }[]>`
        SELECT language FROM "user" WHERE email = ${email}`,
      "row",
    );
    expect(u.language).toBe("de");
  });

  // Review Focus 5. The admin revokes after the mail has gone out; the
  // recipient still holds a valid token.
  it("refuses a revoked invitation and creates nothing", async () => {
    const email = `revoked-${suffix}@example.com`;
    const invId = await makeInvitation(email, "revoked");

    const rows = await app.client.unsafe(
      `SELECT * FROM auth_accept_invitation($1, $2, $3)`,
      [invId, "Nobody", "$2b$12$fixturehashfixturehashfixturehashfixtu"],
    );
    expect(rows.length).toBe(0);

    const u = await admin.client<{ id: string }[]>`
      SELECT id FROM "user" WHERE email = ${email}`;
    expect(u.length).toBe(0);
  });

  it("refuses an expired invitation", async () => {
    const email = `expired-inv-${suffix}@example.com`;
    const invId = requireRow(
      await admin.client<{ id: string }[]>`
        INSERT INTO invitation
          (org_id, email, role, status, invited_by, expires_at)
        VALUES (${ORG}, ${email}, 'viewer', 'pending',
                ${inviterId}, now() - interval '1 day')
        RETURNING id`,
      "row",
    ).id;

    const rows = await app.client.unsafe(
      `SELECT * FROM auth_accept_invitation($1, $2, $3)`,
      [invId, "Nobody", "$2b$12$fixturehashfixturehashfixturehashfixtu"],
    );
    expect(rows.length).toBe(0);
  });

  it("set_password clears the lockout counters and bumps the session epoch", async () => {
    const email = `setpw-${suffix}@example.com`;
    const uid = requireRow(
      await admin.client<{ id: string }[]>`
        INSERT INTO "user"
          (email, name, is_active, failed_login_attempts, locked_until,
           must_change_password)
        VALUES (${email}, 'Locked Out', true, 7,
                now() + interval '10 minutes', true)
        RETURNING id`,
      "row",
    ).id;

    await app.client.unsafe(`SELECT auth_set_password($1, $2)`, [
      uid,
      "$2b$12$fixturehashfixturehashfixturehashfixtu",
    ]);

    const u = requireRow(
      await admin.client<
        {
          password_hash: string | null;
          failed_login_attempts: number;
          locked_until: Date | null;
          must_change_password: boolean;
          sessions_valid_from: Date | null;
          password_changed_at: Date | null;
        }[]
      >`SELECT password_hash, failed_login_attempts, locked_until,
               must_change_password, sessions_valid_from, password_changed_at
          FROM "user" WHERE id = ${uid}`,
      "row",
    );
    // The column the function exists for. Asserting only the five counters
    // let an implementation pass that cleared the lockout and never wrote the
    // credential at all.
    expect(u.password_hash).toBe(
      "$2b$12$fixturehashfixturehashfixturehashfixtu",
    );
    expect(u.failed_login_attempts).toBe(0);
    expect(u.locked_until).toBeNull();
    expect(u.must_change_password).toBe(false);
    expect(u.sessions_valid_from).not.toBeNull();
    expect(u.password_changed_at).not.toBeNull();
  });

  it("enqueues an ORG-LESS mail row that grc_app could not insert directly", async () => {
    const to = `mail-${suffix}@example.com`;
    await expect(
      app.client.unsafe(
        `INSERT INTO email_delivery (to_address, template_key, idempotency_key)
         VALUES ($1, 'account_password_reset', $2)`,
        [to, `direct-${suffix}`],
      ),
    ).rejects.toThrow(/row-level security|policy|permission denied/i);

    const rows = await app.client.unsafe<{ id: string | null }[]>(
      `SELECT auth_enqueue_account_mail(
         'account_password_reset', $1, '{"hours":1}'::jsonb, 'en', $2) AS id`,
      [to, `viafn-${suffix}`],
    );
    // `rows[0]?.id` is `undefined` when the function returned no row at all,
    // and `.not.toBeNull()` passes for undefined. Assert there is exactly one
    // row, and below that the id it carries is the row that was written.
    expect(rows.length).toBe(1);
    const returnedId = rows[0]?.id;
    expect(typeof returnedId).toBe("string");

    const row = requireRow(
      await admin.client<
        {
          id: string;
          org_id: string | null;
          priority: number;
          locale: string;
        }[]
      >`SELECT id, org_id, priority, locale FROM email_delivery
         WHERE idempotency_key = ${`viafn-${suffix}`}`,
      "row",
    );
    expect(row.id).toBe(returnedId);
    expect(row.org_id).toBeNull();
    expect(row.priority).toBe(20);
    expect(row.locale).toBe("en");
  });

  it("refuses a template key that is not an account mail", async () => {
    await expect(
      app.client.unsafe(
        `SELECT auth_enqueue_account_mail(
           'task_assigned', $1, '{}'::jsonb, 'de', $2)`,
        [`nope-${suffix}@example.com`, `nope-${suffix}`],
      ),
    ).rejects.toThrow(/not an account mail template/i);
  });

  it("does not overwrite the password hash of an existing account", async () => {
    const email = `existing-${suffix}@example.com`;
    await admin.client`
      INSERT INTO "user" (email, name, is_active, password_hash)
      VALUES (${email}, 'Existing', true, 'ORIGINAL-HASH')`;
    const invId = await makeInvitation(email);

    const rows = await app.client.unsafe<{ password_set: boolean }[]>(
      `SELECT * FROM auth_accept_invitation($1, $2, $3)`,
      [invId, "Someone", "$2b$12$attackerhashattackerhashattackerhashatta"],
    );
    expect(rows.length).toBe(1);

    const u = requireRow(
      await admin.client<{ password_hash: string }[]>`
        SELECT password_hash FROM "user" WHERE email = ${email}`,
      "row",
    );
    expect(u.password_hash).toBe("ORIGINAL-HASH");

    // [OP-285 · 0489] And the function must SAY it kept the old one. Keeping
    // it is right; reporting success for the password the invitee typed is
    // not, and the route used to answer 200 {ok:true} either way, sending
    // them to a login they could not complete.
    expect(rows[0]?.password_set).toBe(false);
  });

  it("reports password_set = true when it really set one", async () => {
    // The other side of the same report, so a function hardcoding false
    // would not pass.
    const email = `fresh-${suffix}@example.com`;
    const invId = await makeInvitation(email);

    const rows = await app.client.unsafe<{ password_set: boolean }[]>(
      `SELECT * FROM auth_accept_invitation($1, $2, $3)`,
      [invId, "Someone", "$2b$12$fixturehashfixturehashfixturehashfixtu"],
    );

    expect(rows.length).toBe(1);
    expect(rows[0]?.password_set).toBe(true);
  });

  it("reports password_set = true for an account that exists with a NULL hash", async () => {
    // The pre-OP-285 defect left invited users at `password_hash = NULL`.
    // Those rows must still be settable, and must report that they were —
    // otherwise everyone stranded by the old bug is told to use a password
    // they never had.
    const email = `nullhash-${suffix}@example.com`;
    await admin.client`
      INSERT INTO "user" (email, name, is_active)
      VALUES (${email}, 'Stranded', true)`;
    const invId = await makeInvitation(email);

    const rows = await app.client.unsafe<{ password_set: boolean }[]>(
      `SELECT * FROM auth_accept_invitation($1, $2, $3)`,
      [invId, "Someone", "$2b$12$fixturehashfixturehashfixturehashfixtu"],
    );

    expect(rows[0]?.password_set).toBe(true);
    const u = requireRow(
      await admin.client<{ password_hash: string | null }[]>`
        SELECT password_hash FROM "user" WHERE email = ${email}`,
      "row",
    );
    expect(u.password_hash).toBe(
      "$2b$12$fixturehashfixturehashfixturehashfixtu",
    );
  });

  it("refuses an invitation whose address belongs to a soft-deleted account", async () => {
    // [0490] The lookup had no `deleted_at` filter, so a soft-deleted row
    // counted as "the address already has an account": its hash was kept, the
    // invited role was granted TO THE DELETED USER, and 0489 then had the
    // page tell the invitee to sign in with their previous password -- on a
    // deleted account. Creating a fresh row instead is impossible,
    // `user_email_unique` is unconditional, so the honest answer is to refuse.
    const email = `deleted-${suffix}@example.com`;
    const uid = requireRow(
      await admin.client<{ id: string }[]>`
        INSERT INTO "user" (email, name, is_active, password_hash, deleted_at)
        VALUES (${email}, 'Deleted', true, 'ORIGINAL-HASH', now())
        RETURNING id`,
      "row",
    ).id;
    const invId = await makeInvitation(email);

    const rows = await app.client.unsafe(
      `SELECT * FROM auth_accept_invitation($1, $2, $3)`,
      [invId, "Someone", "$2b$12$fixturehashfixturehashfixturehashfixtu"],
    );

    expect(rows.length).toBe(0);

    // Nothing was touched: no role granted, hash untouched, and the
    // invitation left pending.
    //
    // Pending does NOT make the mailed link reusable -- 0490's comment said
    // so and was wrong. `set-password/route.ts` consumes the one-shot token
    // before calling this function, so a refusal happens with the link
    // already spent. That is true of the revoked and expired paths too and is
    // the price of atomic single use. Pending is kept because it preserves
    // the admin's record of intent; recovery is revoke and re-invite.
    const roles = await admin.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM user_organization_role WHERE user_id = ${uid}`;
    expect(roles[0]?.n).toBe(0);

    const u = requireRow(
      await admin.client<{ password_hash: string }[]>`
        SELECT password_hash FROM "user" WHERE id = ${uid}`,
      "row",
    );
    expect(u.password_hash).toBe("ORIGINAL-HASH");

    const inv = requireRow(
      await admin.client<{ status: string }[]>`
        SELECT status FROM invitation WHERE id = ${invId}`,
      "row",
    );
    expect(inv.status).toBe("pending");
  });
});
