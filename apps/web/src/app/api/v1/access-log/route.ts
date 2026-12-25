import { db, accessLog } from "@grc/db";
import { and, desc, eq, sql, count } from "drizzle-orm";
import { withAuth, paginate, paginatedResponse } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/access-log — Login events (org admin, org-scoped)
//
// F-03 (MEDIUM): previously returned EVERY tenant's login attempts / IPs /
// emails to any org admin, because access_log had no org_id and the query
// was unfiltered. It is now scoped to the caller's org: `org_id = ctx.orgId`.
//
// Org-less rows (org_id IS NULL — failed logins of unknown emails, multi-org
// users) are intentionally NOT returned here: the eq() filter excludes NULL.
// There is no cross-tenant platform-admin role in the standard RBAC model
// (`admin` is org-scoped), so those events are reviewed at the DB level only,
// consistent with the append-only-log design shared with audit_log.
export const GET = withErrorHandler(async function GET(req: Request) {
  // [OP-523] The auditor (third line) reads the access log too.
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);

  const conditions = [eq(accessLog.orgId, ctx.orgId)];

  const eventType = searchParams.get("event_type");
  if (eventType) {
    conditions.push(
      sql`${accessLog.eventType} = ${eventType}::access_event_type`,
    );
  }

  const where = and(...conditions);

  const [items, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(accessLog)
      .where(where)
      .orderBy(desc(accessLog.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(accessLog).where(where),
  ]);

  return paginatedResponse(items, total, page, limit);
});
