// Retention: access, session and telemetry logs
//
// ── ARCTOS-FULL-2026-08-31 · WP8 · S07-24 (Low), S07-23 (Low) ────────
//
// Finding S07-24: tables with an IP address and/or user agent —
// `access_log`, `audit_log`, `audit_sign_off`, `consent_record`,
// `data_export_log`, `dd_session.ip_address_log`, `document_signature`,
// `mobile_session`, `policy_acknowledgment`, `portal_audit_trail`,
// `portal_session`, `process_sign_off`, `sovereignty_audit_log`,
// `vendor_sign_off` — were subject to no deletion period. Not a single
// worker job touched any of them to delete. `access_log` additionally holds
// `email_attempted`, `geo_location` and `failure_reason`, i.e. also
// failed login attempts with an email address, indefinitely.
//
// This job enforces the periods of the PLATFORM defaults (the rows
// with `org_id IS NULL` in `retention_binding`, migration 0429), i.e.
// regardless of whether a tenant has maintained a `retention_schedule`.
// A tenant-specific period overrides the default;
// `retention-monitoring` carries out that case.
//
// Deliberately NOT here: `audit_log` and the sign-off tables. The
// audit trail is append-only and carries the product's evidential
// function; its personal reference is ended by redaction
// (`gdpr_erase_subject`, migration 0434), not by deletion. That is
// the trade-off from S07-28 and the place where it is resolved —
// see docs/compliance/gdpr-erasure-vs-immutability.md.
//
// SCHEDULER: registration in `apps/worker/src/index.ts` (WP9) required.
// Recommendation: daily 03:45 UTC.

import { pgArray, db } from "@grc/db";
import { sql } from "drizzle-orm";
import { withCronInstrumentation } from "../lib/cron-instrument";

interface RetentionAccessLogResult {
  bindings: number;
  rowsDeleted: number;
  perTable: { table: string; rows: number }[];
  dryRun: boolean;
}

interface BindingRow {
  id: string;
  table_name: string;
  data_category: string;
  default_retention_days: number;
}

function unwrap<T>(rows: unknown): T[] {
  return (
    Array.isArray(rows) ? rows : ((rows as { rows?: T[] }).rows ?? [])
  ) as T[];
}

/** Categories this job enforces. */
const CATEGORIES = [
  "access_log",
  "session",
  "export_log",
  "notification",
  "training",
];

export const processRetentionAccessLogs = withCronInstrumentation(
  "retention-access-logs",
  async (opts?: {
    dryRun?: boolean;
    categories?: string[];
  }): Promise<RetentionAccessLogResult> => {
    const dryRun = opts?.dryRun === true;
    const categories = opts?.categories ?? CATEGORIES;

    const bindings = unwrap<BindingRow>(
      await db.execute(sql`
        SELECT id::text AS id, table_name, data_category, default_retention_days
          FROM retention_binding
         WHERE is_active
           AND org_id IS NULL
           AND data_category = ANY(${pgArray(categories, "text[]")})
         ORDER BY data_category, table_name
      `),
    );

    const perTable: { table: string; rows: number }[] = [];
    const errors: string[] = [];
    let rowsDeleted = 0;

    for (const b of bindings) {
      try {
        // org_id = NULL → across all tenants. The age condition is
        // determined by the database function, not by this job.
        const rows = await db.execute(sql`
          SELECT public.retention_purge_table(
            ${b.id}::bigint, NULL::uuid, NULL::int, ${dryRun}
          ) AS n
        `);
        const n = Number(unwrap<{ n: number }>(rows)[0]?.n ?? 0);
        rowsDeleted += n;
        perTable.push({ table: b.table_name, rows: n });
      } catch (err) {
        errors.push(
          `${b.table_name}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    if (errors.length > 0) {
      throw new Error(
        `retention-access-logs: ${errors.length} table(s) failed — ${errors.join("; ")}`,
      );
    }

    return { bindings: bindings.length, rowsDeleted, perTable, dryRun };
  },
);
