import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, createAppDb, requireRow, requireAt } from "../helpers";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-083] The `user` table without a request context.
 *
 * Finding (WP2/S01-04, explicitly left there as an open residual gap): the
 * `user` policy from migration 0392 carried a third disjunct — "or the
 * connection carries NEITHER app.current_org_id NOR app.current_user_id". It
 * was there because the sign-in path has to read `user` by e-mail before an
 * identity is established.
 *
 * The price was the entire user directory of ALL tenants on every
 * context-less connection — that is, on the base pool through which login,
 * `admin-login` and the SCIM endpoints ran. Measured before the fix:
 * 36 rows with password hashes without a context, 1 row with an org context.
 *
 * Migration 0455 encapsulates the sign-in query in `auth_lookup_user_by_email`
 * (SECURITY DEFINER, one address in, at most one row out), and 0456 removes
 * the disjunct.
 *
 * This test pins down both halves. The first expectation is the one that
 * would have FAILED before 0456; the second makes sure the fix does not
 * simply switch sign-in off — without it, "0 visible users" would also be
 * satisfied by a broken database.
 *
 * Runs only with APP_DATABASE_URL on `grc_app`. Under `grc` or `grc_worker`
 * RLS has no effect — the first test case then FAILS and names the reason.
 * Deliberately no skip: a skipped isolation test reads in the report like a
 * passed one (S11-02).
 */

const admin = createTestDb();
const app = createAppDb(process.env.APP_DATABASE_URL);
const suffix = Date.now();

let orgAId: string;
let orgBId: string;
let userAId: string;
let userBId: string;
const emailA = `op083.a.${suffix}@example.test`;
const emailB = `op083.b.${suffix}@example.test`;

let isNonSuperuser = false;

beforeAll(async () => {
  const role = requireRow(
    await app.client<
      { rolsuper: boolean; rolbypassrls: boolean }[]
    >`SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    "role",
  );
  isNonSuperuser = !!role && !role.rolsuper && !role.rolbypassrls;

  const orgA = requireRow(
    await admin.client<{ id: string }[]>`
    INSERT INTO organization (name) VALUES (${`OP083 A ${suffix}`}) RETURNING id`,
    "orgA",
  );
  const orgB = requireRow(
    await admin.client<{ id: string }[]>`
    INSERT INTO organization (name) VALUES (${`OP083 B ${suffix}`}) RETURNING id`,
    "orgB",
  );
  orgAId = orgA.id;
  orgBId = orgB.id;

  const uA = requireRow(
    await admin.client<{ id: string }[]>`
    INSERT INTO "user" (email, name, password_hash, is_active)
    VALUES (${emailA}, 'OP083 A', '$2b$10$notarealhashnotarealhashnotarealha', true)
    RETURNING id`,
    "uA",
  );
  const uB = requireRow(
    await admin.client<{ id: string }[]>`
    INSERT INTO "user" (email, name, password_hash, is_active)
    VALUES (${emailB}, 'OP083 B', '$2b$10$notarealhashnotarealhashnotarealha', true)
    RETURNING id`,
    "uB",
  );
  userAId = uA.id;
  userBId = uB.id;

  await admin.client`
    INSERT INTO user_organization_role (user_id, org_id, role)
    VALUES (${userAId}, ${orgAId}, 'admin'), (${userBId}, ${orgBId}, 'admin')`;
});

afterAll(async () => {
  // Clean up as superuser with triggers/rules switched off — the same
  // pattern as auth-bootstrap-rls.test.ts. Without that, the append-only
  // rule on `audit_log` holds the foreign keys to the test orgs in place.
  await admin.client.unsafe(`SET session_replication_role = 'replica'`);
  await admin.client.unsafe(
    `DELETE FROM user_organization_role WHERE user_id IN ('${userAId}', '${userBId}')`,
  );
  await admin.client.unsafe(
    `DELETE FROM audit_log WHERE org_id IN ('${orgAId}', '${orgBId}')`,
  );
  await admin.client.unsafe(
    `DELETE FROM access_log WHERE org_id IN ('${orgAId}', '${orgBId}')`,
  );
  await admin.client.unsafe(
    `DELETE FROM "user" WHERE id IN ('${userAId}', '${userBId}')`,
  );
  await admin.client.unsafe(
    `DELETE FROM organization WHERE id IN ('${orgAId}', '${orgBId}')`,
  );
  await admin.client.unsafe(`SET session_replication_role = 'origin'`);
  await admin.client.end({ timeout: 5 });
  await app.client.end({ timeout: 5 });
});

/** Clear both GUCs — the state of the base pool. */
async function clearContext() {
  await app.client`SELECT set_config('app.current_org_id', '', false),
                          set_config('app.current_user_id', '', false)`;
}

describe("OP-083 — `user` without a request context", () => {
  it("precondition: the test connection is not privileged", () => {
    if (!isNonSuperuser) {
      throw new Error(
        "APP_DATABASE_URL does not point to an unprivileged role — " +
          "under grc/grc_worker RLS has no effect and this test measures nothing. " +
          "APP_DATABASE_URL=postgresql://grc_app:…",
      );
    }
    expect(isNonSuperuser).toBe(true);
  });

  it("REPRODUCTION: without any context NO user row is visible", async () => {
    await clearContext();
    const rows = await app.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM "user"`;
    // Before 0456 this was the total number of all users of all tenants.
    expect(requireAt(rows, 0, "rows").n).toBe(0);
  });

  it("without a context no password hash is readable either", async () => {
    await clearContext();
    const rows = await app.client`
      SELECT email FROM "user" WHERE email IN (${emailA}, ${emailB})`;
    expect(rows.length).toBe(0);
  });

  it("the sign-in capsule still returns the row — otherwise the fix would be an off switch", async () => {
    await clearContext();
    const rows = await app.client<{ id: string; email: string }[]>`
      SELECT id, email FROM public.auth_lookup_user_by_email(${emailA})`;
    expect(rows.length).toBe(1);
    expect(requireAt(rows, 0, "rows").id).toBe(userAId);
  });

  it("the capsule is not a directory: unknown address -> 0 rows, no prefix access", async () => {
    await clearContext();
    const miss = await app.client`
      SELECT * FROM public.auth_lookup_user_by_email(${`nicht.da.${suffix}@example.test`})`;
    expect(miss.length).toBe(0);
    // There is no list form and no LIKE — anyone who does not know the
    // address gets nothing. The prefix of the test addresses yields no hit.
    const prefix = await app.client`
      SELECT * FROM public.auth_lookup_user_by_email(${`op083.a.${suffix}`})`;
    expect(prefix.length).toBe(0);
  });

  it("with an org context: only members of the own org, not those of the neighbour", async () => {
    await app.client`SELECT set_config('app.current_org_id', ${orgAId}, false),
                            set_config('app.current_user_id', '', false)`;
    const own = await app.client<{ email: string }[]>`
      SELECT email FROM "user" WHERE email IN (${emailA}, ${emailB})`;
    expect(own.map((r) => r.email)).toEqual([emailA]);
  });

  it("with a user context: the own row stays visible, a foreign one does not", async () => {
    await app.client`SELECT set_config('app.current_org_id', '', false),
                            set_config('app.current_user_id', ${userAId}, false)`;
    const own = await app.client<{ email: string }[]>`
      SELECT email FROM "user" WHERE email IN (${emailA}, ${emailB})`;
    expect(own.map((r) => r.email)).toEqual([emailA]);
  });

  it("no `user` policy relies on the ABSENCE of a context any more", async () => {
    const rows = await admin.client<{ policyname: string; expr: string }[]>`
      SELECT policyname,
             coalesce(qual,'') || ' ' || coalesce(with_check,'') AS expr
        FROM pg_policies
       WHERE schemaname = 'public' AND tablename = 'user'`;
    // Measured on the NORMALISED expression that `pg_policies` returns:
    // on storage PostgreSQL re-brackets `A IS NULL AND B IS NULL` into
    // `((A) IS NULL) AND ((B) IS NULL)`. A first draft searched for
    // "IS NULL AND" and therefore stayed green even though the old policy
    // was back (cross-checked). What is searched for is the signature
    // "GUC NULLIF compared with NULL" — it survives any re-bracketing.
    const CONTEXTLESS =
      /current_setting\('app\.current_(org|user)_id'::text, true\), ''::text\) IS NULL/;
    const offending = rows.filter((r) => CONTEXTLESS.test(r.expr));
    expect(offending.map((r) => r.policyname)).toEqual([]);
  });

  it("the three capsules are revoked from PUBLIC and granted only to grc_app (S01-13)", async () => {
    const rows = await admin.client<{ proname: string; acl: string }[]>`
      SELECT p.proname, coalesce(array_to_string(p.proacl, ','), '') AS acl
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public'
         AND p.proname IN ('auth_lookup_user_by_email',
                           'auth_sso_touch_login',
                           'auth_sso_provision_user')`;
    expect(rows.length).toBe(3);
    for (const r of rows) {
      expect(r.acl).not.toMatch(/(^|,)=X\//); // no EXECUTE for PUBLIC
      expect(r.acl).toMatch(/grc_app=X\//);
    }
  });
});
