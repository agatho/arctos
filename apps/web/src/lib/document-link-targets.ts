// [OP-530] The records a document can be linked to, by type: their titles
// for the links list, and a title search for the link dialog.
//
// The link dialog used to ask for the target record's UUID. It now searches
// the records of the chosen type here, and the links list shows each linked
// record's title instead of the first eight characters of its id. Reads go
// through the request's org-pinned connection (row-level security) and are
// filtered by organisation as well; soft-deleted records are left out.

import {
  asset,
  audit,
  auditChecklist,
  auditEvidence,
  bcp,
  biaAssessment,
  contract,
  control,
  db,
  dpia,
  finding,
  process,
  risk,
  ropaEntry,
  securityIncident,
  vendor,
} from "@grc/db";
import type { DocumentLinkEntityType } from "@grc/shared";
import {
  and,
  asc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
} from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";

interface TargetTable {
  table: PgTable;
  id: AnyPgColumn;
  orgId: AnyPgColumn;
  title: AnyPgColumn;
  deletedAt?: AnyPgColumn;
  /** The audit a checklist or evidence item belongs to, shown as context. */
  auditId?: AnyPgColumn;
}

const TARGETS: Record<DocumentLinkEntityType, TargetTable> = {
  risk: {
    table: risk,
    id: risk.id,
    orgId: risk.orgId,
    title: risk.title,
    deletedAt: risk.deletedAt,
  },
  control: {
    table: control,
    id: control.id,
    orgId: control.orgId,
    title: control.title,
    deletedAt: control.deletedAt,
  },
  finding: {
    table: finding,
    id: finding.id,
    orgId: finding.orgId,
    title: finding.title,
    deletedAt: finding.deletedAt,
    auditId: finding.auditId,
  },
  asset: {
    table: asset,
    id: asset.id,
    orgId: asset.orgId,
    title: asset.name,
    deletedAt: asset.deletedAt,
  },
  process: {
    table: process,
    id: process.id,
    orgId: process.orgId,
    title: process.name,
    deletedAt: process.deletedAt,
  },
  vendor: {
    table: vendor,
    id: vendor.id,
    orgId: vendor.orgId,
    title: vendor.name,
    deletedAt: vendor.deletedAt,
  },
  audit: {
    table: audit,
    id: audit.id,
    orgId: audit.orgId,
    title: audit.title,
    deletedAt: audit.deletedAt,
  },
  audit_checklist: {
    table: auditChecklist,
    id: auditChecklist.id,
    orgId: auditChecklist.orgId,
    title: auditChecklist.name,
    auditId: auditChecklist.auditId,
  },
  audit_evidence: {
    table: auditEvidence,
    id: auditEvidence.id,
    orgId: auditEvidence.orgId,
    title: auditEvidence.title,
    auditId: auditEvidence.auditId,
  },
  incident: {
    table: securityIncident,
    id: securityIncident.id,
    orgId: securityIncident.orgId,
    title: securityIncident.title,
    deletedAt: securityIncident.deletedAt,
  },
  bia_assessment: {
    table: biaAssessment,
    id: biaAssessment.id,
    orgId: biaAssessment.orgId,
    title: biaAssessment.name,
  },
  bcp: {
    table: bcp,
    id: bcp.id,
    orgId: bcp.orgId,
    title: bcp.title,
    deletedAt: bcp.deletedAt,
  },
  ropa_entry: {
    table: ropaEntry,
    id: ropaEntry.id,
    orgId: ropaEntry.orgId,
    title: ropaEntry.title,
    deletedAt: ropaEntry.deletedAt,
  },
  dpia: {
    table: dpia,
    id: dpia.id,
    orgId: dpia.orgId,
    title: dpia.title,
    deletedAt: dpia.deletedAt,
  },
  contract: {
    table: contract,
    id: contract.id,
    orgId: contract.orgId,
    title: contract.title,
    deletedAt: contract.deletedAt,
  },
};

/** At most this many search hits are returned. */
const SEARCH_LIMIT = 25;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isTargetType(type: string): type is DocumentLinkEntityType {
  return Object.prototype.hasOwnProperty.call(TARGETS, type);
}

/** A finding raised in an audit: the auditor's limit (document-link-access). */
const AUDIT_FINDING: SQL = or(
  isNotNull(finding.auditId),
  eq(finding.source, "audit"),
)!;

interface TargetRow {
  id: string;
  title: string;
  auditId: string | null;
}

async function auditTitles(
  orgId: string,
  ids: string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: audit.id, title: audit.title })
    .from(audit)
    .where(and(eq(audit.orgId, orgId), inArray(audit.id, ids)));
  return new Map(rows.map((r) => [r.id, r.title]));
}

async function selectTargets(
  cfg: TargetTable,
  where: SQL[],
  limit?: number,
): Promise<TargetRow[]> {
  const query = db
    .select({
      id: cfg.id,
      title: cfg.title,
      auditId: cfg.auditId ?? cfg.id,
    })
    .from(cfg.table)
    .where(and(...where, ...(cfg.deletedAt ? [isNull(cfg.deletedAt)] : [])))
    .orderBy(asc(cfg.title));
  const rows = (await (limit ? query.limit(limit) : query)) as Array<{
    id: string;
    title: string;
    auditId: string | null;
  }>;
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    auditId: cfg.auditId ? r.auditId : null,
  }));
}

/** One search hit: the record, and the audit it belongs to, if any. */
interface LinkTarget {
  id: string;
  title: string;
  auditTitle: string | null;
}

/**
 * Records of `entityType` whose title contains `search` (case-insensitive),
 * or the record with that id. `auditOnly` (an auditor without another
 * linking role) narrows findings to the ones raised in an audit.
 */
export async function searchLinkTargets(
  orgId: string,
  entityType: DocumentLinkEntityType,
  search: string,
  auditOnly: boolean,
): Promise<LinkTarget[]> {
  const cfg = TARGETS[entityType];
  const where: SQL[] = [eq(cfg.orgId, orgId)];
  const term = search.trim();
  if (term) {
    const pattern = `%${term.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push(
      UUID.test(term)
        ? or(eq(cfg.id, term), ilike(cfg.title, pattern))!
        : ilike(cfg.title, pattern),
    );
  }
  if (auditOnly && entityType === "finding") where.push(AUDIT_FINDING);
  const rows = await selectTargets(cfg, where, SEARCH_LIMIT);
  const audits = await auditTitles(orgId, [
    ...new Set(rows.flatMap((r) => (r.auditId ? [r.auditId] : []))),
  ]);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    auditTitle: r.auditId ? (audits.get(r.auditId) ?? null) : null,
  }));
}

/**
 * Titles of the linked records, keyed `${entityType}:${entityId}`. A record
 * of an unknown type, a deleted one or one of another organisation has none.
 */
export async function linkTargetTitles(
  orgId: string,
  links: Array<{ entityType: string; entityId: string }>,
): Promise<Map<string, string>> {
  const byType = new Map<DocumentLinkEntityType, string[]>();
  for (const l of links) {
    if (!isTargetType(l.entityType) || !UUID.test(l.entityId)) continue;
    byType.set(l.entityType, [...(byType.get(l.entityType) ?? []), l.entityId]);
  }
  const titles = new Map<string, string>();
  for (const [type, ids] of byType) {
    const cfg = TARGETS[type];
    const rows = await selectTargets(cfg, [
      eq(cfg.orgId, orgId),
      inArray(cfg.id, [...new Set(ids)]),
    ]);
    for (const r of rows) titles.set(`${type}:${r.id}`, r.title);
  }
  return titles;
}

/** Ids among `ids` of findings raised in an audit. */
export async function auditFindingIds(
  orgId: string,
  ids: string[],
): Promise<Set<string>> {
  const valid = [...new Set(ids.filter((id) => UUID.test(id)))];
  if (valid.length === 0) return new Set();
  const rows = await db
    .select({ id: finding.id })
    .from(finding)
    .where(
      and(eq(finding.orgId, orgId), inArray(finding.id, valid), AUDIT_FINDING),
    );
  return new Set(rows.map((r) => r.id));
}
