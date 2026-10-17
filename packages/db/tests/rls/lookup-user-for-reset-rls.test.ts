import { describe, it, expect, beforeAll, afterAll } from "vitest";
// The REAL function the forgot-password route calls. @grc/auth depends on
// @grc/db, so this direction is non-circular; vitest resolves the symlink.
import { lookupUserForReset } from "@grc/auth";
import { createTestDb } from "../helpers";

/**
 * [OP-286 · 2026-10-08] `lookupUserForReset` had no test. The only suite that
 * touched it mocked it out, so the three reads it makes — the SECURITY DEFINER
 * user lookup, the roles read under `withUserReadContext`, and the per-org
 * `sso_config` read under `withOrgReadContext` — were never exercised against
 * a real database under the real runtime role.
 *
 * That matters more here than it would almost anywhere else. `"user"`,
 * `user_organization_role` and `sso_config` are all RLS-FORCED, and a
 * context-less read of any of them returns ZERO ROWS under `grc_app`
 * SILENTLY, with no error. This codebase has shipped that defect twice:
 *
 *   #SEC-AUTH-BOOTSTRAP   a context-less roles read made every fresh login
 *                         show `roles: []`
 *   checkSsoEnforcement   a context-less `sso_config` read made SSO
 *                         enforcement apply to nobody (fixed in 63ec4178f)
 *
 * Both were invisible in development, because `RUNTIME_DATABASE_URL` falls
 * back from `APP_DATABASE_URL` to `DATABASE_URL` and dev sets only the latter
 * — the superuser, which RLS does not apply to. Live in production, clean on
 * a developer's machine.
 *
 * A regression here would mail a password-reset link to an SSO-only account,
 * or withhold one from an account entitled to it. This suite runs the real
 * function under `grc_app`, so a reversion to a bare `db.select` reddens it.
 */

const admin = createTestDb();
const suffix = String(Date.now()).slice(-12);
const SSO_ORG = "dddddddd-0000-4000-8000-" + suffix;
const OPEN_ORG = "eeeeeeee-0000-4000-8000-" + suffix;

const ssoUser = `sso-only-${suffix}@example.com`;
const plainUser = `plain-${suffix}@example.com`;
const inactiveUser = `inactive-${suffix}@example.com`;
// Holds `admin` in the open org. Exists so the roles read has an
// observable of its own: without it, breaking that read changes nothing
// any assertion in this file can see.
const adminUser = `admin-${suffix}@example.com`;

beforeAll(async () => {
  await admin.client.unsafe(
    `INSERT INTO organization (id, name) VALUES ($1, $3), ($2, $4)`,
    [SSO_ORG, OPEN_ORG, `Reset SSO ${suffix}`, `Reset Open ${suffix}`],
  );
  await admin.client.unsafe(
    `INSERT INTO sso_config (org_id, provider, enforce_sso, is_active)
     VALUES ($1, 'oidc', true, true), ($2, 'oidc', false, true)`,
    [SSO_ORG, OPEN_ORG],
  );
  const ids = await admin.client.unsafe<{ id: string; email: string }[]>(
    `INSERT INTO "user" (email, name, is_active, password_hash)
     VALUES ($1, 'SSO Only', true, 'x'), ($2, 'Plain', true, 'x'),
            ($3, 'Inactive', false, 'x'), ($4, 'Admin', true, 'x')
     RETURNING id, email`,
    [ssoUser, plainUser, inactiveUser, adminUser],
  );
  const byEmail = new Map(ids.map((r) => [r.email, r.id]));
  // `Map.get` is `string | undefined` under noUncheckedIndexedAccess, and a
  // missing id here would make the whole fixture silently wrong rather than
  // fail — so it throws.
  const idOf = (email: string): string => {
    const id = byEmail.get(email);
    if (!id) throw new Error(`fixture did not create ${email}`);
    return id;
  };
  await admin.client.unsafe(
    `INSERT INTO user_organization_role (user_id, org_id, role)
     VALUES ($1, $5, 'viewer'), ($2, $6, 'viewer'), ($3, $6, 'viewer'),
            ($4, $6, 'admin')`,
    [
      idOf(ssoUser),
      idOf(plainUser),
      idOf(inactiveUser),
      idOf(adminUser),
      SSO_ORG,
      OPEN_ORG,
    ],
  );
});

afterAll(async () => {
  // Replica mode skips the audit triggers that would otherwise write new
  // audit_log rows pointing at the rows being removed. audit_log is
  // append-only, so its own deletes are refused with a warning by design.
  await admin.client.unsafe(
    `SET session_replication_role = 'replica';
     DELETE FROM audit_log WHERE org_id IN ('${SSO_ORG}', '${OPEN_ORG}');
     DELETE FROM user_organization_role WHERE org_id IN ('${SSO_ORG}', '${OPEN_ORG}');
     DELETE FROM sso_config WHERE org_id IN ('${SSO_ORG}', '${OPEN_ORG}');
     DELETE FROM "user" WHERE email LIKE '%-${suffix}@example.com';
     DELETE FROM organization WHERE id IN ('${SSO_ORG}', '${OPEN_ORG}');
     SET session_replication_role = 'origin';`,
  );
  await admin.client.end({ timeout: 5 });
});

describe("lookupUserForReset under the runtime role", () => {
  it("finds an ordinary account and reports it resettable", async () => {
    // This covers the SECURITY DEFINER user lookup. It does NOT prove the
    // other two reads carry context: a reviewer broke each of the roles read
    // and the sso_config read in turn and this test stayed green, because an
    // empty roles list and an empty sso_config both produce
    // `ssoEnforced: false`, which is what the happy path expects anyway. The
    // next two tests are what pin those.
    const found = await lookupUserForReset(plainUser);

    expect(found).not.toBeNull();
    expect(found?.email).toBe(plainUser);
    expect(found?.isActive).toBe(true);
    expect(found?.ssoEnforced).toBe(false);
  });

  it("reads the roles under context, so isAdmin is not silently false", async () => {
    // The roles read is the one #SEC-AUTH-BOOTSTRAP broke, and losing it here
    // is invisible through `ssoEnforced` — an empty roles list yields the same
    // false the happy path wants. `isAdmin` is the observable that only a
    // successful roles read can produce, so it is what makes that read
    // load-bearing in this suite.
    const found = await lookupUserForReset(adminUser);

    expect(found).not.toBeNull();
    expect(found?.isAdmin).toBe(true);
  });

  it("marks an account in an SSO-enforced org as SSO-enforced", async () => {
    // The read this depends on is the one that was broken in
    // checkSsoEnforcement. If the per-org context is lost, this comes back
    // false and the route mails a reset link to an account that must use SSO.
    const found = await lookupUserForReset(ssoUser);

    expect(found).not.toBeNull();
    expect(found?.ssoEnforced).toBe(true);
  });

  it("reports an inactive account as inactive rather than absent", async () => {
    const found = await lookupUserForReset(inactiveUser);

    expect(found).not.toBeNull();
    expect(found?.isActive).toBe(false);
  });

  it("returns null for an address with no account", async () => {
    await expect(
      lookupUserForReset(`nobody-${suffix}@example.com`),
    ).resolves.toBeNull();
  });

  it("normalises the address the way the token table does", async () => {
    // The caller passes whatever was typed into the form. If this did not
    // normalise, a capitalised or padded address would look like no account
    // and the reset would silently do nothing.
    for (const variant of [
      plainUser.toUpperCase(),
      `  ${plainUser}  `,
      plainUser.replace("plain", "PLAIN"),
    ]) {
      const found = await lookupUserForReset(variant);

      expect(found?.email, variant).toBe(plainUser);
    }
  });
});
