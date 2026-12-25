import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createAppDb, createTestDb, requireAt } from "../helpers";

/**
 * [ARCTOS-FULL-2026-08-31 / Wave 4c · OP-089] The two usage views must not
 * be materialised across tenants (migration 0478).
 *
 * ---------------------------------------------------------------------------
 * What is checked here and why it is a gate
 * ---------------------------------------------------------------------------
 * Migration 0393 revoked read access to `copilot_usage_stats` and
 * `evidence_review_summary`, because a materialized view has no
 * `security_invoker`. That closed the read path, but the materialisation
 * remained: the figures of all tenants still lay in ONE relation. Measured on
 * 2026-09-03 on the state before 0478, as `grc_app` with Org A's context:
 *
 *     base table copilot_conversation       | 1 row    | 1 tenant
 *     MATERIALIZED VIEW copilot_usage_stats | 2 rows   | 2 tenants
 *
 * The first test is therefore the real one: it does not check the two known
 * objects but the CLASS — there must be no materialized view at all in
 * `public`. A check on the two names would be green on the day someone
 * creates a third.
 *
 * The remaining tests prove that the replacement holds: `security_invoker` on
 * the object, and — the only statement that really counts — each tenant sees
 * exactly its own aggregation, and without a context nothing at all.
 *
 * Prerequisites as for the rest of the RLS system test: DATABASE_URL points
 * at a migrated database, and the role `grc_app` exists.
 */

const admin = createTestDb();
const app = createAppDb();

const ORG_A = "a0890000-0000-4000-8000-000000000001";
const ORG_B = "a0890000-0000-4000-8000-000000000002";
const USER = "a0890000-0000-4000-8000-0000000000a1";

const VIEWS = ["copilot_usage_stats", "evidence_review_summary"] as const;

async function setOrg(orgId: string) {
  await app.client`SELECT set_config('app.current_org_id', ${orgId}, false),
                          set_config('app.current_user_id', ${USER}, false)`;
}

async function cleanup() {
  await admin.client`DELETE FROM evidence_review_gap
                      WHERE job_id IN (SELECT id FROM evidence_review_job
                                        WHERE org_id IN (${ORG_A}, ${ORG_B}))`;
  await admin.client`DELETE FROM evidence_review_job WHERE org_id IN (${ORG_A}, ${ORG_B})`;
  await admin.client`DELETE FROM copilot_feedback WHERE org_id IN (${ORG_A}, ${ORG_B})`;
  await admin.client`DELETE FROM copilot_message WHERE org_id IN (${ORG_A}, ${ORG_B})`;
  await admin.client`DELETE FROM copilot_conversation WHERE org_id IN (${ORG_A}, ${ORG_B})`;
}

beforeAll(async () => {
  await cleanup();
  // Two organisations and one user. `ON CONFLICT DO NOTHING`, so that an
  // aborted earlier run does not let the test die on its precondition —
  // exactly this failure mode (OP-109) has already once in this audit made a
  // test look green that checked nothing.
  await admin.client`
    INSERT INTO organization (id, name, type, country)
    VALUES (${ORG_A}, 'OP-089 Org A', 'holding', 'DE'),
           (${ORG_B}, 'OP-089 Org B', 'holding', 'DE')
    ON CONFLICT (id) DO NOTHING`;
  await admin.client`
    INSERT INTO "user" (id, email, name)
    VALUES (${USER}, 'op089@arctos.test', 'OP-089')
    ON CONFLICT (id) DO NOTHING`;

  // Org A: one conversation with 100 tokens; Org B: one with 900. The figures
  // differ so that a leak is recognisable not only by the row count but also
  // by the value.
  await admin.client`
    INSERT INTO copilot_conversation
      (org_id, user_id, title, message_count, total_tokens_used, last_message_at)
    VALUES (${ORG_A}, ${USER}, 'OP-089 A', 3, 100, now()),
           (${ORG_B}, ${USER}, 'OP-089 B', 5, 900, now())`;
  await admin.client`
    INSERT INTO evidence_review_job
      (org_id, name, scope, status, total_artifacts, compliant_artifacts,
       non_compliant_artifacts, gaps_identified, created_by)
    VALUES (${ORG_A}, 'OP-089 A', 'a', 'completed', 10, 8, 2, 2, ${USER}),
           (${ORG_B}, 'OP-089 B', 'b', 'completed', 20, 15, 5, 5, ${USER})`;
});

afterAll(async () => {
  await cleanup();
  await admin.client.end();
  await app.client.end();
});

describe("OP-089 — no cross-tenant materialisation", () => {
  it("the public schema contains not a single materialized view", async () => {
    const rows = await admin.client<{ relname: string }[]>`
      SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'm'
       ORDER BY c.relname`;
    // A materialized view is filled under its owner on REFRESH and cannot
    // carry RLS; every new one would be OP-089 again.
    expect(rows.map((r) => r.relname)).toEqual([]);
  });

  it.each(VIEWS)(
    "%s is an ordinary view with security_invoker = true",
    async (view) => {
      const rows = await admin.client<
        { relkind: string; options: string[] | null }[]
      >`
        SELECT c.relkind::text AS relkind, c.reloptions AS options
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relname = ${view}`;
      expect(rows).toHaveLength(1);
      expect(requireAt(rows, 0, "rows").relkind).toBe("v");
      expect(requireAt(rows, 0, "rows").options ?? []).toContain(
        "security_invoker=true",
      );
    },
  );
});

describe("OP-089 — every organisation sees only its own aggregation", () => {
  it("copilot_usage_stats returns exactly one row with its own figures per context", async () => {
    await setOrg(ORG_A);
    const a = await app.client<{ org_id: string; total_tokens: string }[]>`
      SELECT org_id, total_tokens FROM copilot_usage_stats`;
    expect(a).toHaveLength(1);
    expect(requireAt(a, 0, "a").org_id).toBe(ORG_A);
    expect(Number(requireAt(a, 0, "a").total_tokens)).toBe(100);

    await setOrg(ORG_B);
    const b = await app.client<{ org_id: string; total_tokens: string }[]>`
      SELECT org_id, total_tokens FROM copilot_usage_stats`;
    expect(b).toHaveLength(1);
    expect(requireAt(b, 0, "b").org_id).toBe(ORG_B);
    expect(Number(requireAt(b, 0, "b").total_tokens)).toBe(900);
  });

  it("evidence_review_summary returns exactly one row with its own figures per context", async () => {
    await setOrg(ORG_A);
    const a = await app.client<
      { org_id: string; total_artifacts_reviewed: string }[]
    >`SELECT org_id, total_artifacts_reviewed FROM evidence_review_summary`;
    expect(a).toHaveLength(1);
    expect(requireAt(a, 0, "a").org_id).toBe(ORG_A);
    expect(Number(requireAt(a, 0, "a").total_artifacts_reviewed)).toBe(10);

    await setOrg(ORG_B);
    const b = await app.client<
      { org_id: string; total_artifacts_reviewed: string }[]
    >`SELECT org_id, total_artifacts_reviewed FROM evidence_review_summary`;
    expect(b).toHaveLength(1);
    expect(requireAt(b, 0, "b").org_id).toBe(ORG_B);
    expect(Number(requireAt(b, 0, "b").total_artifacts_reviewed)).toBe(20);
  });

  it("the owner sees both organisations — otherwise the test above would be worthless", async () => {
    // Cross-check of the precondition: the data of BOTH organisations is
    // really present. Without it, "one row per context" would also be
    // satisfied if simply nothing had been loaded.
    const rows = await admin.client<{ org_id: string }[]>`
      SELECT org_id FROM copilot_usage_stats
       WHERE org_id IN (${ORG_A}, ${ORG_B}) ORDER BY org_id`;
    expect(rows.map((r) => r.org_id)).toEqual([ORG_A, ORG_B]);
  });

  it.each(VIEWS)("%s returns no row without an org context", async (view) => {
    await app.client`SELECT set_config('app.current_org_id', '', false)`;
    const rows = await app.client.unsafe(
      `SELECT count(*)::int AS n FROM ${view}`,
    );
    expect(requireAt(rows as unknown as { n: number }[], 0, view).n).toBe(0);
  });
});
