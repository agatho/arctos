// [OP-401] GET /api/v1/external-audit/activity — what external auditors
// read, newest first. For admin, internal audit and compliance.

import { db, externalAuditorActivity, user } from "@grc/db";
import { requireModule } from "@grc/auth";
import { count, desc, eq } from "drizzle-orm";
import { paginate, paginatedResponse, withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset } = paginate(req);
  const where = eq(externalAuditorActivity.orgId, ctx.orgId);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: externalAuditorActivity.id,
        externalUserName: user.name,
        action: externalAuditorActivity.action,
        entityType: externalAuditorActivity.entityType,
        entityId: externalAuditorActivity.entityId,
        createdAt: externalAuditorActivity.createdAt,
      })
      .from(externalAuditorActivity)
      .leftJoin(user, eq(user.id, externalAuditorActivity.externalUserId))
      .where(where)
      .orderBy(desc(externalAuditorActivity.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(externalAuditorActivity).where(where),
  ]);
  return paginatedResponse(rows, total, page, limit);
});
