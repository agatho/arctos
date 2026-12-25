import { db, xbrlTaxonomy, xbrlTag, xbrlTaggingInstance } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, count, eq } from "drizzle-orm";
import { updateXbrlTaxonomySchema } from "@grc/shared";
import { withAuth, requirePlatformAdmin } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import {
  conflict,
  notFound,
  readJsonBody,
  validationFailed,
} from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

type Params = { params: Promise<{ id: string }> };

async function loadTaxonomy(id: string) {
  const [row] = await db
    .select()
    .from(xbrlTaxonomy)
    .where(eq(xbrlTaxonomy.id, id));
  return row;
}

// [OP-474] GET /api/v1/xbrl/taxonomies/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const row = await loadTaxonomy(id);
  if (!row) return notFound("XBRL taxonomy");

  const [{ value: elementCount }] = await db
    .select({ value: count() })
    .from(xbrlTag)
    .where(eq(xbrlTag.taxonomyId, id));

  return Response.json({
    data: { ...row, standard: row.taxonomyType, elementCount },
  });
});

// PUT /api/v1/xbrl/taxonomies/:id — platform administrators only.
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const platformCheck = await requirePlatformAdmin(ctx);
  if (platformCheck) return platformCheck;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = updateXbrlTaxonomySchema.safeParse(await readJsonBody(req));
  if (!body.success) return validationFailed(body.error);

  const existing = await loadTaxonomy(id);
  if (!existing) return notFound("XBRL taxonomy");

  const [updated] = await db
    .update(xbrlTaxonomy)
    .set(body.data)
    .where(eq(xbrlTaxonomy.id, id))
    .returning();

  return Response.json({
    data: { ...updated, standard: updated.taxonomyType },
  });
});

// DELETE /api/v1/xbrl/taxonomies/:id — platform administrators only, and only
// while no tagging refers to it; a taxonomy in use is deactivated instead.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const platformCheck = await requirePlatformAdmin(ctx);
  if (platformCheck) return platformCheck;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const existing = await loadTaxonomy(id);
  if (!existing) return notFound("XBRL taxonomy");

  // RLS shows this organisation's tagging only; the foreign key
  // (xbrl_tagging_instance.taxonomy_id) refuses the delete for any other.
  const [used] = await db
    .select({ id: xbrlTaggingInstance.id })
    .from(xbrlTaggingInstance)
    .where(
      and(
        eq(xbrlTaggingInstance.taxonomyId, id),
        eq(xbrlTaggingInstance.orgId, ctx.orgId),
      ),
    )
    .limit(1);
  if (used) {
    return conflict("The taxonomy is in use; deactivate it instead");
  }

  await db.delete(xbrlTaxonomy).where(eq(xbrlTaxonomy.id, id));
  return Response.json({ data: { id, deleted: true } });
});
