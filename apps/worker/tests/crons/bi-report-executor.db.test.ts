// Integration test against a REAL PostgreSQL.
//
// [OP-357] Queued BI report runs were never picked up. bi-report-executor
// claims them, renders the report, stores the file and records the outcome.
// This file proves, on a migrated database:
//
//   * a queued PDF run ends `completed` with a stored file of the recorded
//     size;
//   * the saved queries run in the run's organisation although the worker
//     pool bypasses RLS: a query over bi_report sees this organisation's
//     report and not the other one's;
//   * a run whose query fails ends `failed` with the widget and the
//     Postgres reason, and its owner is notified (in-app and mail);
//   * a format without a renderer (pptx) fails with that reason;
//   * a run left `running` by an interrupted job is failed, not left hanging;
//   * a scheduled run mails the schedule's recipients with the file
//     attached (they need no account); a file above the outbox's
//     attachment limit goes out as a seven-day share link instead;
//   * a run started on demand notifies the user who started it.
//
// Requires DATABASE_URL (or APP_DATABASE_URL) to point at a migrated database;
// skipped otherwise, like the other *.db.test.ts files in this package. The
// executor processes every queued run of the database, so this is the only
// test file for it (see the note on global runners in the test-DB docs).

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { mkdtempSync, readFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const URL = process.env.DATABASE_URL ?? process.env.APP_DATABASE_URL;

const suite = URL ? describe : describe.skip;

interface RunRow {
  status: string;
  file_path: string | null;
  file_size: number | null;
  error: string | null;
  completed_at: Date | null;
  execution_time_ms: number | null;
}

suite("bi-report-executor against PostgreSQL (OP-357)", () => {
  let sql: ReturnType<typeof postgres>;
  let uploadDir = "";
  let orgId = "";
  let otherOrgId = "";
  let userId = "";
  const suffix = Date.now();
  const runs: Record<string, string> = {};
  let result: Record<string, unknown> = {};

  async function run(id: string): Promise<RunRow> {
    const [r] = await sql<RunRow[]>`
      SELECT status::text AS status, file_path, file_size, error, completed_at,
             execution_time_ms
        FROM bi_report_execution WHERE id = ${id}::uuid`;
    return r!;
  }

  async function report(org: string, name: string): Promise<string> {
    const [r] = await sql<{ id: string }[]>`
      INSERT INTO bi_report (org_id, name, description, status)
      VALUES (${org}::uuid, ${name}, 'OP357 test report', 'published')
      RETURNING id`;
    return r!.id;
  }

  async function widget(
    reportId: string,
    type: string,
    title: string,
    queryText: string | null,
    order: number,
    config: Record<string, unknown> = {},
  ): Promise<void> {
    let queryId: string | null = null;
    if (queryText) {
      const [q] = await sql<{ id: string }[]>`
        INSERT INTO bi_query (org_id, name, sql_text, status)
        VALUES (${orgId}::uuid, ${title}, ${queryText}, 'validated') RETURNING id`;
      queryId = q!.id;
    }
    await sql`
      INSERT INTO bi_report_widget (org_id, report_id, widget_type, title,
                                    data_source_type, query_id, config_json, sort_order)
      VALUES (${orgId}::uuid, ${reportId}::uuid, ${type}::bi_widget_type, ${title},
              'erm', ${queryId}, ${sql.json(config as never)}, ${order})`;
  }

  async function queue(
    reportId: string,
    format: string,
    opts: { scheduleId?: string; status?: string } = {},
  ): Promise<string> {
    const [e] = await sql<{ id: string }[]>`
      INSERT INTO bi_report_execution (org_id, report_id, scheduled_report_id,
                                       status, output_format, triggered_by)
      VALUES (${orgId}::uuid, ${reportId}::uuid, ${opts.scheduleId ?? null},
              ${opts.status ?? "queued"}::bi_execution_status,
              ${format}::bi_output_format,
              ${opts.scheduleId ? null : userId})
      RETURNING id`;
    return e!.id;
  }

  beforeAll(async () => {
    uploadDir = mkdtempSync(join(tmpdir(), "op357-"));
    process.env.UPLOAD_DIR = uploadDir;
    process.env.STORAGE_BACKEND = "local";
    sql = postgres(URL!, { max: 4 });

    const [org] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"BI Executor Org " + suffix}, ${"BIX" + String(suffix).slice(-7)})
      RETURNING id`;
    orgId = org!.id;
    const [other] = await sql<{ id: string }[]>`
      INSERT INTO organization (name, org_code)
      VALUES (${"BI Other Org " + suffix}, ${"BIO" + String(suffix).slice(-7)})
      RETURNING id`;
    otherOrgId = other!.id;
    const [u] = await sql<{ id: string }[]>`
      INSERT INTO "user" (email, name, password_hash, language)
      VALUES (${`op357-owner-${suffix}@example.test`}, 'OP357 Owner', 'x', 'en')
      RETURNING id`;
    userId = u!.id;

    await report(otherOrgId, `Other org report ${suffix}`);

    // A working report: a text block, a chart and a table over bi_report.
    const good = await report(orgId, `Own report ${suffix}`);
    await widget(good, "text_block", "Context", null, 0, {
      text: "Figures at quarter end.",
    });
    await widget(
      good,
      "bar_chart",
      "Reports per status",
      "SELECT status::text AS status, count(*)::int AS n FROM bi_report GROUP BY status",
      1,
      { xField: "status", yField: "n" },
    );
    await widget(
      good,
      "table",
      "Visible reports",
      "SELECT name FROM bi_report ORDER BY name",
      2,
    );

    // A broken one: its query reads a table that does not exist.
    const broken = await report(orgId, `Broken report ${suffix}`);
    await widget(
      broken,
      "table",
      "Missing table",
      "SELECT * FROM op357_no_such_table",
      0,
    );

    // A report whose CSV exceeds the 10 MB attachment limit: 1,000 rows of
    // 11,000 characters.
    const big = await report(orgId, `Big report ${suffix}`);
    await widget(
      big,
      "table",
      "Bulk",
      "SELECT repeat('x', 11000) AS filler FROM generate_series(1, 1000)",
      0,
    );
    const [bigSchedule] = await sql<{ id: string }[]>`
      INSERT INTO bi_scheduled_report (org_id, report_id, name, frequency,
                                       output_format, recipient_emails, created_by)
      VALUES (${orgId}::uuid, ${big}::uuid, 'Bulk to the auditors', 'weekly', 'csv',
              ${sql.json([`op357-audit-${suffix}@example.test`] as never)}, ${userId}::uuid)
      RETURNING id`;

    const [schedule] = await sql<{ id: string }[]>`
      INSERT INTO bi_scheduled_report (org_id, report_id, name, frequency,
                                       output_format, recipient_emails, created_by)
      VALUES (${orgId}::uuid, ${good}::uuid, 'Weekly to the board', 'weekly', 'xlsx',
              ${sql.json([`op357-board-${suffix}@example.test`] as never)}, ${userId}::uuid)
      RETURNING id`;

    runs.pdf = await queue(good, "pdf");
    runs.csv = await queue(good, "csv");
    runs.broken = await queue(broken, "csv");
    runs.pptx = await queue(good, "pptx");
    runs.scheduled = await queue(good, "xlsx", { scheduleId: schedule!.id });
    runs.interrupted = await queue(good, "pdf", { status: "running" });
    runs.big = await queue(big, "csv", { scheduleId: bigSchedule!.id });

    const { processBiReportExecutor } =
      await import("../../src/crons/bi-report-executor");
    result = (await processBiReportExecutor()) as Record<string, unknown>;
  }, 180_000);

  afterAll(async () => {
    if (!URL) return;
    await sql`SET session_replication_role = 'replica'`;
    for (const org of [orgId, otherOrgId]) {
      for (const table of [
        "email_delivery",
        "notification",
        "bi_report_execution",
        "bi_shared_dashboard",
        "bi_scheduled_report",
        "bi_report_widget",
        "bi_query",
        "bi_report",
        "audit_log",
      ]) {
        await sql.unsafe(`DELETE FROM ${table} WHERE org_id = '${org}'`);
      }
      await sql`DELETE FROM organization WHERE id = ${org}::uuid`;
    }
    await sql`DELETE FROM "user" WHERE id = ${userId}::uuid`;
    await sql`SET session_replication_role = 'origin'`;
    await sql.end({ timeout: 5 });
    rmSync(uploadDir, { recursive: true, force: true });
  }, 180_000);

  it("reports what it did", () => {
    expect(result).toMatchObject({
      interrupted: 1,
      claimed: 6,
      runsCompleted: 4,
      sentAsLink: 1,
      runsFailed: 2,
      failed: 0,
      ok: true,
    });
  });

  it("a queued PDF run ends completed with its stored file", async () => {
    const r = await run(runs.pdf!);
    expect(r.status).toBe("completed");
    expect(r.error).toBeNull();
    expect(r.completed_at).not.toBeNull();
    expect(r.execution_time_ms).toBeGreaterThanOrEqual(0);
    expect(r.file_path).toBe(`${orgId}/bi-reports/${runs.pdf}.pdf`);
    const bytes = readFileSync(join(uploadDir, r.file_path!));
    expect(bytes.length).toBe(r.file_size);
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("queries run in the run's organisation, not across tenants", async () => {
    const r = await run(runs.csv!);
    expect(r.status).toBe("completed");
    const csv = readFileSync(join(uploadDir, r.file_path!), "utf8");
    expect(csv).toContain(`Own report ${suffix}`);
    expect(csv).toContain(`Broken report ${suffix}`);
    expect(csv).not.toContain(`Other org report ${suffix}`);
    // The bar chart counted only this organisation's three reports.
    expect(csv).toContain("published,3");
  });

  it("a run whose query fails ends failed with the reason", async () => {
    const r = await run(runs.broken!);
    expect(r.status).toBe("failed");
    expect(r.file_path).toBeNull();
    expect(r.completed_at).not.toBeNull();
    expect(r.error).toContain('widget "Missing table"');
    expect(r.error).toContain("op357_no_such_table");

    const notes = await sql<{ template_key: string; channel: string }[]>`
      SELECT template_key, channel::text AS channel FROM notification
       WHERE entity_id = ${runs.broken!}::uuid AND user_id = ${userId}::uuid`;
    expect(notes).toEqual([
      { template_key: "bi_report_failed", channel: "both" },
    ]);
    const [{ n }] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM email_delivery
       WHERE org_id = ${orgId}::uuid AND template_key = 'bi_report_failed'`;
    expect(n).toBeGreaterThanOrEqual(1);
  });

  it("pptx fails with the reason instead of a substitute file", async () => {
    const r = await run(runs.pptx!);
    expect(r.status).toBe("failed");
    expect(r.error).toContain("pptx");
    expect(r.file_path).toBeNull();
  });

  it("a run left running by an interrupted job is failed", async () => {
    const r = await run(runs.interrupted!);
    expect(r.status).toBe("failed");
    expect(r.error).toContain("interrupted");
  });

  async function mailTo(address: string) {
    const [mail] = await sql<
      {
        template_data: Record<string, unknown>;
        attachments: Array<Record<string, unknown>>;
      }[]
    >`
      SELECT template_data, attachments FROM email_delivery
       WHERE org_id = ${orgId}::uuid AND template_key = 'bi_report_delivered'
         AND to_address = ${address}`;
    return mail;
  }

  it("a scheduled run is mailed to the recipients with the file attached", async () => {
    const r = await run(runs.scheduled!);
    expect(r.status).toBe("completed");
    expect(r.file_path).toBe(`${orgId}/bi-reports/${runs.scheduled}.xlsx`);
    const mail = await mailTo(`op357-board-${suffix}@example.test`);
    expect(mail!.template_data).toMatchObject({
      bodyKey: "bi_report_delivered",
      bodyParams: { scheduleName: "Weekly to the board", format: "XLSX" },
    });
    expect(mail!.attachments).toEqual([
      {
        storageKey: r.file_path,
        filename: expect.stringMatching(
          /^Own_report_\d+_\d{4}-\d{2}-\d{2}\.xlsx$/,
        ),
        contentType:
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        size: r.file_size,
      },
    ]);
  });

  it("a file above the attachment limit goes out as a seven-day share link", async () => {
    const r = await run(runs.big!);
    expect(r.status).toBe("completed");
    expect(r.file_size).toBeGreaterThan(10 * 1024 * 1024);
    const mail = await mailTo(`op357-audit-${suffix}@example.test`);
    expect(mail!.attachments).toEqual([]);
    expect(mail!.template_data).toMatchObject({
      bodyKey: "bi_report_delivered_link",
      bodyParams: { days: 7 },
    });
    const token = String(mail!.template_data.actionUrl).split(
      "/portal/bi-share/",
    )[1]!;
    const [share] = await sql<
      { report_id: string; password: string | null; days: number }[]
    >`
      SELECT report_id, password,
             round(extract(epoch FROM expires_at - now()) / 86400)::int AS days
        FROM bi_shared_dashboard WHERE share_token = ${token}`;
    expect(share).toMatchObject({ password: null, days: 7 });
  });

  it("a run started on demand notifies the user who started it", async () => {
    const notes = await sql<{ entity_id: string }[]>`
      SELECT entity_id FROM notification
       WHERE user_id = ${userId}::uuid AND template_data->>'bodyKey' = 'bi_report_ready'
       ORDER BY entity_id`;
    expect(notes.map((x) => x.entity_id).sort()).toEqual(
      [runs.pdf!, runs.csv!].sort(),
    );
  });

  it("a second run finds nothing left to do", async () => {
    const { processBiReportExecutor } =
      await import("../../src/crons/bi-report-executor");
    const again = (await processBiReportExecutor()) as Record<string, unknown>;
    expect(again).toMatchObject({ interrupted: 0, claimed: 0 });
  });
});
