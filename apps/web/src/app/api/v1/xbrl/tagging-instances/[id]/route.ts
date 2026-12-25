import { xbrlTaggingInstance } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { updateXbrlTaggingInstanceSchema } from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import { loadTaggingInstance } from "@/lib/xbrl-tagging";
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

// [OP-474] GET /api/v1/xbrl/tagging-instances/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const row = await loadTaggingInstance(ctx.orgId, id);
  if (!row) return notFound("Tagging instance");

  return Response.json({ data: { ...row.instance, ...row.tag } });
});

// PUT /api/v1/xbrl/tagging-instances/:id — drafts only.
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = updateXbrlTaggingInstanceSchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);

  const row = await loadTaggingInstance(ctx.orgId, id);
  if (!row) return notFound("Tagging instance");
  if (row.instance.status !== "draft") {
    return conflict("Only a draft fact can be edited");
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [r] = await tx
      .update(xbrlTaggingInstance)
      .set({ ...body.data, taggedBy: ctx.userId, taggedAt: new Date() })
      .where(
        and(
          eq(xbrlTaggingInstance.id, id),
          eq(xbrlTaggingInstance.orgId, ctx.orgId),
        ),
      )
      .returning();
    return r;
  });

  return Response.json({ data: updated });
});

// DELETE /api/v1/xbrl/tagging-instances/:id — a validated or final fact stays.
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const row = await loadTaggingInstance(ctx.orgId, id);
  if (!row) return notFound("Tagging instance");
  if (row.instance.status === "validated" || row.instance.status === "final") {
    return conflict("A validated or final fact cannot be deleted");
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(xbrlTaggingInstance)
      .where(
        and(
          eq(xbrlTaggingInstance.id, id),
          eq(xbrlTaggingInstance.orgId, ctx.orgId),
        ),
      );
  });

  return Response.json({ data: { id, deleted: true } });
});
