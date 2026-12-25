import { db, finding, auditLog } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";

// [OP-472] GET /api/v1/findings/:id/status-history
//
// There is no status-history table, and there does not need to be one: every
// write to `finding` passes `audit_trigger()`, which stores the changed
// columns of an UPDATE as `{ "<column>": { "old": …, "new": … } }` in
// `audit_log.changes`, together with the acting user's name. A status change
// is exactly an update whose diff contains `status`. Reading it from the
// hash-chained audit log also means the history cannot be edited
// independently of the audit trail it is shown next to.
//
// Unlike /audit-log (admin, auditor, dpo), this is readable by everyone who
// may read the finding: it exposes only the status column, not the full
// change payload.

type IdCtx = { params: Promise<{ id: string }> };

interface StatusDiff {
  status?: { old?: unknown; new?: unknown };
}

const HISTORY_LIMIT = 200;

export const GET = withErrorHandler<IdCtx>(async function GET(req, { params }) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const id = requireUuidParam((await params).id);

  const [existing] = await db
    .select({ id: finding.id })
    .from(finding)
    .where(
      and(
        eq(finding.id, id),
        eq(finding.orgId, ctx.orgId),
        isNull(finding.deletedAt),
      ),
    );
  if (!existing) {
    return Response.json({ error: "Finding not found" }, { status: 404 });
  }

  const rows = await db
    .select({
      id: auditLog.id,
      changes: auditLog.changes,
      userName: auditLog.userName,
      userEmail: auditLog.userEmail,
      actionDetail: auditLog.actionDetail,
      metadata: auditLog.metadata,
      createdAt: auditLog.createdAt,
    })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.orgId, ctx.orgId),
        eq(auditLog.entityType, "finding"),
        eq(auditLog.entityId, id),
        eq(auditLog.action, "update"),
        sql`${auditLog.changes} -> 'status' IS NOT NULL`,
      ),
    )
    .orderBy(desc(auditLog.createdAt))
    .limit(HISTORY_LIMIT);

  const data = rows.flatMap((row) => {
    const diff = (row.changes ?? {}) as StatusDiff;
    const from = diff.status?.old;
    const to = diff.status?.new;
    if (typeof from !== "string" || typeof to !== "string" || from === to) {
      return [];
    }
    const reason =
      row.metadata &&
      typeof row.metadata === "object" &&
      typeof (row.metadata as { reason?: unknown }).reason === "string"
        ? (row.metadata as { reason: string }).reason
        : null;
    return [
      {
        id: row.id,
        fromStatus: from,
        toStatus: to,
        changedBy: row.userName ?? row.userEmail ?? null,
        changedAt:
          row.createdAt instanceof Date
            ? row.createdAt.toISOString()
            : String(row.createdAt),
        comment: reason || row.actionDetail || undefined,
      },
    ];
  });

  return Response.json({ data });
});
