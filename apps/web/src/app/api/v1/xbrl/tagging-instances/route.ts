import {
  db,
  document,
  esefFiling,
  xbrlTag,
  xbrlTaxonomy,
  xbrlTaggingInstance,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  createXbrlTaggingInstanceSchema,
  listXbrlTaggingInstancesQuerySchema,
} from "@grc/shared";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { parseQueryParams } from "@/lib/query-schema";
import {
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] XBRL tagging instances — the organisation's facts: a taxonomy
// element, its value and its context (period, entity, unit). `reportId`
// links a fact to an ESEF filing of the organisation.

// GET /api/v1/xbrl/tagging-instances
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = parseQueryParams(listXbrlTaggingInstancesQuerySchema, searchParams);
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );

  const conditions = [eq(xbrlTaggingInstance.orgId, ctx.orgId)];
  if (q.data.tagId)
    conditions.push(eq(xbrlTaggingInstance.tagId, q.data.tagId));
  if (q.data.taxonomyId)
    conditions.push(eq(xbrlTaggingInstance.taxonomyId, q.data.taxonomyId));
  if (q.data.status)
    conditions.push(eq(xbrlTaggingInstance.status, q.data.status));

  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: xbrlTaggingInstance.id,
        tagId: xbrlTaggingInstance.tagId,
        taxonomyId: xbrlTaggingInstance.taxonomyId,
        elementName: xbrlTag.elementName,
        labelEn: xbrlTag.labelEn,
        labelDe: xbrlTag.labelDe,
        dataType: xbrlTag.dataType,
        periodType: xbrlTag.periodType,
        taggedValue: xbrlTaggingInstance.taggedValue,
        contextPeriod: xbrlTaggingInstance.contextPeriod,
        contextEntity: xbrlTaggingInstance.contextEntity,
        unit: xbrlTaggingInstance.unit,
        decimals: xbrlTaggingInstance.decimals,
        isExtension: xbrlTaggingInstance.isExtension,
        reportId: xbrlTaggingInstance.reportId,
        documentId: xbrlTaggingInstance.documentId,
        status: xbrlTaggingInstance.status,
        taggedBy: xbrlTaggingInstance.taggedBy,
        taggedAt: xbrlTaggingInstance.taggedAt,
      })
      .from(xbrlTaggingInstance)
      .innerJoin(xbrlTag, eq(xbrlTaggingInstance.tagId, xbrlTag.id))
      .where(and(...conditions))
      .orderBy(desc(xbrlTaggingInstance.taggedAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(xbrlTaggingInstance)
      .where(and(...conditions)),
  ]);

  return Response.json({
    data: rows,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/xbrl/tagging-instances — tag a value with an element.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createXbrlTaggingInstanceSchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);
  const d = body.data;

  const [tag] = await db
    .select({
      id: xbrlTag.id,
      taxonomyId: xbrlTag.taxonomyId,
      isAbstract: xbrlTag.isAbstract,
      taxonomyActive: xbrlTaxonomy.isActive,
    })
    .from(xbrlTag)
    .innerJoin(xbrlTaxonomy, eq(xbrlTag.taxonomyId, xbrlTaxonomy.id))
    .where(eq(xbrlTag.id, d.tagId));
  if (!tag) return notFound("XBRL element");
  if (!tag.taxonomyActive || tag.isAbstract) {
    return Response.json(
      {
        error: tag.isAbstract
          ? "An abstract element cannot carry a value"
          : "The element belongs to an inactive taxonomy",
      },
      { status: 422 },
    );
  }

  if (d.reportId) {
    const [filing] = await db
      .select({ id: esefFiling.id })
      .from(esefFiling)
      .where(
        and(eq(esefFiling.id, d.reportId), eq(esefFiling.orgId, ctx.orgId)),
      );
    if (!filing) return notFound("ESEF filing");
  }
  if (d.documentId) {
    const [doc] = await db
      .select({ id: document.id })
      .from(document)
      .where(and(eq(document.id, d.documentId), eq(document.orgId, ctx.orgId)));
    if (!doc) return notFound("Document");
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(xbrlTaggingInstance)
      .values({
        orgId: ctx.orgId,
        taxonomyId: tag.taxonomyId,
        tagId: tag.id,
        taggedValue: d.taggedValue,
        contextPeriod: d.contextPeriod,
        contextEntity: d.contextEntity ?? null,
        unit: d.unit ?? null,
        decimals: d.decimals ?? null,
        isExtension: d.isExtension,
        reportId: d.reportId ?? null,
        documentId: d.documentId ?? null,
        taggedBy: ctx.userId,
        status: "draft",
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
