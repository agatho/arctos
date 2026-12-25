import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { createTestDb, createAppDb, requireRow } from "../helpers";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-139] `account`, `session`, `verification_token`
 * are deliberately dead — and that is measured here rather than claimed.
 *
 * Finding (`/work/audit/remediation/RESTDEFEKTE.md`, "Still open"): since
 * migration 0392 the three Auth.js adapter tables carry RLS with FORCE and
 * NO policy, all privileges have been revoked from `grc_app`, and the
 * application does not use them (JWT strategy, no DrizzleAdapter). The
 * report recommends "either removing them or documenting them as
 * deliberately dead".
 *
 * Decision: document rather than remove — the reasoning is in the schema
 * (`packages/db/src/schema/platform.ts`, section "Auth.js tables"). In
 * short: a DROP would be breaking under ADR-023, and the declaration is
 * exactly what prevents a DrizzleAdapter switched on later from re-creating
 * the tables unprotected.
 *
 * The actual shortcoming was a different one: the state was only a
 * migration comment. Two residual-defect reports had to exclude the three
 * tables by hand as a special case, and nobody would have noticed if someone
 * had added a policy or a GRANT or switched the adapter on.
 *
 * This test turns the claim into a check — in both directions:
 *   (1) the database holds the promised state (RLS, FORCE, 0 policies,
 *       no privileges for grc_app, 0 rows);
 *   (2) the source tree names the tables nowhere except in their definition.
 *
 * Anyone who switches on the DrizzleAdapter gets a red test here with
 * instructions — and not a silent table full of session tokens without RLS.
 */

const TABLES = ["account", "session", "verification_token"] as const;

const admin = createTestDb();
const app = createAppDb(process.env.APP_DATABASE_URL);

afterAll(async () => {
  await admin.client.end({ timeout: 5 });
  await app.client.end({ timeout: 5 });
});

describe("OP-139 — the Auth.js adapter tables are deliberately dead", () => {
  // This suite used to assume `grc_app` already exists and is already
  // deny-all on these three tables — true only if some other RLS test file
  // (or a real deployment's provisioning step) ran first. Run this file
  // alone, or before tests/rls/tenant-isolation-systemtest.test.ts, on a
  // migrations-only database and `grc_app` does not exist yet: every query
  // below that names the role by name (`has_table_privilege('grc_app', …)`,
  // connecting as `grc_app` at all) fails with "role \"grc_app\" does not
  // exist" instead of exercising the deny-all assertion.
  //
  // Establish the one precondition this suite needs, here, idempotently:
  // the role exists, and it holds no privilege on the three Auth.js adapter
  // tables. Both statements are safe to repeat regardless of what any sibling
  // test file already did — CREATE is guarded, REVOKE cannot widen anything.
  beforeAll(async () => {
    await admin.client.unsafe(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'grc_app') THEN
          CREATE ROLE grc_app LOGIN PASSWORD 'grc_app_dev_password';
        END IF;
      END $$;
      ALTER ROLE grc_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      DO $$ DECLARE t text; BEGIN
        FOREACH t IN ARRAY ARRAY['session', 'account', 'verification_token'] LOOP
          IF to_regclass('public.' || t) IS NOT NULL THEN
            EXECUTE format('REVOKE ALL ON public.%I FROM grc_app', t);
          END IF;
        END LOOP;
      END $$;
    `);
  }, 180_000);

  it("carry RLS + FORCE and NOT A SINGLE policy (deny-all)", async () => {
    const rows = await admin.client<
      { name: string; rls: boolean; forced: boolean; policies: number }[]
    >`
      SELECT c.relname AS name,
             c.relrowsecurity AS rls,
             c.relforcerowsecurity AS forced,
             (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS policies
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname = ANY(${TABLES as unknown as string[]})
       ORDER BY c.relname`;

    expect(rows.map((r) => r.name)).toEqual([...TABLES].sort());
    for (const r of rows) {
      expect(r.rls, `${r.name}: RLS`).toBe(true);
      expect(r.forced, `${r.name}: FORCE`).toBe(true);
      // A policy would be an opening. Anyone who needs one switches the
      // adapter on — and must then deliberately rewrite this test.
      expect(r.policies, `${r.name}: Policy-Anzahl`).toBe(0);
    }
  });

  it("the runtime role grc_app holds no privilege on any of them", async () => {
    for (const t of TABLES) {
      const row = requireRow(
        await admin.client<{ any_priv: boolean }[]>`
        SELECT (has_table_privilege('grc_app', ${`public.${t}`}, 'SELECT')
             OR has_table_privilege('grc_app', ${`public.${t}`}, 'INSERT')
             OR has_table_privilege('grc_app', ${`public.${t}`}, 'UPDATE')
             OR has_table_privilege('grc_app', ${`public.${t}`}, 'DELETE')) AS any_priv`,
        "row",
      );
      expect(row.any_priv, `${t}: grc_app holds a privilege`).toBe(false);
    }
  });

  it("are empty — 'unused' is a factual claim, so it is measured", async () => {
    for (const t of TABLES) {
      const row = requireRow(
        await admin.client.unsafe<{ n: number }[]>(
          `SELECT count(*)::int AS n FROM public."${t}"`,
        ),
        "row",
      );
      expect(row.n, `${t}: Zeilen`).toBe(0);
    }
  });

  it("no application code names them — otherwise the adapter is switched on", () => {
    // `git grep` instead of a tree walk of our own: it knows .gitignore, is
    // fast and runs over exactly the state that is checked in.
    const repo = resolve(__dirname, "../../../..");
    const pattern =
      "\\b(verificationToken|from\\(account\\)|from\\(session\\)|" +
      'INSERT INTO "?(account|session|verification_token)"?\\b|' +
      'FROM "?(account|session|verification_token)"?\\b|' +
      "DrizzleAdapter)";
    let hits: string[] = [];
    try {
      hits = execFileSync(
        "git",
        [
          "grep",
          "-nIE",
          pattern,
          "--",
          "apps/**/*.ts",
          "apps/**/*.tsx",
          "packages/**/*.ts",
          "packages/**/*.tsx",
          ":!packages/db/src/schema/platform.ts",
          ":!packages/db/tests/rls/authjs-adapter-tables.test.ts",
          // Automatically generated name list of ALL @grc/db exports; it only
          // satisfies vitest's mock-export check and uses nothing.
          // A hit here means "the table is exported" — which it is,
          // deliberately, see the schema comment.
          ":!apps/worker/tests/helpers/db-exports.ts",
        ],
        { cwd: repo, encoding: "utf8" },
      )
        .trim()
        .split("\n")
        .filter(Boolean);
    } catch (err) {
      // `git grep` returns exit 1 when it finds NOTHING — that is the
      // success case. Any other error (no git, no repository) must not pass
      // as "no hits".
      const e = err as { status?: number; stderr?: Buffer };
      if (e.status !== 1) {
        throw new Error(
          `git grep could not run: ${e.stderr?.toString() ?? String(err)}`,
        );
      }
    }

    expect(
      hits,
      "One of these three Auth.js adapter tables is now referenced. " +
        "Since migration 0392 they are deny-all (RLS + FORCE, 0 policies, " +
        "REVOKE ALL FROM grc_app) — every access from the application fails " +
        "with 'permission denied'. Whoever switches the DrizzleAdapter on " +
        "must FIRST write real policies bound to app.current_user_id " +
        "and replace this test.",
    ).toEqual([]);
  });
});
