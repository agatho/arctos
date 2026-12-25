// [ARCTOS-FULL-2026-08-31 · OP-092] The guard over the precondition under
// which this whole suite says anything at all.
//
// The register entry names the danger precisely: "Without `APP_DATABASE_URL`
// the RLS suite runs as superuser and is worthless." The reason is in
// `src/index.ts`: the runtime pool takes
// `process.env.APP_DATABASE_URL ?? process.env.DATABASE_URL` — a convenient,
// silent fallback. If the variable is missing, the global `db` proxy connects
// as superuser `grc`, and a superuser bypasses Row Level Security REGARDLESS
// of `FORCE`. All policies of this schema are then ineffective.
//
// What follows from that is worse than a failed run: the suite turns
// **green**. Every assertion of the form "the foreign tenant is not visible"
// then checks a database in which RLS does not apply at all — and where a
// test in that situation did turn red, it would be down to the data, not the
// isolation. A green run under superuser is exactly the kind of number this
// work set out to fight: it looks like proof.
//
// `tenant-isolation-systemtest.test.ts` checks this for ITS own connection
// (`createAppDb`, derived from `DATABASE_URL`). This file checks the other
// connection — the global `db` proxy from `@grc/db`, which
// `request-scoped-context.test.ts` and `auth-session-refresh-rls.test.ts`
// use and which is the only one that reads `APP_DATABASE_URL`. Until now
// there was no check for it; it is the one the variable controls.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { db, checkRuntimeRoleIsolation } from "../../src/index";
import { createTestDb, requireRow } from "../helpers";

// Fresh identifiers per run, not fixed ones. A fixed UUID makes the test
// stateful: if an audit row on this organisation is left behind after an
// abort, `audit_log` (append-only) no longer lets it be removed, the foreign
// key holds the organisation in place, and every further run fails on the
// clean-up instead of on its own assertion — measured 2026-09-03.
const ORG = crypto.randomUUID();
const RISK = crypto.randomUUID();

let admin: ReturnType<typeof createTestDb>;

describe("OP-092 · the runtime pool of this suite must not bypass RLS", () => {
  beforeAll(async () => {
    admin = createTestDb();
    // `session_replication_role = 'replica'` suppresses the audit triggers
    // of these two tables (`tgenabled = 'O'`) and with them the rows in
    // `audit_log`. Without it, each insert would create an audit row that,
    // because of `audit_log_refuse_delete_trg` (ENABLE ALWAYS), can NO longer
    // be removed — and the foreign key `audit_log.org_id` would then hold the
    // organisation in place. The clean-up part below failed on exactly that
    // (measured 2026-09-03). The 17 ALWAYS guards remain untouched; nothing
    // that protects anything is switched off here.
    await admin.client.unsafe(`SET session_replication_role = 'replica'`);
    await admin.client.unsafe(
      `INSERT INTO organization (id, name, type, country, is_eu)
       VALUES ($1, 'OP092 Probe', 'subsidiary', 'DEU', true)
       ON CONFLICT (id) DO NOTHING`,
      [ORG],
    );
    await admin.client.unsafe(
      `INSERT INTO risk (id, org_id, title, risk_category, risk_source)
       VALUES ($1, $2, 'OP092 Probe-Risiko', 'operational', 'erm')
       ON CONFLICT (id) DO NOTHING`,
      [RISK, ORG],
    );
    await admin.client.unsafe(`SET session_replication_role = 'origin'`);
  }, 180_000);

  afterAll(async () => {
    // Deleting the risk under `replica` again: otherwise the audit trigger on
    // `risk` fires and writes a `delete` row to `audit_log` that points at
    // this organisation. Because `audit_log` is append-only
    // (`audit_log_refuse_delete_trg`, ENABLE ALWAYS), that row could never be
    // removed again, and the foreign key `audit_log.org_id` would hold the
    // organisation in place for ever — measured 2026-09-03, three runs, three
    // organisations left behind.
    await admin.client.unsafe(`SET session_replication_role = 'replica'`);
    await admin.client.unsafe(`DELETE FROM risk WHERE id = $1`, [RISK]);
    // The organisation only if nothing undeletable points at it any more.
    // Under `replica` PostgreSQL checks no foreign keys — a blind DELETE
    // would therefore leave silent orphaned references. That is why the one
    // table that cannot be cleaned up is counted first. (A DELETE under
    // `origin` is no alternative: the RI query then runs against
    // `access_log`, which carries RLS with FORCE, and fails with
    // "referential integrity query … gave unexpected result" — measured.)
    const { n } = requireRow(
      await admin.client.unsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM audit_log WHERE org_id = $1`,
        [ORG],
      ),
      "n",
    );
    if (n === 0) {
      await admin.client.unsafe(`DELETE FROM access_log WHERE org_id = $1`, [
        ORG,
      ]);
      await admin.client.unsafe(`DELETE FROM organization WHERE id = $1`, [
        ORG,
      ]);
    } else {
      console.warn(
        `[OP-092] ${n} audit row(s) on the probe organisation ${ORG}; ` +
          `audit_log is append-only, so the organisation stays in place ` +
          `to avoid an orphaned reference.`,
      );
    }
    await admin.client.unsafe(`SET session_replication_role = 'origin'`);
    await admin.client.end({ timeout: 5 });
    await (
      db as unknown as { $client: { end: () => Promise<void> } }
    ).$client.end();
  }, 180_000);

  it("connects as a non-privileged role — otherwise the suite is worthless", async () => {
    const check = await checkRuntimeRoleIsolation();
    expect(
      check.appDatabaseUrlSet,
      "APP_DATABASE_URL is not set. The global db proxy then falls back to " +
        "DATABASE_URL (superuser grc), RLS does not apply, and every " +
        "isolation assurance of this suite is void — on a green run. " +
        "Set: APP_DATABASE_URL=postgresql://grc_app:…",
    ).toBe(true);
    expect(
      check.isSuperuser,
      `The runtime pool connects as "${check.role}" with rolsuper=true.`,
    ).toBe(false);
    expect(
      check.canBypassRls,
      `The runtime pool connects as "${check.role}" with rolbypassrls=true.`,
    ).toBe(false);
  });

  // The cross-check of the assertion above, and the reason `beforeAll`
  // creates a row: "not privileged" alone would prove nothing yet. On an
  // empty table "0 rows" is not a result but the absence of data — exactly
  // the confusion this strand sets out to fight. The row demonstrably exists
  // (the admin sees it), and the runtime pool still does not see it without
  // a tenant context.
  it("sees no rows without a tenant context that demonstrably exist", async () => {
    const seenByAdmin = requireRow(
      await admin.client.unsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM risk WHERE id = $1`,
        [RISK],
      ),
      "seenByAdmin",
    );
    expect(seenByAdmin.n, "the probe row must exist").toBe(1);

    const rows = (await db.execute(
      // No `set_config('app.current_org_id', …)`: without a context the
      // NULLIF-protected policy applies and returns the empty set.
      `SELECT count(*)::int AS n FROM risk WHERE id = '${RISK}'` as never,
    )) as unknown as { n: number }[] | { rows: { n: number }[] };
    const n = Number(
      (Array.isArray(rows) ? rows[0]?.n : rows.rows?.[0]?.n) ?? -1,
    );
    expect(
      n,
      "The runtime pool sees a row without a tenant context — RLS does not " +
        "apply on this connection.",
    ).toBe(0);
  });
});
