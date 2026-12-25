// Integration test against a REAL PostgreSQL.
//
// [OP-368] Seven module background processes threw NotImplementedEvidenceError
// (and before WP9 answered success without doing anything). They select due
// records in SQL, so only a real database shows that each one finds what it
// should, ignores what it should not, and does not repeat itself.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database;
// skipped otherwise, like the other *.db.test.ts files in this package.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

suite("module background processes against PostgreSQL (OP-368)", () => {
  let sql: ReturnType<typeof postgres>;
  let jobs: typeof import("../../src/crons/module-background-processes");
  let orgId: string;
  const users: Record<string, string> = {};
  const suffix = Date.now();

  async function notified(userKey: string, entityType: string) {
    const rows = await sql<{ entity_id: string | null; type: string }[]>`
      SELECT entity_id, type FROM notification
       WHERE org_id = ${orgId}::uuid AND user_id = ${users[userKey]!}::uuid
         AND entity_type = ${entityType}`;
    return rows;
  }

  beforeAll(async () => {
    sql = postgres(URL!, { max: 4 });
    jobs = await import("../../src/crons/module-background-processes");

    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"Module Jobs Test Org " + suffix}, ${"MBP" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org.id;
    for (const key of ["owner", "tester", "admin", "bcm", "lead", "dpo"]) {
      const [u] = await sql<{ id: string }[]>`
        INSERT INTO "user" (email, name, password_hash)
        VALUES (${`op368-${key}-${suffix}@test.dev`}, ${"OP368 " + key}, 'x')
        RETURNING id`;
      users[key] = u.id;
    }
    await sql`
      INSERT INTO user_organization_role (user_id, org_id, role) VALUES
        (${users.admin!}::uuid, ${orgId}::uuid, 'admin'),
        (${users.dpo!}::uuid, ${orgId}::uuid, 'dpo')`;
    // A freshly migrated CI database has no module definitions.
    await sql`
      INSERT INTO module_definition (module_key, display_name_de, display_name_en, nav_order)
      VALUES ('isms', 'ISMS', 'ISMS', 2) ON CONFLICT DO NOTHING`;
    await sql`
      INSERT INTO module_config (org_id, module_key, ui_status, is_data_active)
      VALUES (${orgId}::uuid, 'isms', 'enabled', true)`;

    // KRI: one red (alert), one green (no alert).
    const [risk] = await sql<{ id: string }[]>`
      INSERT INTO risk (org_id, title, risk_category, risk_source, owner_id)
      VALUES (${orgId}::uuid, 'Outage', 'operational', 'erm', ${users.owner!}::uuid)
      RETURNING id`;
    await sql`
      INSERT INTO kri (org_id, risk_id, name, direction, current_value, threshold_red,
                       current_alert_status, alert_enabled) VALUES
        (${orgId}::uuid, ${risk.id}::uuid, 'Unplanned downtime', 'asc', 9, 8, 'red', true),
        (${orgId}::uuid, ${risk.id}::uuid, 'Patch backlog', 'asc', 1, 8, 'green', true)`;

    // Control tests: one due in 3 days, one in 60 days.
    const [ctl] = await sql<{ id: string }[]>`
      INSERT INTO control (org_id, title, control_type)
      VALUES (${orgId}::uuid, 'Backup restore', 'detective') RETURNING id`;
    await sql`
      INSERT INTO control_test (org_id, control_id, test_type, status, test_date, tester_id) VALUES
        (${orgId}::uuid, ${ctl.id}::uuid, 'operating_effectiveness', 'planned', CURRENT_DATE + 3, ${users.tester!}::uuid),
        (${orgId}::uuid, ${ctl.id}::uuid, 'operating_effectiveness', 'planned', CURRENT_DATE + 60, ${users.tester!}::uuid)`;

    // ISMS: last completed review 14 months ago.
    await sql`
      INSERT INTO management_review (org_id, title, review_date, status)
      VALUES (${orgId}::uuid, 'Review', CURRENT_DATE - INTERVAL '14 months', 'completed')`;

    // BCMS: an untested published plan, a draft plan, an exercise in 5 days.
    await sql`
      INSERT INTO bcp (org_id, title, status, bc_manager_id) VALUES
        (${orgId}::uuid, 'IT recovery', 'published', ${users.bcm!}::uuid),
        (${orgId}::uuid, 'Draft plan', 'draft', ${users.bcm!}::uuid)`;
    await sql`
      INSERT INTO bc_exercise (org_id, title, exercise_type, planned_date, status, exercise_lead_id)
      VALUES (${orgId}::uuid, 'Failover drill', 'functional', CURRENT_DATE + 5, 'planned', ${users.lead!}::uuid)`;

    // DPIA: review passed (overdue).
    await sql`
      INSERT INTO dpia (org_id, title, status, next_review_date, created_by)
      VALUES (${orgId}::uuid, 'HR analytics', 'approved', CURRENT_DATE - 2, ${users.dpo!}::uuid)`;

    // Consent: active and never assessed; inactive one ignored.
    await sql`
      INSERT INTO consent_type (org_id, name, purpose, collection_point, active_consents) VALUES
        (${orgId}::uuid, 'Newsletter', 'Marketing', 'Website', 120),
        (${orgId}::uuid, 'Old survey', 'Research', 'Website', 0)`;

    // Audit: planned start passed, still planned.
    await sql`
      INSERT INTO audit (org_id, title, status, planned_start, planned_end, lead_auditor_id)
      VALUES (${orgId}::uuid, 'ISMS internal audit', 'planned', CURRENT_DATE - 1, CURRENT_DATE + 9, ${users.lead!}::uuid)`;
  }, 180_000);

  afterAll(async () => {
    if (!URL) return;
    await sql`SET session_replication_role = 'replica'`;
    for (const table of [
      "notification",
      // [OP-506] The mail queue is `email_delivery`; `mail_outbox` never
      // existed, the failed DELETE was swallowed below, and the eight queued
      // reminders of this org stayed behind for the next suite to claim.
      "email_delivery",
      "kri",
      "control_test",
      "control",
      "risk",
      "management_review",
      "bc_exercise",
      "bcp",
      "dpia",
      "consent_type",
      "audit",
      "module_config",
      "user_organization_role",
      "audit_log",
    ]) {
      await sql
        .unsafe(`DELETE FROM ${table} WHERE org_id = '${orgId}'`)
        .catch(() => undefined);
    }
    await sql`DELETE FROM role_permission WHERE role_id IN (SELECT id FROM custom_role WHERE org_id = ${orgId}::uuid)`;
    await sql`DELETE FROM custom_role WHERE org_id = ${orgId}::uuid`;
    await sql`DELETE FROM organization WHERE id = ${orgId}::uuid`;
    for (const id of Object.values(users)) {
      await sql`DELETE FROM "user" WHERE id = ${id}::uuid`;
    }
    await sql`SET session_replication_role = 'origin'`;
    await sql.end({ timeout: 5 });
    const { baseClient } = await import("@grc/db");
    await baseClient.end({ timeout: 5 });
  }, 180_000);

  it("notifies the right person for each due record and nothing else", async () => {
    await jobs.processKriThresholdCheck();
    await jobs.processControlTestReminders();
    await jobs.processIsmsReviewCycle();
    await jobs.processBcmsTestScheduler();
    await jobs.processDpiaReviewReminders();
    await jobs.processConsentExpiryCheck();
    await jobs.processAuditPlanReminders();

    expect(await notified("owner", "kri")).toHaveLength(1);
    expect(await notified("tester", "control_test")).toHaveLength(1);
    expect(await notified("admin", "management_review")).toHaveLength(1);
    expect(await notified("bcm", "bcp")).toHaveLength(1);
    expect(await notified("lead", "bc_exercise")).toHaveLength(1);
    const dpia = await notified("dpo", "dpia");
    expect(dpia).toHaveLength(1);
    expect(dpia[0]!.type).toBe("escalation");
    expect(await notified("dpo", "consent_type")).toHaveLength(1);
    const audit = await notified("lead", "audit");
    expect(audit).toHaveLength(1);
    expect(audit[0]!.type).toBe("escalation");
  }, 180_000);

  // [OP-444] Every reminder carries a catalogue body key, so the app and the
  // mail render it in the recipient's language instead of the stored English.
  it("stores a known body key and its params on every reminder", async () => {
    const { localiseNotification } = await import("@grc/email");
    const rows = await sql<
      {
        entity_type: string;
        title: string;
        message: string | null;
        template_data: Record<string, unknown> | null;
      }[]
    >`
      SELECT entity_type, title, message, template_data FROM notification
       WHERE org_id = ${orgId}::uuid`;
    expect(rows.length).toBeGreaterThanOrEqual(8);
    for (const r of rows) {
      const key = String(r.template_data?.bodyKey);
      const de = localiseNotification(
        { title: r.title, message: r.message, templateData: r.template_data },
        "de",
      );
      // A known key replaces the stored English title with the German one.
      expect(de.title, `${r.entity_type}: ${key}`).not.toBe(r.title);
      // A placeholder left in the text means a param the cron did not pass.
      expect(`${de.title} ${de.message}`, key).not.toMatch(/\{\w+\}/);
    }
  }, 180_000);

  it("does not repeat a reminder on the next run", async () => {
    const [before] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM notification WHERE org_id = ${orgId}::uuid`;
    await jobs.processKriThresholdCheck();
    await jobs.processControlTestReminders();
    await jobs.processIsmsReviewCycle();
    await jobs.processBcmsTestScheduler();
    await jobs.processDpiaReviewReminders();
    await jobs.processConsentExpiryCheck();
    await jobs.processAuditPlanReminders();
    const [after] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM notification WHERE org_id = ${orgId}::uuid`;
    expect(after.n).toBe(before.n);
  }, 180_000);
});
