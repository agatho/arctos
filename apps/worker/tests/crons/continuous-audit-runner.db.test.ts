// Integration test against a REAL PostgreSQL.
//
// [OP-360] The continuous audit runner treated a daily rule as due only when
// its last run was more than one day ago. lastExecutedAt is written after the
// rule ran, and the cron fires once a day, so on the next tick slightly less
// than 24 hours had passed: the rule was skipped and ran only every second
// day (weekly rules every eighth day). The due check lives in SQL, so only a
// real database shows it.
//
// [OP-362] A record that stayed non-compliant got a new exception on every
// run, and one marked as a false positive came back on the next run.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database;
// skipped otherwise, like the other *.db.test.ts files in this package.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

suite("continuous-audit-runner against PostgreSQL (OP-360)", () => {
  let sql: ReturnType<typeof postgres>;
  let processContinuousAuditRunner: typeof import("../../src/crons/continuous-audit-runner").processContinuousAuditRunner;
  let orgId: string;
  const ruleIds: Record<string, string> = {};
  const suffix = Date.now();

  async function rule(
    key: string,
    schedule: string,
    lastExecuted: string,
    ruleType = "custom_sql",
    query = "SELECT id FROM risk WHERE false",
  ): Promise<void> {
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO continuous_audit_rule
        (org_id, name, rule_type, data_source, condition, schedule, last_executed_at)
      VALUES (${orgId}::uuid, ${"OP360 " + key}, ${ruleType},
              ${sql.json({ query, entityType: "risk" })},
              ${sql.json({})}, ${schedule},
              now() - ${lastExecuted}::interval)
      RETURNING id`;
    ruleIds[key] = row.id;
  }

  async function results(key: string): Promise<number> {
    const [row] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM continuous_audit_result
       WHERE rule_id = ${ruleIds[key]}::uuid`;
    return row.n;
  }

  beforeAll(async () => {
    sql = postgres(URL!, { max: 4 });
    ({ processContinuousAuditRunner } =
      await import("../../src/crons/continuous-audit-runner"));

    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Continuous Audit Test Org " + suffix}, ${"CAR" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org.id;

    // The previous daily tick finished a few minutes later than this one starts.
    await rule("daily-next-tick", "daily", "23 hours 55 minutes");
    await rule("weekly-next-tick", "weekly", "6 days 23 hours 55 minutes");
    // Ran a couple of hours ago, must not run again today.
    await rule("daily-just-ran", "daily", "2 hours");
    // [OP-361] Was stored as "pass" without a check. [OP-426] An api_check
    // rule whose definition has no URL is a configuration error.
    await rule("api-check", "daily", "2 days", "api_check");
    // [OP-362] Flags the test org's risks without an owner.
    await rule(
      "unowned-risks",
      "daily",
      "2 days",
      "custom_sql",
      "SELECT id, title FROM risk WHERE owner_id IS NULL AND title LIKE 'OP362 %'",
    );
    for (const title of ["OP362 a", "OP362 b"]) {
      await sql`
        INSERT INTO risk (org_id, title, risk_category, risk_source, status)
        VALUES (${orgId}::uuid, ${title}, 'operational', 'erm', 'identified')`;
    }
  }, 180_000);

  afterAll(async () => {
    if (!URL) return;
    await sql`SET session_replication_role = 'replica'`;
    await sql`DELETE FROM continuous_audit_exception WHERE org_id = ${orgId}::uuid`;
    await sql`DELETE FROM continuous_audit_result WHERE org_id = ${orgId}::uuid`;
    await sql`DELETE FROM continuous_audit_rule WHERE org_id = ${orgId}::uuid`;
    await sql`DELETE FROM risk WHERE org_id = ${orgId}::uuid`;
    await sql`DELETE FROM audit_log WHERE org_id = ${orgId}::uuid`;
    await sql`DELETE FROM role_permission WHERE role_id IN (SELECT id FROM custom_role WHERE org_id = ${orgId}::uuid)`;
    await sql`DELETE FROM custom_role WHERE org_id = ${orgId}::uuid`;
    await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
    await sql`SET session_replication_role = 'origin'`;
    await sql.end({ timeout: 5 });
    // The shared @grc/db client is closed by the last suite in this file.
  }, 180_000);

  it("runs a rule on the next tick of its schedule and not twice in one day", async () => {
    await processContinuousAuditRunner();
    expect(await results("daily-next-tick")).toBe(1);
    expect(await results("weekly-next-tick")).toBe(1);
    expect(await results("daily-just-ran")).toBe(0);

    const [r] = await sql<{ result_status: string }[]>`
      SELECT result_status FROM continuous_audit_result
       WHERE rule_id = ${ruleIds["daily-next-tick"]}::uuid`;
    expect(r.result_status).toBe("pass");
  }, 180_000);

  it("records an api_check rule without a valid URL as an error, not as a pass (OP-361, OP-426)", async () => {
    const rows = await sql<{ result_status: string; error_message: string }[]>`
      SELECT result_status, error_message FROM continuous_audit_result
       WHERE rule_id = ${ruleIds["api-check"]}::uuid`;
    expect(rows).toHaveLength(1);
    expect(rows[0].result_status).toBe("error");
    expect(rows[0].error_message).toContain("dataSource.url");
  }, 180_000);

  it("flags a record once, however many runs still find it (OP-362)", async () => {
    const exceptions = () => sql<
      { entity_id: string; entity_type: string; status: string }[]
    >`
      SELECT entity_id, entity_type, status FROM continuous_audit_exception
       WHERE rule_id = ${ruleIds["unowned-risks"]}::uuid ORDER BY created_at`;

    // The first run (in the first test) flagged both risks.
    const first = await exceptions();
    expect(first).toHaveLength(2);
    expect(first.every((e) => e.entity_type === "risk")).toBe(true);

    // One is decided as a false positive, a third unowned risk appears, and
    // the rule is due again.
    await sql`
      UPDATE continuous_audit_exception SET status = 'false_positive'
       WHERE entity_id = ${first[0].entity_id}::uuid`;
    await sql`
      INSERT INTO risk (org_id, title, risk_category, risk_source, status)
      VALUES (${orgId}::uuid, 'OP362 c', 'operational', 'erm', 'identified')`;
    await sql`
      UPDATE continuous_audit_rule SET last_executed_at = now() - interval '2 days'
       WHERE id = ${ruleIds["unowned-risks"]}::uuid`;

    await processContinuousAuditRunner();

    const second = await exceptions();
    expect(second).toHaveLength(3);
    expect(new Set(second.map((e) => e.entity_id)).size).toBe(3);
    expect(second.find((e) => e.entity_id === first[0].entity_id)!.status).toBe(
      "false_positive",
    );

    // The run itself still reports everything its query returned.
    const [latest] = await sql<{ exception_count: number }[]>`
      SELECT exception_count FROM continuous_audit_result
       WHERE rule_id = ${ruleIds["unowned-risks"]}::uuid
       ORDER BY executed_at DESC LIMIT 1`;
    expect(latest.exception_count).toBe(3);
  }, 180_000);
});

// ── [OP-403] Built-in checks ────────────────────────────────────────────
// In this file and not in a file of its own: every run of the runner
// processes the due rules of all organisations, so two files calling it in
// parallel would execute (and count) each other's rules.

suite("continuous-audit built-in checks against PostgreSQL (OP-403)", () => {
  let sql: ReturnType<typeof postgres>;
  let run: typeof import("../../src/crons/continuous-audit-runner").processContinuousAuditRunner;
  let orgId: string;
  const users: Record<string, string> = {};
  const rules: Record<string, string> = {};
  const controls: Record<string, string> = {};
  const suffix = Date.now();

  async function rule(
    key: string,
    dataSource: Record<string, unknown>,
    condition: Record<string, unknown>,
  ) {
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO continuous_audit_rule
        (org_id, name, rule_type, data_source, condition, schedule)
      VALUES (${orgId}::uuid, ${"OP403 " + key}, 'builtin',
              ${sql.json(dataSource as never)}, ${sql.json(condition as never)}, 'daily')
      RETURNING id`;
    rules[key] = row.id;
  }

  async function outcome(key: string) {
    const [result] = await sql<
      {
        result_status: string;
        exception_count: number;
        error_message: string | null;
      }[]
    >`SELECT result_status, exception_count, error_message
        FROM continuous_audit_result WHERE rule_id = ${rules[key]!}::uuid`;
    const exceptions = await sql<{ entity_id: string }[]>`
      SELECT entity_id FROM continuous_audit_exception
       WHERE rule_id = ${rules[key]!}::uuid ORDER BY entity_id`;
    return { ...result!, flagged: exceptions.map((e) => e.entity_id) };
  }

  beforeAll(async () => {
    sql = postgres(URL!, { max: 4 });
    ({ processContinuousAuditRunner: run } =
      await import("../../src/crons/continuous-audit-runner"));

    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Builtin Audit Test Org " + suffix}, ${"CAB" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org.id;
    for (const key of ["both", "auditorOwner", "auditorOnly", "riskManager"]) {
      const [u] = await sql<{ id: string }[]>`
        INSERT INTO "user" (email, name, password_hash)
        VALUES (${`op403-${key}-${suffix}@test.dev`}, ${"OP403 " + key}, 'x')
        RETURNING id`;
      users[key] = u.id;
    }
    await sql`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        (${users.both!}::uuid, ${orgId}::uuid, 'risk_manager'),
        (${users.both!}::uuid, ${orgId}::uuid, 'auditor'),
        (${users.auditorOwner!}::uuid, ${orgId}::uuid, 'auditor'),
        (${users.auditorOwner!}::uuid, ${orgId}::uuid, 'control_owner'),
        (${users.auditorOnly!}::uuid, ${orgId}::uuid, 'auditor'),
        (${users.riskManager!}::uuid, ${orgId}::uuid, 'risk_manager')`;

    for (const [key, status] of [
      ["fresh", "effective"],
      ["stale", "effective"],
      ["never", "implemented"],
      ["retired", "retired"],
    ] as const) {
      const [c] = await sql<{ id: string }[]>`
        INSERT INTO control (org_id, title, control_type, status)
        VALUES (${orgId}::uuid, ${"OP403 " + key}, 'preventive', ${status})
        RETURNING id`;
      controls[key] = c.id;
    }
    await sql`
      INSERT INTO control_test (org_id, control_id, test_type, status, test_date) VALUES
        (${orgId}::uuid, ${controls.fresh!}::uuid, 'operating_effectiveness', 'completed', CURRENT_DATE - 30),
        (${orgId}::uuid, ${controls.stale!}::uuid, 'operating_effectiveness', 'completed', CURRENT_DATE - 500),
        (${orgId}::uuid, ${controls.stale!}::uuid, 'operating_effectiveness', 'planned', CURRENT_DATE + 10)`;

    await rule(
      "sod",
      { check_type: "segregation_of_duties" },
      { conflicting_roles: ["risk_manager", "auditor"] },
    );
    await rule("lod", { check_type: "lines_of_defense_independence" }, {});
    await rule("stale", { check_type: "stale_control_tests" }, {});
    await rule(
      "bad-roles",
      { check_type: "segregation_of_duties" },
      { conflicting_roles: ["payment_creator", "payment_approver"] },
    );
    await rule("unknown", { check_type: "telepathy" }, {});

    await run();
  }, 180_000);

  afterAll(async () => {
    if (!URL) return;
    await sql`SET session_replication_role = 'replica'`;
    for (const table of [
      "continuous_audit_exception",
      "continuous_audit_result",
      "continuous_audit_rule",
      "control_test",
      "control",
      "work_item",
      "user_organization_role",
      "audit_log",
    ]) {
      await sql.unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`);
    }
    await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
    for (const id of Object.values(users)) {
      await sql`DELETE FROM "user" WHERE id = ${id}::uuid`;
    }
    await sql`SET session_replication_role = 'origin'`;
    await sql.end({ timeout: 5 });
    const { baseClient } = await import("@grc/db");
    await baseClient.end({ timeout: 5 });
  }, 180_000);

  it("flags users holding both roles of a conflicting pair", async () => {
    const o = await outcome("sod");
    expect(o.result_status).toBe("exceptions_found");
    expect(o.flagged).toEqual([users.both]);
  });

  it("flags auditors who also hold a first-line role", async () => {
    const o = await outcome("lod");
    expect(o.flagged).toEqual([users.auditorOwner]);
  });

  it("flags active controls without a completed test within a year", async () => {
    const o = await outcome("stale");
    expect(o.flagged.sort()).toEqual([controls.never, controls.stale].sort());
  });

  it("records an unknown role or check as an error, not as a pass", async () => {
    for (const key of ["bad-roles", "unknown"]) {
      const o = await outcome(key);
      expect(o.result_status, key).toBe("error");
      expect(o.flagged, key).toEqual([]);
    }
    expect((await outcome("bad-roles")).error_message).toContain(
      "payment_creator",
    );
  });
});
