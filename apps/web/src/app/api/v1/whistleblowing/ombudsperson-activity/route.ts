// [OP-399] GET /api/v1/whistleblowing/ombudsperson-activity — what the
// ombudspersons of the organisation did with assigned cases, newest first.
// For the whistleblowing officer only; ?caseId and ?userId narrow it.

import { db, user, wbCase, wbOmbudspersonActivity } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, count, desc, eq, type SQL } from "drizzle-orm";
import { paginate, paginatedResponse, withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { invalidUuidParam, isUuidParam } from "@/lib/query-schema";

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("whistleblowing_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule(
    "whistleblowing",
    ctx.orgId,
    req.method,
  );
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const conditions: SQL[] = [eq(wbOmbudspersonActivity.orgId, ctx.orgId)];
  for (const [param, column] of [
    ["caseId", wbOmbudspersonActivity.caseId],
    ["userId", wbOmbudspersonActivity.ombudspersonUserId],
  ] as const) {
    const v = searchParams.get(param);
    if (!v) continue;
    if (!isUuidParam(v)) return invalidUuidParam(req, param);
    conditions.push(eq(column, v));
  }
  const where = and(...conditions);

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: wbOmbudspersonActivity.id,
        action: wbOmbudspersonActivity.action,
        caseId: wbOmbudspersonActivity.caseId,
        caseNumber: wbCase.caseNumber,
        ombudspersonUserId: wbOmbudspersonActivity.ombudspersonUserId,
        ombudspersonName: user.name,
        detail: wbOmbudspersonActivity.detail,
        createdAt: wbOmbudspersonActivity.createdAt,
      })
      .from(wbOmbudspersonActivity)
      .leftJoin(wbCase, eq(wbCase.id, wbOmbudspersonActivity.caseId))
      .leftJoin(user, eq(user.id, wbOmbudspersonActivity.ombudspersonUserId))
      .where(where)
      .orderBy(desc(wbOmbudspersonActivity.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(wbOmbudspersonActivity).where(where),
  ]);
  return paginatedResponse(rows, total, page, limit);
});
