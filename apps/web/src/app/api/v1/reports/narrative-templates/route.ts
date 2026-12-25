import { db, narrativeTemplate } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  createNarrativeTemplateSchema,
  listNarrativeTemplatesQuerySchema,
  parseNarrativeContent,
} from "@grc/shared";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { parseQueryParams } from "@/lib/query-schema";
import { presentNarrativeTemplate } from "@/lib/narrative-template";
import { readJsonBody, validationFailed } from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] Narrative templates — report text with `{{TOKEN}}` placeholders,
// versioned, published before it can be rendered into a report.

// GET /api/v1/reports/narrative-templates
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const q = parseQueryParams(listNarrativeTemplatesQuerySchema, searchParams);
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );

  const conditions = [
    eq(narrativeTemplate.orgId, ctx.orgId),
    eq(narrativeTemplate.isActive, true),
  ];
  if (q.data.status)
    conditions.push(eq(narrativeTemplate.status, q.data.status));
  if (q.data.category)
    conditions.push(eq(narrativeTemplate.category, q.data.category));

  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(narrativeTemplate)
      .where(and(...conditions))
      .orderBy(desc(narrativeTemplate.updatedAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(narrativeTemplate)
      .where(and(...conditions)),
  ]);

  return Response.json({
    data: rows.map(presentNarrativeTemplate),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/reports/narrative-templates
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createNarrativeTemplateSchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);

  const { blocks, placeholders } = parseNarrativeContent(body.data.content);
  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(narrativeTemplate)
      .values({
        orgId: ctx.orgId,
        name: body.data.name,
        description: body.data.description ?? null,
        category: body.data.category,
        language: body.data.language,
        contentBlocks: blocks,
        placeholders,
        version: 1,
        status: "draft",
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json(
    { data: presentNarrativeTemplate(created) },
    { status: 201 },
  );
});
