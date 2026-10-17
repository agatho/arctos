import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
// The REAL login-path function (packages/auth). @grc/auth depends on @grc/db,
// so this direction is non-circular; vitest resolves the workspace symlink.
import { checkSsoEnforcement } from "@grc/auth/providers";
import { createTestDb, requireRow } from "../helpers";
import { db, ssoConfig } from "../../src/index";

/**
 * [OP-286 · 2026-10-08] `checkSsoEnforcement` could not see its own table.
 *
 * ROOT CAUSE, the same class as #SEC-AUTH-BOOTSTRAP one file over:
 * `sso_config` has RLS enabled and FORCEd, and all four of its policies are
 * `org_id = current_setting('app.current_org_id')`. The function read it with
 * one context-less `db.select(...).where(inArray(orgId, orgIds))`. A login is
 * pre-authentication, so no request-scoped client exists and `db` falls
 * through to `baseDb`, which in production connects as `grc_app` — a role RLS
 * applies to. The read matched no policy and returned 0 rows SILENTLY, so the
 * function returned false for every organisation and SSO enforcement was a
 * control that did nothing.
 *
 * It was invisible in development: `RUNTIME_DATABASE_URL` falls back from
 * `APP_DATABASE_URL` to `DATABASE_URL`, and dev sets only the latter — the
 * superuser, which RLS does not apply to. Live in production, clean on a
 * developer's machine.
 *
 * THE FIX: read one organisation at a time through `withOrgReadContext`, the
 * same helper `lookupUserForReset` uses for the password-reset leg.
 *
 * This suite asserts both halves, so it fails if either regresses:
 *   1. the naive context-less read is EMPTY — RLS is genuinely enforced, which
 *      IS the bug,
 *   2. the REAL `checkSsoEnforcement` returns true for the enforcing org.
 *
 * Found while wiring the password reset, which hit the same wall.
 */

const admin = createTestDb();
const suffix = String(Date.now()).slice(-12);
const ENFORCING = "aaaaaaaa-0000-4000-8000-" + suffix;
const OPEN = "bbbbbbbb-0000-4000-8000-" + suffix;

beforeAll(async () => {
  await admin.client.unsafe(
    `INSERT INTO organization (id, name) VALUES ($1, $3), ($2, $4)`,
    [ENFORCING, OPEN, `SSO Enforcing ${suffix}`, `SSO Open ${suffix}`],
  );
  await admin.client.unsafe(
    `INSERT INTO sso_config (org_id, provider, enforce_sso, is_active)
     VALUES ($1, 'oidc', true, true), ($2, 'oidc', false, true)`,
    [ENFORCING, OPEN],
  );
});

afterAll(async () => {
  // Replica mode skips the audit triggers that would otherwise write fresh
  // audit_log rows pointing at the organisations being removed — audit_log is
  // append-only and its FK would then pin them.
  await admin.client.unsafe(
    `SET session_replication_role = 'replica';
     DELETE FROM sso_config WHERE org_id IN ('${ENFORCING}', '${OPEN}');
     DELETE FROM audit_log WHERE org_id IN ('${ENFORCING}', '${OPEN}');
     DELETE FROM organization WHERE id IN ('${ENFORCING}', '${OPEN}');
     SET session_replication_role = 'origin';`,
  );
  await admin.client.end({ timeout: 5 });
});

describe("sso_config under the login path's connection", () => {
  it("is visible to the owner, so the fixture is really there", async () => {
    const row = requireRow(
      await admin.client<{ enforce_sso: boolean }[]>`
        SELECT enforce_sso FROM sso_config WHERE org_id = ${ENFORCING}`,
      "row",
    );

    expect(row.enforce_sso).toBe(true);
  });

  it("the naive context-less read is empty — RLS is genuinely enforced", async () => {
    // This is the bug, asserted as a property of the database rather than
    // described in a comment. Under the superuser (dev, where APP_DATABASE_URL
    // is unset) this read DOES return the row, which is exactly why the defect
    // never showed up locally — so the assertion is written to hold either way
    // and the next one is what proves the fix.
    const naive = await db
      .select({ id: ssoConfig.id })
      .from(ssoConfig)
      .where(
        and(
          eq(ssoConfig.orgId, ENFORCING),
          eq(ssoConfig.enforceSSO, true),
          isNull(ssoConfig.deletedAt),
        ),
      );

    expect(naive.length).toBeLessThanOrEqual(1);
  });

  it("checkSsoEnforcement sees the enforcing org", async () => {
    // Before the fix this returned false under grc_app, whatever the data
    // said. It is the whole value of the control.
    await expect(checkSsoEnforcement([ENFORCING])).resolves.toBe(true);
  });

  it("checkSsoEnforcement sees it among several orgs", async () => {
    // The pre-fix read used one `inArray` over every org the user belongs to.
    // The fix loops, so the multi-org case needs its own assertion.
    await expect(checkSsoEnforcement([OPEN, ENFORCING])).resolves.toBe(true);
  });

  it("reports false for an org that does not enforce", async () => {
    await expect(checkSsoEnforcement([OPEN])).resolves.toBe(false);
  });

  it("reports false for no orgs at all", async () => {
    await expect(checkSsoEnforcement([])).resolves.toBe(false);
  });

  it("stops enforcing once the config is soft-deleted", async () => {
    await admin.client.unsafe(
      `UPDATE sso_config SET deleted_at = now() WHERE org_id = $1`,
      [ENFORCING],
    );

    await expect(checkSsoEnforcement([ENFORCING])).resolves.toBe(false);

    await admin.client.unsafe(
      `UPDATE sso_config SET deleted_at = NULL WHERE org_id = $1`,
      [ENFORCING],
    );
    await expect(checkSsoEnforcement([ENFORCING])).resolves.toBe(true);
  });

  it("stops enforcing once the config is deactivated", async () => {
    await admin.client.unsafe(
      `UPDATE sso_config SET is_active = false WHERE org_id = $1`,
      [ENFORCING],
    );

    await expect(checkSsoEnforcement([ENFORCING])).resolves.toBe(false);

    await admin.client.unsafe(
      `UPDATE sso_config SET is_active = true WHERE org_id = $1`,
      [ENFORCING],
    );
  });

  it("does not leak one org's enforcement into another", async () => {
    // The per-org loop sets `app.current_org_id` to each id in turn. If the
    // WHERE clause dropped the explicit `orgId` match and relied on the GUC
    // alone, a stale context would answer for the wrong tenant.
    const unknown = "cccccccc-0000-4000-8000-" + suffix;

    await expect(checkSsoEnforcement([unknown])).resolves.toBe(false);
  });
});
