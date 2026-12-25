import { db, auditLog } from "@grc/db";
import { eq, and, desc, sql, count, inArray, or, isNotNull } from "drizzle-orm";
import { withAuth, paginate } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/audit-log — Audit log with filters (admin, auditor, dpo)
//
// ADR-011 rev.2: supports hierarchical access via `includeDescendants=true`.
// When set, the query returns audit entries for ctx.orgId AND all descendant
// organizations reachable via the parent_org_id chain. The caller must have
// role `admin` or `auditor` AND must itself be in ctx.orgId. Descendant-access
// policy: a corporate parent sees metadata of child orgs but not sensitive
// payloads (the `changes` field is redacted for descendants unless the child
// org has explicitly shared it via `org_audit_sharing` — not implemented in
// this phase; for now the full row is returned for admins/auditors of the
// parent org in the hierarchy, matching the expectation that group-level
// oversight has full read).
//
// The whistleblowing_audit_log table is a separate relation and is NEVER
// returned by this endpoint — only the whistleblowing role can access it
// via /api/v1/whistleblowing/audit-log.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "auditor", "dpo");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset, searchParams } = paginate(req);

  const includeDescendants = searchParams.get("includeDescendants") === "true";

  // Resolve which org_ids this call is allowed to see.
  let orgIdScope: string[] = [ctx.orgId];

  if (includeDescendants) {
    // DPO role is not allowed to fan out to descendants — privacy boundary
    // is at the data controller (org) level, not group level.
    const roles =
      ctx.session.user.roles?.filter((r) => r.orgId === ctx.orgId) ?? [];
    const isHierarchyRole = roles.some(
      (r) => r.role === "admin" || r.role === "auditor",
    );
    if (!isHierarchyRole) {
      return Response.json(
        { error: "includeDescendants requires admin or auditor role" },
        { status: 403 },
      );
    }

    // [ARCTOS-FULL-2026-08-31 · OP-086] There used to be a recursive CTE over
    // `organization` here. Since migration 0392/0397 it can no longer
    // work: `organization` carries RLS with FORCE and a policy that
    // deliberately shows only the org's OWN row. The recursion step
    // `JOIN descendants d ON o.parent_org_id = d.id` therefore never finds a
    // child row under `grc_app` — the CTE returns exactly one ID, namely the
    // one that would be used without `includeDescendants` too. The parameter
    // was thus ineffective: it issued 403s (DPO/viewer), required a role
    // check and then changed nothing about the result. ADR-011 rev.2
    // promises something different from what the code did.
    //
    // `app_current_org_scope()` (migration 0396) is built for exactly this
    // case: SECURITY DEFINER with a fixed search_path, it bypasses the
    // `organization` RLS but returns exclusively orgs that hang BELOW the
    // org's own via `parent_org_id` (depth <= 32). Foreign orgs cannot be
    // slipped in, because `org_isolation_modify` forbids setting
    // `parent_org_id` on a foreign row. The SELECT policies of
    // `audit_log`/`access_log` use the same values — the route thus sees
    // exactly the set the database releases to it anyway, instead of
    // computing a second, narrower truth.
    const descendants = await db.execute<{ id: string }>(
      sql`SELECT id FROM public.app_current_org_scope() AS id`,
    );
    const descendantRows: { id: string }[] = Array.isArray(descendants)
      ? (descendants as { id: string }[])
      : [];
    orgIdScope = descendantRows.map((r) => r.id);
    // Defensive: always include the caller's own org, even if the recursive
    // CTE somehow returned nothing.
    if (!orgIdScope.includes(ctx.orgId)) orgIdScope.push(ctx.orgId);
  }

  const conditions =
    orgIdScope.length === 1
      ? [eq(auditLog.orgId, orgIdScope[0])]
      : [inArray(auditLog.orgId, orgIdScope)];

  // Accept both snake_case (legacy) and camelCase (current API convention).
  // Without the camelCase fallback the risk-detail history tab silently shows
  // every audit row in the org instead of just the risk's history (QA-005,
  // 2026-05-10).
  const entityType =
    searchParams.get("entityType") ?? searchParams.get("entity_type");
  if (entityType) conditions.push(eq(auditLog.entityType, entityType));

  const entityId =
    searchParams.get("entityId") ?? searchParams.get("entity_id");
  if (entityId) conditions.push(eq(auditLog.entityId, entityId));

  // QA-014 (2026-05-11): when no entity_type is requested, hide internal
  // bookkeeping tables from the response so the dashboard "recent changes"
  // widget shows actual user-visible activity instead of search-index
  // refreshes and audit-anchor housekeeping. Callers that explicitly want
  // these can opt back in with `?includeInternal=true`.
  const includeInternal = searchParams.get("includeInternal") === "true";
  if (!entityType && !includeInternal) {
    const INTERNAL_ENTITY_TYPES = [
      "search_index",
      "audit_anchor",
      "event_log",
      "module_config",
      "translation_status",
      "module_definition",
      "user_session",
      "session",
      // [OP-445] Mail delivery rows and the notifications behind them.
      "email_delivery",
      "notification",
    ];
    conditions.push(
      sql`${auditLog.entityType} NOT IN (${sql.join(
        INTERNAL_ENTITY_TYPES.map((t) => sql`${t}`),
        sql`, `,
      )})`,
    );
  }

  // [OP-445] `actor=user`: only changes a person made. The dashboard's "recent
  // changes" showed "System update email_delivery" and, after a seed, nothing
  // but catalogue imports; jobs and seeds write without a user.
  if (searchParams.get("actor") === "user") {
    conditions.push(isNotNull(auditLog.userId));
  }

  const action = searchParams.get("action");
  if (action)
    conditions.push(sql`${auditLog.action} = ${action}::audit_action`);

  const since = searchParams.get("since");
  if (since) conditions.push(sql`${auditLog.createdAt} >= ${since}`);

  const until = searchParams.get("until");
  if (until) conditions.push(sql`${auditLog.createdAt} <= ${until}`);

  const where = and(...conditions);

  const [items, [{ value: total }]] = await Promise.all([
    db
      .select()
      .from(auditLog)
      .where(where)
      .orderBy(desc(auditLog.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(auditLog).where(where),
  ]);

  return Response.json({
    data: items,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    scope: {
      orgId: ctx.orgId,
      includeDescendants,
      resolvedOrgIds: orgIdScope,
    },
  });
});

// Intentionally unused — left as a reference for future refinements.
void or;
