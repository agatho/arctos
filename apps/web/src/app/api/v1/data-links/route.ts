import { db, dataLink, workflowEntityExists } from "@grc/db";
import { createDataLinkSchema } from "@grc/shared";
import { count, desc, eq } from "drizzle-orm";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { at, readJsonBody } from "@/lib/admin-workflows";
import {
  checkAndRecordDataLink,
  moduleOfEntityType,
  toDataLinkDtos,
} from "@/lib/data-links";
import { problem } from "@/lib/api-errors";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] Live data links — a field of one record linked to a field of
// another (reference, aggregate, mirror), with an integrity check.

// GET /api/v1/data-links — links plus the four KPIs of the page in `stats`
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const { page, limit, offset } = paginate(req);
  const where = eq(dataLink.orgId, ctx.orgId);

  const [rows, [{ value: total }], all] = await Promise.all([
    db
      .select()
      .from(dataLink)
      .where(where)
      .orderBy(desc(dataLink.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(dataLink).where(where),
    db
      .select({
        sourceType: dataLink.sourceType,
        targetType: dataLink.targetType,
        isActive: dataLink.isActive,
        isBidirectional: dataLink.isBidirectional,
        lastCheckedAt: dataLink.lastCheckedAt,
      })
      .from(dataLink)
      .where(where),
  ]);

  const active = all.filter((l) => l.isActive);
  const modules = new Set<string>();
  for (const l of active) {
    modules.add(moduleOfEntityType(l.sourceType));
    modules.add(moduleOfEntityType(l.targetType));
  }
  const lastSync = all.reduce<Date | null>(
    (latest, l) =>
      l.lastCheckedAt && (!latest || l.lastCheckedAt > latest)
        ? l.lastCheckedAt
        : latest,
    null,
  );

  return Response.json({
    data: await toDataLinkDtos(db, ctx, rows),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    stats: {
      activeLinks: active.length,
      bidirectional: active.filter((l) => l.isBidirectional).length,
      modulesLinked: modules.size,
      lastSync,
    },
  });
});

// POST /api/v1/data-links — create a link and check it right away
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const body = createDataLinkSchema.parse(await readJsonBody(req));
  const [sourceExists, targetExists] = await Promise.all([
    workflowEntityExists(db, ctx.orgId, body.sourceType, body.sourceId),
    workflowEntityExists(db, ctx.orgId, body.targetType, body.targetId),
  ]);
  if (!sourceExists || !targetExists) {
    return problem.validation({
      ...at(req),
      detail: "Both linked records must exist in this organisation",
      errors: [
        ...(sourceExists ? [] : [{ path: "sourceId", message: "Not found" }]),
        ...(targetExists ? [] : [{ path: "targetId", message: "Not found" }]),
      ],
    });
  }

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(dataLink)
      .values({
        orgId: ctx.orgId,
        sourceType: body.sourceType,
        sourceId: body.sourceId,
        sourceField: body.sourceField,
        targetType: body.targetType,
        targetId: body.targetId,
        targetField: body.targetField,
        linkType: body.linkType,
        isBidirectional: body.isBidirectional,
        isActive: true,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      .returning();
    return row ? checkAndRecordDataLink(tx, ctx, row) : null;
  });
  if (!created) {
    return problem.internal({ ...at(req), detail: "The link was not stored" });
  }
  const [dto] = await toDataLinkDtos(db, ctx, [created]);
  return Response.json({ data: dto }, { status: 201 });
});
