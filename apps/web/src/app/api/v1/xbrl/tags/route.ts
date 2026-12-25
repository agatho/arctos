import { db, xbrlTag, xbrlTaxonomy, xbrlTaggingInstance } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, asc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { listXbrlTagsQuerySchema, xbrlTagDisplayStatus } from "@grc/shared";
import { withAuth, paginate } from "@/lib/api";
import { parseQueryParams } from "@/lib/query-schema";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] GET /api/v1/xbrl/tags — the elements of the active taxonomies
// with this organisation's tagging status per element: open (not tagged),
// assigned (tagged, not yet validated), validated, faulty (a fact rejected).
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = parseQueryParams(listXbrlTagsQuerySchema, searchParams);
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );

  const conditions: SQL[] = [eq(xbrlTaxonomy.isActive, true)];
  if (q.data.taxonomyId)
    conditions.push(eq(xbrlTag.taxonomyId, q.data.taxonomyId));
  if (q.data.search) {
    const pattern = `%${q.data.search.replace(/[%_\\]/g, "\\$&")}%`;
    const match = or(
      ilike(xbrlTag.elementName, pattern),
      ilike(xbrlTag.labelEn, pattern),
      ilike(xbrlTag.labelDe, pattern),
    );
    if (match) conditions.push(match);
  }

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: xbrlTag.id,
        taxonomyId: xbrlTag.taxonomyId,
        elementName: xbrlTag.elementName,
        labelEn: xbrlTag.labelEn,
        labelDe: xbrlTag.labelDe,
        dataType: xbrlTag.dataType,
        periodType: xbrlTag.periodType,
        balanceType: xbrlTag.balanceType,
        isAbstract: xbrlTag.isAbstract,
        parentId: xbrlTag.parentId,
      })
      .from(xbrlTag)
      .innerJoin(xbrlTaxonomy, eq(xbrlTag.taxonomyId, xbrlTaxonomy.id))
      .where(and(...conditions))
      .orderBy(asc(xbrlTag.sortOrder), asc(xbrlTag.elementName))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(xbrlTag)
      .innerJoin(xbrlTaxonomy, eq(xbrlTag.taxonomyId, xbrlTaxonomy.id))
      .where(and(...conditions)),
  ]);

  const tagIds = rows.map((r) => r.id);
  const instances =
    tagIds.length === 0
      ? []
      : await db
          .select({
            tagId: xbrlTaggingInstance.tagId,
            status: xbrlTaggingInstance.status,
          })
          .from(xbrlTaggingInstance)
          .where(
            and(
              eq(xbrlTaggingInstance.orgId, ctx.orgId),
              inArray(xbrlTaggingInstance.tagId, tagIds),
            ),
          );
  const byTag = new Map<string, string[]>();
  for (const i of instances) {
    byTag.set(i.tagId, [...(byTag.get(i.tagId) ?? []), i.status]);
  }

  return Response.json({
    data: rows.map((r) => {
      const statuses = byTag.get(r.id) ?? [];
      return {
        ...r,
        status: xbrlTagDisplayStatus(statuses),
        instanceCount: statuses.length,
      };
    }),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});
