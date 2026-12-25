import { db, dataLink } from "@grc/db";
import { updateDataLinkSchema } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { at, readJsonBody } from "@/lib/admin-workflows";
import { toDataLinkDtos } from "@/lib/data-links";
import { problem } from "@/lib/api-errors";
import { requireUuidParam } from "@/lib/param-validation";
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-470] One data link.

type Params = { params: Promise<{ id: string }> };

// PATCH /api/v1/data-links/:id — switch a link on or off, or change its
// direction. Which records and fields it joins is fixed: a different pair
// is a different link.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);
  const body = updateDataLinkSchema.parse(await readJsonBody(req));

  const updated = await withAuditContext(ctx, async (tx) => {
    const [saved] = await tx
      .update(dataLink)
      .set({
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.isBidirectional !== undefined
          ? { isBidirectional: body.isBidirectional }
          : {}),
        updatedAt: new Date(),
        updatedBy: ctx.userId,
      })
      .where(and(eq(dataLink.id, id), eq(dataLink.orgId, ctx.orgId)))
      .returning();
    return saved;
  });
  if (!updated) {
    return problem.notFound({ ...at(req), detail: "Data link not found" });
  }
  const [dto] = await toDataLinkDtos(db, ctx, [updated]);
  return Response.json({ data: dto });
});

// DELETE /api/v1/data-links/:id
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const id = requireUuidParam((await params).id);

  const deleted = await withAuditContext(ctx, async (tx) =>
    tx
      .delete(dataLink)
      .where(and(eq(dataLink.id, id), eq(dataLink.orgId, ctx.orgId)))
      .returning({ id: dataLink.id }),
  );
  if (deleted.length === 0) {
    return problem.notFound({ ...at(req), detail: "Data link not found" });
  }
  return Response.json({ data: { id, deleted: true } });
});
