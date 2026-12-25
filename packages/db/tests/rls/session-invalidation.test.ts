import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, createAppDb, requireRow } from "../helpers";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-085] Session invalidation on role revocation.
 *
 * Finding (WP2/S01-22, handed over to WP3): "after a membership is revoked
 * the JWT keeps the role until the next refresh, and RLS only knows the
 * GUC, not the membership."
 *
 * Migration 0457 introduces `user.sessions_valid_from` — one epoch per
 * user — and the capsule `auth_invalidate_user_sessions(user, actor)`.
 * `apps/web/src/auth.ts` compares it with `token.iat` in the `session`
 * callback.
 *
 * What this test measures is the DATABASE HALF: that the epoch is set, that
 * it jumps forward, and — the part that would make a plain UPDATE solution
 * fail — that it can still be set even when the affected user has JUST had
 * their last membership revoked. And that an administrator cannot set it
 * across the tenant boundary.
 *
 * The JWT half (iat comparison) lives in `apps/web/src/auth.ts` and is
 * deliberately not replicated here: a replica of the callback logic would
 * only check itself.
 */

const admin = createTestDb();
const app = createAppDb(process.env.APP_DATABASE_URL);
const suffix = Date.now();

let orgAId: string;
let orgBId: string;
let adminAId: string; // Administrator in Org A
let victimId: string; // user in Org A whose role is revoked
let strangerId: string; // user exclusively in Org B
let victimRoleId: string;

beforeAll(async () => {
  const oA = requireRow(
    await admin.client<{ id: string }[]>`
    INSERT INTO organization (name) VALUES (${`OP085 A ${suffix}`}) RETURNING id`,
    "oA",
  );
  const oB = requireRow(
    await admin.client<{ id: string }[]>`
    INSERT INTO organization (name) VALUES (${`OP085 B ${suffix}`}) RETURNING id`,
    "oB",
  );
  orgAId = oA.id;
  orgBId = oB.id;

  const mkUser = async (label: string) => {
    const u = requireRow(
      await admin.client<{ id: string }[]>`
      INSERT INTO "user" (email, name, is_active)
      VALUES (${`op085.${label}.${suffix}@example.test`}, ${`OP085 ${label}`}, true)
      RETURNING id`,
      "u",
    );
    return u.id;
  };
  adminAId = await mkUser("admin");
  victimId = await mkUser("victim");
  strangerId = await mkUser("stranger");

  await admin.client`
    INSERT INTO user_organization_role (user_id, org_id, role)
    VALUES (${adminAId}, ${orgAId}, 'admin')`;
  const vr = requireRow(
    await admin.client<{ id: string }[]>`
    INSERT INTO user_organization_role (user_id, org_id, role)
    VALUES (${victimId}, ${orgAId}, 'process_owner') RETURNING id`,
    "vr",
  );
  victimRoleId = vr.id;
  await admin.client`
    INSERT INTO user_organization_role (user_id, org_id, role)
    VALUES (${strangerId}, ${orgBId}, 'admin')`;
});

afterAll(async () => {
  await admin.client.unsafe(`SET session_replication_role = 'replica'`);
  await admin.client.unsafe(
    `DELETE FROM user_organization_role WHERE user_id IN ('${adminAId}', '${victimId}', '${strangerId}')`,
  );
  await admin.client.unsafe(
    `DELETE FROM audit_log WHERE org_id IN ('${orgAId}', '${orgBId}')`,
  );
  await admin.client.unsafe(
    `DELETE FROM access_log WHERE org_id IN ('${orgAId}', '${orgBId}')`,
  );
  await admin.client.unsafe(
    `DELETE FROM "user" WHERE id IN ('${adminAId}', '${victimId}', '${strangerId}')`,
  );
  await admin.client.unsafe(
    `DELETE FROM organization WHERE id IN ('${orgAId}', '${orgBId}')`,
  );
  await admin.client.unsafe(`SET session_replication_role = 'origin'`);
  await admin.client.end({ timeout: 5 });
  await app.client.end({ timeout: 5 });
});

async function epochOf(userId: string): Promise<Date | null> {
  const row = requireRow(
    await admin.client<{ v: string | Date | null }[]>`
    SELECT sessions_valid_from AS v FROM "user" WHERE id = ${userId}`,
    "row",
  );
  if (!row?.v) return null;
  return row.v instanceof Date ? row.v : new Date(row.v);
}

describe("OP-085 — Sitzungs-Epoche", () => {
  it("is empty at the start — a fresh sign-in is not ended without cause", async () => {
    expect(await epochOf(victimId)).toBeNull();
  });

  it("an administrator of the same org can end the session", async () => {
    await app.client`SELECT set_config('app.current_org_id', ${orgAId}, false),
                            set_config('app.current_user_id', ${adminAId}, false)`;
    const before = Date.now();
    await app.client`
      SELECT public.auth_invalidate_user_sessions(${victimId}::uuid, ${adminAId}::uuid)`;
    const epoch = await epochOf(victimId);
    expect(epoch).not.toBeNull();
    // No future value and no value from the past: now().
    expect(epoch!.getTime()).toBeGreaterThanOrEqual(before - 5_000);
    expect(epoch!.getTime()).toBeLessThanOrEqual(Date.now() + 5_000);
  });

  it("CORE CASE: it can still be set even AFTER the last role is revoked", async () => {
    // Exactly here an UPDATE from within the route would have failed:
    // `user_tenant_update` only grants the administrator another user's row
    // via the membership, and that is now gone. The route's order (revoke
    // first, then invalidate) is the correct one in business terms — so the
    // fix has to be able to cope with it.
    await admin.client`
      UPDATE user_organization_role SET deleted_at = now() WHERE id = ${victimRoleId}`;

    await app.client`SELECT set_config('app.current_org_id', ${orgAId}, false),
                            set_config('app.current_user_id', ${adminAId}, false)`;

    // OBSERVATION, measured and deliberately NOT phrased as an expectation:
    // a direct UPDATE here TODAY still hits a row, because the membership
    // predicate of the `user` policy (0392, unchanged by 0456) does not
    // filter `user_organization_role.deleted_at`:
    //
    //   EXISTS (SELECT 1 FROM user_organization_role r
    //            WHERE r.user_id = "user".id AND r.org_id = <org-GUC>)
    //
    // An ended membership therefore keeps the user visible AND modifiable
    // for the org. For SELECT that is defensible (the org must be able to
    // resolve the names of former actors in its audit entries); for UPDATE
    // it is questionable. That is a separate decision with consequences for
    // the UI and does not belong in this wave — it is recorded in the log as
    // a hand-over.
    //
    // What matters for OP-085: the capsule does NOT depend on this
    // relaxation. If the predicate is tightened later, it remains correct.
    const previous = await epochOf(victimId);
    await new Promise((r) => setTimeout(r, 25));
    await app.client`
      SELECT public.auth_invalidate_user_sessions(${victimId}::uuid, ${adminAId}::uuid)`;
    const now = await epochOf(victimId);
    expect(now!.getTime()).toBeGreaterThan(previous!.getTime());
  });

  it("it does NOT work across the tenant boundary", async () => {
    await app.client`SELECT set_config('app.current_org_id', ${orgBId}, false),
                            set_config('app.current_user_id', ${strangerId}, false)`;
    await expect(
      app.client`SELECT public.auth_invalidate_user_sessions(${victimId}::uuid, ${strangerId}::uuid)`,
    ).rejects.toThrow(/keine gemeinsame Organisation/);
  });

  it("anyone may end their own session (password change, 'sign out everywhere')", async () => {
    await app.client`SELECT set_config('app.current_org_id', ${orgBId}, false),
                            set_config('app.current_user_id', ${strangerId}, false)`;
    await app.client`
      SELECT public.auth_invalidate_user_sessions(${strangerId}::uuid, ${strangerId}::uuid)`;
    expect(await epochOf(strangerId)).not.toBeNull();
  });

  it("the capsule is revoked from PUBLIC and granted only to grc_app (S01-13)", async () => {
    const row = requireRow(
      await admin.client<{ acl: string }[]>`
      SELECT coalesce(array_to_string(p.proacl, ','), '') AS acl
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = 'auth_invalidate_user_sessions'`,
      "row",
    );
    expect(row.acl).not.toMatch(/(^|,)=X\//);
    expect(row.acl).toMatch(/grc_app=X\//);
  });
});
