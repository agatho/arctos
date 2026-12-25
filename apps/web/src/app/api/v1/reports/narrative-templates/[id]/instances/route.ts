import { db, narrativeInstance } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq, sql } from "drizzle-orm";
import { withAuth, paginate } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import { loadNarrativeTemplate } from "@/lib/narrative-template";
import { notFound } from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] GET /api/v1/reports/narrative-templates/:id/instances — the texts
// rendered from a template, newest first.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const { page, limit, offset } = paginate(req);

  const template = await loadNarrativeTemplate(ctx.orgId, id);
  if (!template) return notFound("Narrative template");

  const where = and(
    eq(narrativeInstance.templateId, id),
    eq(narrativeInstance.orgId, ctx.orgId),
  );
  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(narrativeInstance)
      .where(where)
      .orderBy(desc(narrativeInstance.createdAt))
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(narrativeInstance)
      .where(where),
  ]);

  return Response.json({
    data: rows,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});
