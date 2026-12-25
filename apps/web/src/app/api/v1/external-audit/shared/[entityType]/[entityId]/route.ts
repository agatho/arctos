// [OP-401] GET /api/v1/external-audit/shared/[entityType]/[entityId] — the
// external auditor reads one record shared with them: only while the share
// is active, unexpired and not revoked, only the shared columns, and every
// read is recorded in external_auditor_activity.

import { db, externalAuditorShare } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq, gt, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  isSharableType,
  loadSharedEntity,
  recordExternalAuditorActivity,
} from "@/lib/external-audit-share";
import { invalidUuidParam, isUuidParam } from "@/lib/query-schema";

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ entityType: string; entityId: string }> },
) {
  const ctx = await withAuth("external_auditor");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { entityType, entityId } = await params;
  if (!isUuidParam(entityId)) return invalidUuidParam(req, "entityId");
  const notFound = () =>
    Response.json({ error: "Record not found" }, { status: 404 });
  if (!isSharableType(entityType)) return notFound();

  const [share] = await db
    .select({ id: externalAuditorShare.id })
    .from(externalAuditorShare)
    .where(
      and(
        eq(externalAuditorShare.orgId, ctx.orgId),
        eq(externalAuditorShare.externalUserId, ctx.userId),
        eq(externalAuditorShare.entityType, entityType),
        eq(externalAuditorShare.entityId, entityId),
        eq(externalAuditorShare.isActive, true),
        isNull(externalAuditorShare.revokedAt),
        gt(externalAuditorShare.expiresAt, new Date()),
      ),
    );
  if (!share) return notFound();

  const record = await loadSharedEntity(ctx.orgId, entityType, entityId);
  if (!record) return notFound();
  await recordExternalAuditorActivity(
    ctx.orgId,
    ctx.userId,
    "view",
    entityType,
    entityId,
    { shareId: share.id },
  );
  return Response.json({ data: { entityType, ...record } });
});
