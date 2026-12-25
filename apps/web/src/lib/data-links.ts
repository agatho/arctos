// [OP-470] Live data links: integrity check and the shape the page reads.

import {
  dataLink,
  lookupWorkflowEntityLabels,
  readWorkflowEntityField,
  type WorkflowSqlExecutor,
} from "@grc/db";
import {
  dataLinkCheckOutcome,
  type DataLinkCheckCode,
  WORKFLOW_ENTITIES,
  workflowFieldKind,
  type WorkflowEntityType,
} from "@grc/shared";
import { and, eq } from "drizzle-orm";
import type { ApiContext } from "@/lib/api";
import type { DbReader, DbTransaction } from "@/lib/db-types";

type DataLinkRow = typeof dataLink.$inferSelect;

function isAddressable(
  type: string,
  field: string,
): type is WorkflowEntityType {
  return (
    type in WORKFLOW_ENTITIES &&
    workflowFieldKind(type as WorkflowEntityType, field) !== null
  );
}

/**
 * Check one link: both records still exist, both fields are readable, and a
 * mirror link's two values agree.
 */
async function checkDataLink(
  exec: WorkflowSqlExecutor,
  orgId: string,
  link: DataLinkRow,
): Promise<{ status: "ok" | "error"; message: DataLinkCheckCode | null }> {
  // [OP-478] Codes, translated by the page (see DATA_LINK_CHECK_CODES).
  if (!isAddressable(link.sourceType, link.sourceField)) {
    return { status: "error", message: "source_field_not_addressable" };
  }
  if (!isAddressable(link.targetType, link.targetField)) {
    return { status: "error", message: "target_field_not_addressable" };
  }
  const [source, target] = await Promise.all([
    readWorkflowEntityField(
      exec,
      orgId,
      link.sourceType as WorkflowEntityType,
      link.sourceId,
      link.sourceField,
    ),
    readWorkflowEntityField(
      exec,
      orgId,
      link.targetType as WorkflowEntityType,
      link.targetId,
      link.targetField,
    ),
  ]);
  return dataLinkCheckOutcome({
    linkType: link.linkType,
    sourceFound: source.found,
    targetFound: target.found,
    sourceValue: source.value,
    targetValue: target.value,
    // [OP-478] Compare by field kind, not by the driver's representation.
    kind: workflowFieldKind(
      link.sourceType as WorkflowEntityType,
      link.sourceField,
    ),
  });
}

/** Check `link` and store the outcome on it. */
export async function checkAndRecordDataLink(
  tx: DbTransaction,
  ctx: ApiContext,
  link: DataLinkRow,
): Promise<DataLinkRow> {
  const outcome = await checkDataLink(tx, ctx.orgId, link);
  const now = new Date();
  const [saved] = await tx
    .update(dataLink)
    .set({
      lastCheckedAt: now,
      lastCheckStatus: outcome.status,
      lastCheckMessage: outcome.message,
    })
    .where(and(eq(dataLink.id, link.id), eq(dataLink.orgId, ctx.orgId)))
    .returning();
  return saved ?? link;
}

function dataLinkStatus(row: DataLinkRow): "active" | "inactive" | "error" {
  if (!row.isActive) return "inactive";
  return row.lastCheckStatus === "error" ? "error" : "active";
}

export async function toDataLinkDtos(
  reader: DbReader,
  ctx: ApiContext,
  rows: readonly DataLinkRow[],
) {
  const labels = await lookupWorkflowEntityLabels(reader, ctx.orgId, [
    ...rows.map((r) => ({ entityType: r.sourceType, entityId: r.sourceId })),
    ...rows.map((r) => ({ entityType: r.targetType, entityId: r.targetId })),
  ]);
  return rows.map((row) => ({
    id: row.id,
    sourceType: row.sourceType,
    sourceId: row.sourceId,
    sourceName: labels.get(`${row.sourceType}:${row.sourceId}`) ?? null,
    sourceField: row.sourceField,
    targetType: row.targetType,
    targetId: row.targetId,
    targetName: labels.get(`${row.targetType}:${row.targetId}`) ?? null,
    targetField: row.targetField,
    linkType: row.linkType,
    bidirectional: row.isBidirectional ?? false,
    isActive: row.isActive,
    status: dataLinkStatus(row),
    lastCheckedAt: row.lastCheckedAt,
    lastCheckMessage: row.lastCheckMessage,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

/** Module (or "platform") an entity type belongs to, for the KPI. */
export function moduleOfEntityType(type: string): string {
  const def = WORKFLOW_ENTITIES[type as WorkflowEntityType];
  return def ? (def.module ?? "platform") : type;
}
