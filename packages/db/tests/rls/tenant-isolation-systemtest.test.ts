import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { createTestDb, createAppDb, requireRow } from "../helpers";
import { runRlsAudit, TENANT_TABLE_RLS_EXCEPTIONS } from "../../src/rls-audit";

/**
 * ===========================================================================
 * [ARCTOS-FULL-2026-08-31 / WP2] RLS system test — acceptance criterion
 * ===========================================================================
 *
 * Proves for EVERY tenant-scoped object — tables with `org_id`, views,
 * materialized views, child tables WITHOUT their own `org_id` and the three
 * log tables — that cross-tenant reading AND writing as role `grc_app` is
 * forbidden, against a real database with data in two orgs.
 *
 * Why this test exists (S01-16)
 * -----------------------------
 * The existing `rls-coverage-systemtest.test.ts` checked exactly THREE tables
 * live (risk, control, asset), reasoning: "Adding more doesn't improve
 * coverage — if the policy shape is wrong on one, it's wrong on hundreds."
 * Stream S01 disproved that assumption: the policy shape was correct on 443
 * tables, and the leaks lay exclusively where NO policy AT ALL existed
 * (views, child tables, log tables, auth tables) or where the shape deviated
 * (`app.bypass_rls`, `org_id IS NULL`). A test that checks three tables with
 * a correct policy cannot see any of that.
 *
 * Structure
 * ---------
 *  1. `tenant-isolation-seed.sql` creates one row per tenant in every
 *     tenant-scoped object and records the primary keys.
 *  2. As `grc_app` with `app.current_org_id = Org A`, for EVERY one of these
 *     rows it checks that:
 *       - the own row is visible   (otherwise the test would be worthless)
 *       - the foreign row is NOT visible
 *       - UPDATE on the foreign row hits 0 rows
 *       - DELETE on the foreign row hits 0 rows
 *  3. In addition, the targeted negative tests for the finding classes from
 *     S01.
 *
 * Prerequisites: DATABASE_URL points at a migrated database; the role
 * `grc_app` exists with password `grc_app_dev_password` (migration 0399 or
 * deploy/provision-grc-app.sh grant the privileges).
 *
 * On the state BEFORE this remediation the test fails — demonstrated in
 * /work/audit/remediation/WP2.md with the list of leaking objects.
 */

const ORG_A = "aa000000-0000-4000-8000-000000000001";
const ORG_B = "bb000000-0000-4000-8000-000000000002";
const USER_A = "aa000000-0000-4000-8000-0000000000a1";

const SEED_SQL = readFileSync(
  join(__dirname, "tenant-isolation-seed.sql"),
  "utf8",
);
const CLEANUP_SQL = readFileSync(
  join(__dirname, "tenant-isolation-cleanup.sql"),
  "utf8",
);

let admin: ReturnType<typeof createTestDb>;
let app: ReturnType<typeof createAppDb>;
/** table -> { A: id, B: id } for every seeded object */
let seeded: { tbl: string; a: string; b: string }[] = [];
let seedErrors: { tbl: string; err: string }[] = [];

async function setOrgContext(client: postgres.Sql, orgId: string) {
  await client`SELECT set_config('app.current_org_id', ${orgId}, false),
                      set_config('app.current_user_id', ${USER_A}, false)`;
}

describe("WP2 — tenant isolation system test (S01 acceptance)", () => {
  beforeAll(async () => {
    admin = createTestDb();

    // Ensure the role exists. The blanket GRANT runs ONLY when the database
    // has not been privileged yet (pure efficiency — a repeated GRANT would
    // be harmless too, just pointless on an already provisioned database).
    //
    // This comment used to claim the skip window also prevented re-running
    // the REVOKEs from migration 0399 / deploy/provision-grc-app.sh, on the
    // grounds that doing so would "undo the targeted REVOKEs". That was
    // backwards: a REVOKE is idempotent and can only narrow a privilege,
    // never widen one. The GRANT ON ALL TABLES is the single statement here
    // that opens anything — and it ran unchecked across the three Auth.js
    // adapter tables on every fresh role creation (every migrations-only
    // test database, the very instance the branch below creates the role
    // on), because "ALL TABLES" includes them.
    // `tests/rls/authjs-adapter-tables.test.ts` asserts the exact opposite
    // (deny-all for `grc_app`), so depending on which of the two files ran
    // first, the other saw either the fresh role ("role grc_app does not
    // exist") or the just-opened Auth.js tables ("grc_app holds a
    // privilege"). The gap hit this file too: the test further down
    // ("session, account and verification_token are unreachable") expects
    // "permission denied", and the REVOKE missing here made it fail
    // whenever the role was created fresh in this beforeAll — independently
    // of any other test file.
    //
    // The block is now complete AND idempotent: it establishes what it needs
    // in order to pass, instead of relying on a neighbouring file or on
    // provisioning having been done beforehand.
    await admin.client.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      ALTER ROLE grc_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      GRANT USAGE ON SCHEMA public TO grc_app;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO grc_app;
      DO $$ BEGIN
        IF NOT has_table_privilege('grc_app', 'public.risk', 'SELECT') THEN
          GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO grc_app;
        END IF;
      END $$;
      -- Unconditional, regardless of the branch above: the three Auth.js
      -- adapter tables stay deny-all for grc_app (migration 0399 /
      -- deploy/provision-grc-app.sh). REVOKE is idempotent — safe to run
      -- every time, on every kind of ambient database state.
      DO $$ DECLARE t text; BEGIN
        FOREACH t IN ARRAY ARRAY['session', 'account', 'verification_token'] LOOP
          IF to_regclass('public.' || t) IS NOT NULL THEN
            EXECUTE format('REVOKE ALL ON public.%I FROM grc_app', t);
          END IF;
        END LOOP;
      END $$;
      -- Generic deny-all rule: RLS + FORCE + zero policies means no grant.
      DO $$ DECLARE r record; BEGIN
        FOR r IN SELECT c.relname FROM pg_class c
                   JOIN pg_namespace n ON n.oid = c.relnamespace
                  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
                    AND c.relrowsecurity AND c.relforcerowsecurity
                    AND NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)
        LOOP
          EXECUTE format('REVOKE ALL ON public.%I FROM grc_app', r.relname);
        END LOOP;
      END $$;
      -- Functions grc_app needs EXECUTE on, either called directly by this
      -- suite (app_current_org_scope, tombstone_audit_entry) or invoked
      -- inside a live RLS policy's USING/WITH CHECK expression
      -- (auth_user_is_org_member, auth_is_platform_admin — without EXECUTE
      -- on these, every policy that calls them fails closed with
      -- "permission denied", not merely "0 rows"). Several migrations
      -- (0396, 0398, 0440, 0457, ...) grant EXECUTE on functions like these
      -- only IF EXISTS (role grc_app) AT MIGRATION TIME — on a database
      -- migrated before the role existed (every migrations-only test
      -- database, including the one the branch above just created the role
      -- on), that conditional grant is silently skipped and never applied
      -- later. Re-apply it here, idempotently (to_regprocedure returns NULL
      -- instead of erroring if a signature ever changes), so this suite does
      -- not depend on migration/role ordering it does not control.
      DO $$ DECLARE sig text; BEGIN
        FOREACH sig IN ARRAY ARRAY[
          'public.app_current_org_scope()',
          'public.tombstone_audit_entry(uuid, text)',
          'public.auth_user_is_org_member(uuid, uuid)',
          'public.auth_is_platform_admin(uuid)'
        ] LOOP
          IF to_regprocedure(sig) IS NOT NULL THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO grc_app', sig);
          END IF;
        END LOOP;
      END $$;
    `);

    await admin.client.unsafe(CLEANUP_SQL);
    await admin.client.unsafe(SEED_SQL);

    const rows = await admin.client.unsafe<
      { tbl: string; a: string; b: string }[]
    >(`
      SELECT a.tbl, a.id::text AS a, b.id::text AS b
        FROM _wp2_seed_ids a
        JOIN _wp2_seed_ids b ON b.tbl = a.tbl AND b.org = 'B'
       WHERE a.org = 'A' AND a.id IS NOT NULL AND b.id IS NOT NULL
       ORDER BY a.tbl
    `);
    seeded = rows.map((r) => ({ tbl: r.tbl, a: r.a, b: r.b }));

    seedErrors = await admin.client.unsafe<{ tbl: string; err: string }[]>(
      `SELECT DISTINCT tbl, err FROM _wp2_seed_errors ORDER BY tbl`,
    );

    app = createAppDb();
    await setOrgContext(app.client, ORG_A);
  }, 300_000);

  afterAll(async () => {
    try {
      await app?.client.end({ timeout: 5 });
    } catch {
      /* ignore */
    }
    try {
      await admin.client.unsafe(CLEANUP_SQL);
    } finally {
      await admin.client.end({ timeout: 5 });
    }
  }, 180_000);

  // ── 0. The test itself must be meaningful ───────────────────────────────
  it("runs as a role that can neither bypass RLS nor own the tables", async () => {
    const row = requireRow(
      await app.client.unsafe<
        { rolname: string; rolsuper: boolean; rolbypassrls: boolean }[]
      >(`SELECT rolname, rolsuper, rolbypassrls
         FROM pg_roles WHERE rolname = current_user`),
      "row",
    );
    expect(row.rolname).toBe("grc_app");
    expect(row.rolsuper).toBe(false);
    expect(row.rolbypassrls).toBe(false);
  });

  it("seeded both tenants into a meaningful number of objects", () => {
    // 500+ objects is the measured state after WP1. Significantly fewer means
    // the seed has failed and the isolation check below is worthless.
    expect(seeded.length).toBeGreaterThan(450);
    // The object classes in which S01 actually demonstrated leaks MUST be
    // included — otherwise the test once again only checks the easy cases.
    const names = new Set(seeded.map((s) => s.tbl));
    for (const required of [
      "audit_log", // S01-06
      "access_log", // S01-06
      "audit_anchor", // S01-06
      "user", // S01-04
      "bowtie_path", // S01-01
      "approval_decision", // S01-03
      "role_permission", // S01-03
      "wb_anonymous_mailbox", // S01-03
      "esg_materiality_vote", // S01-03 (grandchild table)
      "questionnaire_question", // S01-03 (grandchild table)
      "regulatory_source", // S01-07
      "risk", // S01-02
      "organization", // S01-02
      "grc_budget", // S01-08 (base table of v_budget_usage)
      // [ARCTOS-FULL-2026-08-31 · OP-088] The five tables that WP2 §2 (end)
      // explicitly listed as "not checked by row probe". By name, not as a
      // number: a number allows one table to be swapped for another without
      // anything turning red — and that is exactly what happened between WP2
      // and today (see UMSETZUNG-WELLE-4A.md §4).
      "asset_classification_override", // CHECK length(reason) >= 20
      "control_embedding", // vector(1536) NOT NULL
      "retention_binding", // value list without ::text cast
      "wb_case_evidence", // cross-column CHECK
      "audit_anchor_seal", // UNIQUE … NULLS NOT DISTINCT
      "notification_preference", // was already reachable again before OP-088
    ]) {
      expect(names, `seed must cover ${required}`).toContain(required);
    }
  });

  it("no object is left unseeded — the list must be EMPTY, not short", () => {
    // [ARCTOS-FULL-2026-08-31 · OP-088] This used to say `toBeLessThan(20)`,
    // with the list next to it as a `console.warn`. Vitest does not show the
    // output of a green test — so the five unchecked tables were visible
    // nowhere except in the report, and the report did not grow along with
    // it: measured on 2026-09-03 they were a different five from the ones
    // named there. A budget of 20 that is never used up is not a limit but
    // an invitation.
    //
    // The assertion is now "none". Anyone who genuinely cannot fill a table
    // generically enters it here with a reason — and must say how the
    // tenant separation of that table is proven otherwise.
    const ACCEPTED_UNSEEDABLE: Record<string, string> = {
      // [OP-277] email_delivery_reason_ck (migration 0481) ties two columns
      // together: (status IN ('skipped','failed')) = (failure_reason IS NOT
      // NULL). The generic seeder fills any nullable column referenced by a
      // CHECK constraint with a non-null value (so a NULLS-NOT-DISTINCT
      // unique index does not collide across the two tenant rows) without
      // coordinating it against a sibling column — it leaves `status` at its
      // default ('queued') while forcing `failure_reason` non-null, which
      // this specific cross-column constraint rejects. email_delivery's
      // cross-tenant isolation is proven directly and explicitly instead, in
      // tests/rls/email-delivery-isolation.test.ts.
      email_delivery:
        'new row for relation "email_delivery" violates check constraint "email_delivery_reason_ck"',
    };
    const unexpected = seedErrors.filter((e) => !ACCEPTED_UNSEEDABLE[e.tbl]);
    expect(
      unexpected.map((e) => `${e.tbl}: ${e.err}`),
      "unseedable objects are not checked by row probe",
    ).toEqual([]);
    // An entry that no longer applies is an error too: an exception list
    // that does not have to shrink is no exception list.
    const stale = Object.keys(ACCEPTED_UNSEEDABLE).filter(
      (t) => !seedErrors.some((e) => e.tbl === t),
    );
    expect(stale, "stale entries in ACCEPTED_UNSEEDABLE").toEqual([]);
  });

  // #WP8-S07-09 — objects whose read policy requires a ROLE in addition to
  // the tenant boundary. This connection does not set
  // `app.current_user_role`, so it rightly does not see its own row. That is
  // not vacuous isolation but a stricter condition than the one this test
  // checks: under ADR-011 rev.2 §82-83 `whistleblowing_audit_log` is
  // readable exclusively by `whistleblowing_officer` and `ombudsperson`
  // (HinSchG §8). Before the WP8 remediation `admin` was listed there as
  // well, and the table had no `org_id` at all — it was therefore not
  // seedable and never appeared in this test. Its tenant boundary is
  // checked in packages/db/tests/integration/gdpr-privacy.test.ts.
  const ROLE_GATED_TABLES = new Set(["whistleblowing_audit_log"]);

  // ── 1. The core: cross-tenant reading and writing across ALL objects ────
  it("denies cross-tenant SELECT on every seeded object", async () => {
    const leaks: string[] = [];
    const blind: string[] = [];
    for (const s of seeded) {
      let own: { n: number };
      let foreign: { n: number };
      try {
        own = requireRow(
          await app.client.unsafe<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM public."${s.tbl}" WHERE id::text = $1`,
            [s.a],
          ),
          `${s.tbl}: eigener Datensatz`,
        );
        foreign = requireRow(
          await app.client.unsafe<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM public."${s.tbl}" WHERE id::text = $1`,
            [s.b],
          ),
          `${s.tbl}: fremder Datensatz`,
        );
      } catch (err) {
        // "permission denied" is the hardest form of "forbidden" — that counts
        // as passed (the Auth.js token tables are secured this way).
        if (/permission denied/i.test(String(err))) continue;
        throw err;
      }
      if (foreign.n > 0) leaks.push(`${s.tbl}: foreign row visible`);
      // The own row MUST be visible — otherwise "0 foreign rows" is merely an
      // artefact of a deny-all policy and proves nothing.
      if (own.n === 0 && !ROLE_GATED_TABLES.has(s.tbl)) blind.push(s.tbl);
    }
    expect(leaks, `cross-tenant READ leaks:\n${leaks.join("\n")}`).toEqual([]);
    // Deny-all is intended for the Auth.js token tables; but they are not
    // readable for grc_app at all and therefore never in the seed result.
    expect(
      blind,
      `objects where even the OWN row is invisible — the isolation check ` +
        `above is vacuous for these:\n${blind.join("\n")}`,
    ).toEqual([]);
  }, 300_000);

  it("denies cross-tenant UPDATE and DELETE on every seeded object", async () => {
    const writeLeaks: string[] = [];
    for (const s of seeded) {
      await app.client.unsafe("BEGIN");
      try {
        const upd = await app.client.unsafe(
          `UPDATE public."${s.tbl}" SET id = id WHERE id::text = $1`,
          [s.b],
        );
        if (upd.count > 0) writeLeaks.push(`${s.tbl}: UPDATE ${upd.count}`);
        const del = await app.client.unsafe(
          `DELETE FROM public."${s.tbl}" WHERE id::text = $1`,
          [s.b],
        );
        if (del.count > 0) writeLeaks.push(`${s.tbl}: DELETE ${del.count}`);
      } catch {
        // A hard error (append-only RULE, guard trigger, missing privilege)
        // is "forbidden" too — that is the desired outcome.
      } finally {
        await app.client.unsafe("ROLLBACK");
      }
    }
    expect(
      writeLeaks,
      `cross-tenant WRITE leaks:\n${writeLeaks.join("\n")}`,
    ).toEqual([]);
  }, 300_000);

  // ── 2. Views and materialized views (S01-08) ────────────────────────────
  it("denies cross-tenant reads through views", async () => {
    const views = await admin.client.unsafe<{ relname: string }[]>(`
      SELECT c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'v'
         AND EXISTS (SELECT 1 FROM information_schema.columns col
                      WHERE col.table_schema = 'public'
                        AND col.table_name = c.relname
                        AND col.column_name = 'org_id')
       ORDER BY c.relname
    `);
    expect(views.length).toBeGreaterThan(0);
    const leaks: string[] = [];
    for (const v of views) {
      const row = requireRow(
        await app.client.unsafe<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM public."${v.relname}" WHERE org_id = $1`,
          [ORG_B],
        ),
        "row",
      );
      if (row.n > 0) leaks.push(`${v.relname}: ${row.n} foreign rows`);
    }
    expect(leaks, `view leaks:\n${leaks.join("\n")}`).toEqual([]);
  });

  it("every view is security_invoker", async () => {
    const bad = await admin.client.unsafe<{ relname: string }[]>(`
      SELECT c.relname FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'v'
         AND COALESCE(array_to_string(c.reloptions, ','), '')
             NOT LIKE '%security_invoker=true%'
    `);
    expect(bad.map((b) => b.relname)).toEqual([]);
  });

  // [ARCTOS-FULL-2026-08-31 · OP-089] This used to say `expect(mvs.length)
  // .toBeGreaterThan(0)` — a precondition demanding that a materialized
  // view EXISTS at all. As soon as the last one disappears (migration 0478
  // replaces the two remaining ones with `security_invoker` views), the test
  // died on this line, even though the checked state is the best possible
  // one. That is the same failure mode as OP-109: a test that fails on its
  // precondition says nothing about the matter itself.
  //
  // The statement now reads in the right order: NO materialized view is the
  // target state — it cannot carry RLS and is therefore materialised across
  // tenants. If one does exist after all, the runtime role must not be able
  // to read it. Both halves are a real assertion; the old precondition was
  // not.
  it("materialized views: none present — and a later one would be locked for grc_app", async () => {
    const mvs = await admin.client.unsafe<{ relname: string }[]>(`
      SELECT c.relname FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'm' ORDER BY c.relname
    `);
    expect(mvs.map((m) => m.relname)).toEqual([]);
    for (const mv of mvs) {
      await expect(
        app.client.unsafe(`SELECT 1 FROM public."${mv.relname}" LIMIT 1`),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  // ── 3. The escape hatches (S01-02, S01-07) ──────────────────────────────
  it("SET app.bypass_rls has no effect any more", async () => {
    await app.client.unsafe(`SET app.bypass_rls = 'true'`);
    try {
      for (const tbl of ["risk", "document", "evidence", "organization"]) {
        const col = tbl === "organization" ? "id" : "org_id";
        const row = requireRow(
          await app.client.unsafe<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM public."${tbl}" WHERE ${col} = $1`,
            [ORG_B],
          ),
          "row",
        );
        expect(row.n, `${tbl} leaked under app.bypass_rls`).toBe(0);
      }
      const del = await app.client.unsafe(
        `DELETE FROM public.risk WHERE org_id = $1`,
        [ORG_B],
      );
      expect(del.count).toBe(0);
    } finally {
      await app.client.unsafe(`SET app.bypass_rls = 'false'`);
    }
  });

  it("no policy in the schema references app.bypass_rls", async () => {
    const row = requireRow(
      await admin.client.unsafe<{ n: number }[]>(`
      SELECT count(*)::int AS n FROM pg_policies
       WHERE schemaname = 'public'
         AND (COALESCE(qual, '') LIKE '%app.bypass_rls%'
           OR COALESCE(with_check, '') LIKE '%app.bypass_rls%')
    `),
      "row",
    );
    expect(row.n).toBe(0);
  });

  it("rows with org_id = NULL cannot be written by a tenant", async () => {
    const globalTables = await admin.client.unsafe<{ tablename: string }[]>(`
      SELECT DISTINCT tablename FROM pg_policies
       WHERE schemaname = 'public' AND COALESCE(qual, '') LIKE '%org_id IS NULL%'
       ORDER BY tablename
    `);
    expect(globalTables.length).toBeGreaterThan(0);
    for (const t of globalTables) {
      await app.client.unsafe("BEGIN");
      try {
        // An existing global record must be neither modified nor deleted,
        // and a new one must not be created.
        const upd = await app.client.unsafe(
          `UPDATE public."${t.tablename}" SET id = id WHERE org_id IS NULL`,
        );
        expect(upd.count, `${t.tablename}: global row updatable`).toBe(0);
        const del = await app.client.unsafe(
          `DELETE FROM public."${t.tablename}" WHERE org_id IS NULL`,
        );
        expect(del.count, `${t.tablename}: global row deletable`).toBe(0);
      } catch {
        /* a hard error is "forbidden" too */
      } finally {
        await app.client.unsafe("ROLLBACK");
      }
    }

    // And the concrete proof from evidence/S01_nullorg_probe.txt:
    await app.client.unsafe("BEGIN");
    try {
      await expect(
        app.client.unsafe(
          `INSERT INTO public.regulatory_source
             (org_id, name, source_type, url, jurisdiction)
           VALUES (NULL, 'WP2-GLOBAL-POISON', 'rss', 'http://evil.invalid/f', 'EU')`,
        ),
      ).rejects.toThrow(/row-level security|policy/i);
    } finally {
      await app.client.unsafe("ROLLBACK");
    }
  });

  // ── 4. Core auth tables (S01-04) ────────────────────────────────────────
  it("session, account and verification_token are unreachable", async () => {
    for (const tbl of ["session", "account", "verification_token"]) {
      await expect(
        app.client.unsafe(`SELECT 1 FROM public."${tbl}" LIMIT 1`),
      ).rejects.toThrow(/permission denied/i);
    }
  });

  it("user rows of another tenant are invisible from a tenant context", async () => {
    const foreign = requireRow(
      await app.client.unsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM public."user" WHERE id = $1`,
        ["bb000000-0000-4000-8000-0000000000b1"],
      ),
      "foreign",
    );
    expect(foreign.n).toBe(0);
    const own = requireRow(
      await app.client.unsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM public."user" WHERE id = $1`,
        [USER_A],
      ),
      "own",
    );
    expect(own.n).toBe(1);
  });

  // ── 5. Log tables (S01-06) ──────────────────────────────────────────────
  it("the log tables carry RLS + FORCE and no exception list remains", async () => {
    expect([...TENANT_TABLE_RLS_EXCEPTIONS]).toEqual([]);
    const rows = await admin.client.unsafe<
      { relname: string; rls: boolean; force: boolean; pols: number }[]
    >(`
      SELECT c.relname, c.relrowsecurity AS rls, c.relforcerowsecurity AS force,
             (SELECT count(*)::int FROM pg_policies p
               WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS pols
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public'
         AND c.relname IN ('audit_log', 'access_log', 'audit_anchor')
       ORDER BY c.relname
    `);
    expect(rows.length).toBe(3);
    for (const r of rows) {
      expect(r.rls, `${r.relname}: RLS off`).toBe(true);
      expect(r.force, `${r.relname}: FORCE off`).toBe(true);
      expect(r.pols, `${r.relname}: no policies`).toBeGreaterThan(0);
    }
  });

  it("org-less INSERT into access_log still works (login path, S01-06)", async () => {
    await app.client.unsafe("BEGIN");
    try {
      const res = await app.client.unsafe(
        `INSERT INTO public.access_log (event_type, email_attempted)
         VALUES ('login_failed', 'wp2-probe@example.invalid')`,
      );
      expect(res.count).toBe(1);
    } finally {
      await app.client.unsafe("ROLLBACK");
    }
  });

  it("app_current_org_scope() returns exactly the own org for an unrelated tenant", async () => {
    const rows = await app.client.unsafe<{ id: string }[]>(
      `SELECT public.app_current_org_scope()::text AS id`,
    );
    expect(rows.map((r) => r.id)).toEqual([ORG_A]);
  });

  it("a tenant cannot make a foreign org its descendant", async () => {
    await app.client.unsafe("BEGIN");
    try {
      const res = await app.client.unsafe(
        `UPDATE public.organization SET parent_org_id = $1 WHERE id = $2`,
        [ORG_A, ORG_B],
      );
      expect(res.count).toBe(0);
    } catch {
      /* hard failure is fine too */
    } finally {
      await app.client.unsafe("ROLLBACK");
    }
  });

  // ── 6. SECURITY DEFINER (S01-13) ────────────────────────────────────────
  it("tombstone_audit_entry refuses a foreign tenant's audit entry", async () => {
    const foreignAudit = seeded.find((s) => s.tbl === "audit_log");
    expect(foreignAudit).toBeDefined();
    await expect(
      app.client.unsafe(
        `SELECT public.tombstone_audit_entry($1::uuid, 'wp2')`,
        [foreignAudit!.b],
      ),
    ).rejects.toThrow(/different organization/i);
  });

  it("every SECURITY DEFINER function has a fixed search_path and no PUBLIC EXECUTE", async () => {
    const bad = await admin.client.unsafe<{ proname: string; why: string }[]>(`
      SELECT p.proname,
             CASE WHEN p.proconfig IS NULL THEN 'no search_path'
                  ELSE 'EXECUTE granted to PUBLIC' END AS why
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.prosecdef
         AND (p.proconfig IS NULL
           OR p.proacl IS NULL
           OR EXISTS (SELECT 1 FROM aclexplode(p.proacl) a
                       WHERE a.grantee = 0))
    `);
    expect(bad.map((b) => `${b.proname}: ${b.why}`)).toEqual([]);
  });

  // ── 7. Failure mode of the policy shape (S01-18, S01-25) ────────────────
  it("an empty org GUC yields zero rows instead of an error", async () => {
    const probe = createAppDb();
    try {
      await probe.client.unsafe(`SET app.current_org_id = ''`);
      for (const tbl of ["risk", "module_config", "control", "document"]) {
        const row = requireRow(
          await probe.client.unsafe<{ n: number }[]>(
            `SELECT count(*)::int AS n FROM public."${tbl}"`,
          ),
          "row",
        );
        expect(row.n).toBe(0);
      }
    } finally {
      await probe.client.end({ timeout: 5 });
    }
  });

  it("no policy casts app.current_org_id without a NULLIF guard", async () => {
    const bad = await admin.client.unsafe<
      { tablename: string; policyname: string }[]
    >(`
      SELECT tablename, policyname FROM pg_policies
       WHERE schemaname = 'public'
         AND (COALESCE(qual, '') || ' ' || COALESCE(with_check, '')) LIKE
             '%current_setting(''app.current_org_id''%'
         AND (COALESCE(qual, '') || ' ' || COALESCE(with_check, '')) NOT LIKE
             '%NULLIF(current_setting(''app.current_org_id''%'
       ORDER BY tablename, policyname
    `);
    expect(bad.map((b) => `${b.tablename}.${b.policyname}`)).toEqual([]);
  });

  // ── 8. The checking tool itself (S01-15) ────────────────────────────────
  it("runRlsAudit reports zero gaps", async () => {
    const report = await runRlsAudit();
    const summary = report.gaps
      .map((g) => `${g.status} ${g.scope} ${g.tableName}: ${g.note ?? ""}`)
      .join("\n");
    expect(report.gaps.length, `RLS gaps:\n${summary}`).toBe(0);
    // The classes the old tool could not see must now be classified as
    // subject to checking in the first place.
    expect(report.counts.tenantChildTables).toBeGreaterThan(10);
    expect(report.counts.views).toBeGreaterThan(0);
    // [OP-089] Was `toBeGreaterThan(0)`. Since 0478 there are no
    // materialized views left; the classification itself stays in the tool
    // so that a future one stands out again.
    expect(report.counts.matviews).toBe(0);
    expect(report.counts.authTables).toBe(4);
  }, 180_000);
});
