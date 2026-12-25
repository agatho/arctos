import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, createAppDb, requireRow, requireAt } from "../helpers";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-086] `includeDescendants` in the audit log.
 *
 * Finding (WP2/S01-26, status "partial"): the route
 * `apps/web/src/app/api/v1/audit-log/route.ts` determined its set of orgs
 * with a recursive CTE over `organization`. Under `grc_app` it could never
 * get beyond its own row, because `org_isolation_select` shows exactly one
 * row — so the parameter could produce a 403, required a role check and
 * then changed nothing.
 *
 * In the meantime migration 0440 (E2E triage C-04, for the organisation
 * switcher) has added a second, permissive SELECT policy that allows, among
 * other things, `id IN (SELECT app_current_org_scope())`. As a result the
 * CTE WORKS today by accident — but it depends on a policy that exists for
 * an entirely different reason. Measured: with the policy in its current
 * form the CTE returns 3 orgs, with its form reduced to membership 1, while
 * `app_current_org_scope()` returns 3 in both cases.
 *
 * The route now uses `app_current_org_scope()` — that is, EXACTLY the set
 * that the SELECT policy of `audit_log` also evaluates. Route and database
 * therefore no longer compute two truths.
 *
 * This test measures the effect, not the wording: does a parent see its
 * child's audit rows, and does it NOT see those of an unrelated tenant.
 */

const admin = createTestDb();
const app = createAppDb(process.env.APP_DATABASE_URL);
const suffix = Date.now();

let parentId: string;
let childId: string;
let grandchildId: string;
let strangerId: string;

async function mkOrg(name: string, parent?: string): Promise<string> {
  const o = requireRow(
    await admin.client<{ id: string }[]>`
    INSERT INTO organization (name, parent_org_id)
    VALUES (${`${name} ${suffix}`}, ${parent ?? null}) RETURNING id`,
    "o",
  );
  return o.id;
}

async function mkAuditRow(orgId: string) {
  // `entity_id` is a uuid — the org itself is a permissible, unique value
  // and makes the row attributable.
  await admin.client`
    INSERT INTO audit_log (org_id, entity_type, entity_id, action)
    VALUES (${orgId}, 'op086_probe', ${orgId}, 'create')`;
}

beforeAll(async () => {
  parentId = await mkOrg("OP086 Konzern");
  childId = await mkOrg("OP086 Tochter", parentId);
  grandchildId = await mkOrg("OP086 Enkel", childId);
  strangerId = await mkOrg("OP086 Fremdmandant");

  await mkAuditRow(parentId);
  await mkAuditRow(childId);
  await mkAuditRow(grandchildId);
  await mkAuditRow(strangerId);
});

afterAll(async () => {
  await admin.client.unsafe(`SET session_replication_role = 'replica'`);
  const ids = [parentId, childId, grandchildId, strangerId]
    .map((i) => `'${i}'`)
    .join(",");
  await admin.client.unsafe(`DELETE FROM audit_log WHERE org_id IN (${ids})`);
  await admin.client.unsafe(`DELETE FROM organization WHERE id IN (${ids})`);
  await admin.client.unsafe(`SET session_replication_role = 'origin'`);
  await admin.client.end({ timeout: 5 });
  await app.client.end({ timeout: 5 });
});

async function scopeAs(orgId: string): Promise<string[]> {
  await app.client`SELECT set_config('app.current_org_id', ${orgId}, false)`;
  const rows = await app.client<{ id: string }[]>`
    SELECT id FROM public.app_current_org_scope() AS id`;
  return rows.map((r) => r.id).sort();
}

describe("OP-086 — descendant view in the audit log", () => {
  it("app_current_org_scope() returns the own org PLUS all descendants", async () => {
    expect(await scopeAs(parentId)).toEqual(
      [parentId, childId, grandchildId].sort(),
    );
    // Bottom-up it does NOT apply — a subsidiary does not see its parent.
    expect(await scopeAs(childId)).toEqual([childId, grandchildId].sort());
    expect(await scopeAs(strangerId)).toEqual([strangerId]);
  });

  it("the set the route builds is the set audit_log exposes", async () => {
    // Exactly the route's query, against exactly the policy of audit_log.
    await app.client`SELECT set_config('app.current_org_id', ${parentId}, false)`;
    const rows = await app.client<{ org_id: string }[]>`
      SELECT DISTINCT org_id FROM audit_log
       WHERE entity_type = 'op086_probe'
         AND org_id IN (SELECT id FROM public.app_current_org_scope() AS id)`;
    expect(rows.map((r) => r.org_id).sort()).toEqual(
      [parentId, childId, grandchildId].sort(),
    );
  });

  it("an unrelated tenant stays invisible — even with includeDescendants", async () => {
    await app.client`SELECT set_config('app.current_org_id', ${parentId}, false)`;
    const rows = await app.client`
      SELECT 1 FROM audit_log WHERE org_id = ${strangerId}`;
    expect(rows.length).toBe(0);
  });

  it("and conversely: the foreign tenant does not see the group rows", async () => {
    await app.client`SELECT set_config('app.current_org_id', ${strangerId}, false)`;
    const rows = await app.client<{ n: number }[]>`
      SELECT count(*)::int AS n FROM audit_log
       WHERE entity_type = 'op086_probe'`;
    expect(requireAt(rows, 0, "rows").n).toBe(1); // only its own
  });
});
