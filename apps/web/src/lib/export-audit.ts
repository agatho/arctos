// Evidence trail for data exports — ARCTOS-FULL-2026-08-31 · WP8 · S07-14
//
// Finding, three parts:
//
//  1. **Wrong PII flag.** Both export routes wrote
//     `containsPersonalData: ["ropa_entry","incident"].includes(entityType)`.
//     Exportable, however, are `risk, control, asset, vendor, contract,
//     incident, process, ropa_entry, bia, finding`, and according to the
//     entity registry their export columns include, among others,
//     `owner_email`, `contact_person`, `reporter_email`,
//     `responsible_email`, `tax_id` and `legal_name`. An export of 5,000
//     risks with every owner email address was logged as
//     `contains_personal_data = false` — exactly the column a DPO later
//     filters by. Here the flag is derived from the columns actually
//     exported.
//
//  2. **Logging not binding.** Every write operation sat inside
//     `try { … } catch (logErr) { console.error(…) }`. If logging failed,
//     the export was delivered anyway — the classic insider exfiltration
//     path without evidence. `logExportOrThrow()` makes the export fail
//     instead of the evidence.
//
//  3. **`data_export_log.ip_address` was set by no route** and was
//     always NULL.
//
// Not solved here: 19 of the 25 export routes do not log at all. This
// module is the common entry point for that; the affected routes are owned
// by other packages and are listed in /work/audit/remediation/WP8.md under
// the heading for needs from other packages.

import { db, dataExportLog } from "@grc/db";
import { getEntityDefinition } from "./import-export/entity-registry";

import { log } from "@/lib/logger";
/**
 * Roles that may trigger an export containing personal data.
 *
 * For the BULK export, WP3 defined `BULK_EXPORT_ROLES`
 * (admin, dpo, compliance_officer). A SINGLE export is the weaker
 * operation — there the responsible second-line roles are added, because
 * a risk manager must be able to export their risks. What stays excluded
 * are the pure read and guest roles: exactly the ones the finding was
 * about ("`viewer` too").
 *
 * The three roles from `BULK_EXPORT_ROLES` are deliberately written here as
 * literals and NOT imported from `@grc/auth`: this module is loaded by every
 * export route, and the two auto-generated smoke suites mock `@grc/auth`
 * with a factory without this export — vitest 4 then throws while loading
 * the module (the same trap WP3 describes in its handover note).
 * `packages/auth` remains the source of truth; the test
 * `export-roles-superset` keeps both lists aligned.
 */
export const PERSONAL_EXPORT_ROLES: readonly string[] = [
  "admin",
  "dpo",
  "compliance_officer",
  "risk_manager",
  "control_owner",
  "process_owner",
  "auditor",
  "ciso",
  "vendor_manager",
  "bcm_manager",
  "contract_manager",
  "quality_manager",
  "esg_manager",
  "security_analyst",
  "department_head",
];

export function mayExportPersonalData(
  roles: readonly string[] | undefined,
): boolean {
  return (roles ?? []).some((r) => PERSONAL_EXPORT_ROLES.includes(r));
}

/**
 * Column names that can carry personal data. Deliberately the same naming
 * pattern as `pii_key_class()` in migration 0427, so that the assessment
 * in the database and in the application does not diverge.
 *
 * Two groups:
 *  - direct identifiers (email, phone, name, address, identifiers)
 *  - free text. The audit's PII inventory lists 418 free-text columns as
 *    "PII possible"; in a GRC product (risk descriptions, incident
 *    accounts, audit notes) that is the rule, not the exception. An export
 *    of 5,000 risk descriptions must not appear in the evidence as free of
 *    personal data.
 *
 * Note on the location cited in the report: it names `owner_email`
 * (risk :74) as an export column. In fact the field is in the IMPORT list
 * of the entity registry; the `exportColumns` of `risk` do not include it.
 * That does not change the result — `description` and `department` are
 * exported too, and both are free text.
 */
const PII_COLUMN_PATTERN =
  /(email|e_mail|phone|mobile|_name$|^name$|contact_person|owner|responsible|reporter|assignee|signer|author|tax_id|vat|iban|address|street|postal|zip|city|birth|national_id|passport|ip_address|user_agent|^description$|^notes?$|^comment$|^content$|^resolution$|^message$|^detail$|^details$|^department$|beschreibung|notiz|kommentar|abteilung)/i;

/** Entity types that are personal data as a whole. */
const ALWAYS_PERSONAL = new Set([
  "ropa_entry",
  "incident",
  "user",
  "employee",
  "training_record",
  "access_log",
  "dsr",
  "dsar_request",
  "wb_report",
  "wb_case",
]);

/**
 * Derives from the entity registry whether an export contains personal
 * data — instead of from a two-element literal list.
 */
export function exportContainsPersonalData(entityType: string): boolean {
  if (ALWAYS_PERSONAL.has(entityType)) return true;
  const def = getEntityDefinition(entityType);
  if (!def) return true; // when in doubt, flag as personal data
  return def.exportColumns.some(
    (c) => PII_COLUMN_PATTERN.test(c.key) || PII_COLUMN_PATTERN.test(c.header),
  );
}

export function anyExportContainsPersonalData(
  entityTypes: readonly string[],
): boolean {
  return entityTypes.some(exportContainsPersonalData);
}

/**
 * The client IP for the evidence. Deliberately without its own trusted-proxy
 * logic: `getClientIp()` from `lib/rate-limit.ts` belongs to WP9 and is
 * currently being extended there with hop counting (S02-09/S10-05). Until
 * then the value is usable for the evidence, not for an access decision —
 * here it is only logged, never evaluated.
 */
export function clientIpForAudit(req: Request): string | null {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip");
}

/** Values of the DB enum `export_type`. */
export type ExportType =
  | "pdf_report"
  | "excel_export"
  | "csv_export"
  | "evidence_download"
  | "bulk_export"
  | "api_extract"
  | "audit_report"
  | "emergency_handbook";

export interface ExportLogEntry {
  orgId: string;
  userId: string;
  exportType: ExportType;
  entityType: string;
  description: string;
  recordCount: number;
  fileName: string;
  /** Overrides the derivation from the registry when set. */
  containsPersonalData?: boolean;
  ipAddress?: string | null;
}

export class ExportNotLoggedError extends Error {
  constructor(cause: unknown) {
    super(
      "The export could not be recorded in data_export_log and was therefore not delivered.",
    );
    this.name = "ExportNotLoggedError";
    this.cause = cause;
  }
}

/**
 * Writes the export evidence. Throws if that fails — the caller must then
 * abort the export.
 *
 * `data_export_log` is append-only (rules) and FORCE RLS with org
 * isolation (S07-27); where something is logged, the entry cannot be
 * tampered with. That is exactly why writing it must not be optional.
 */
export async function logExportOrThrow(entry: ExportLogEntry): Promise<void> {
  try {
    await db.insert(dataExportLog).values({
      orgId: entry.orgId,
      userId: entry.userId,
      exportType: entry.exportType,
      entityType: entry.entityType,
      description: entry.description,
      recordCount: entry.recordCount,
      containsPersonalData:
        entry.containsPersonalData ??
        anyExportContainsPersonalData(entry.entityType.split(",")),
      fileName: entry.fileName,
      ipAddress: entry.ipAddress ?? null,
    });
  } catch (err) {
    log.error(
      "[export-audit] data_export_log write failed — refusing to deliver the export",
      { err },
    );
    throw new ExportNotLoggedError(err);
  }
}
