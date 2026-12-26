import {
  db,
  marketplaceListing,
  marketplacePublisher,
  toNumericInput,
} from "@grc/db";
import { eq, and } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { updateMktplaceListingSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { checkOrgRefs } from "@/lib/org-refs";

// GET /api/v1/marketplace/listings/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const [row] = await db
    .select()
    .from(marketplaceListing)
    .where(
      and(
        eq(marketplaceListing.id, id),
        eq(marketplaceListing.orgId, ctx.orgId),
      ),
    );
  if (!row) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: row });
});
// PATCH /api/v1/marketplace/listings/:id
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  // This route used to validate with the update schema of the extension
  // catalogue: none of its fields is a column of
  // marketplace_listing, so a PATCH changed nothing but updated_at.
  const raw: unknown = await req.json();
  const parsed = updateMktplaceListingSchema.parse(raw);
  // A partial schema still fills in the defaults of its fields (tags,
  // priceType, ...); only what the caller sent may be written.
  const sent = new Set(
    raw !== null && typeof raw === "object" ? Object.keys(raw) : [],
  );
  const { priceAmount, ...rest } = parsed;
  const body = Object.fromEntries(
    Object.entries(rest).filter(([key]) => sent.has(key)),
  ) as Partial<typeof rest>;
  // A foreign-key check does not go through row level security: the
  // publisher must be one of the caller's organisation. Categories are a
  // platform-wide catalogue.
  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "publisherId", id: body.publisherId, table: marketplacePublisher },
  ]);
  if (refError) return refError;
  const result = await withAuditContext(ctx, async (tx) => {
    const [updated] = await tx
      .update(marketplaceListing)
      .set({
        ...body,
        ...(sent.has("priceAmount")
          ? { priceAmount: toNumericInput(priceAmount) }
          : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(marketplaceListing.id, id),
          eq(marketplaceListing.orgId, ctx.orgId),
        ),
      )
      .returning();
    return updated;
  });
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: result });
});
// DELETE /api/v1/marketplace/listings/:id
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const result = await withAuditContext(ctx, async (tx) => {
    const [deleted] = await tx
      .delete(marketplaceListing)
      .where(
        and(
          eq(marketplaceListing.id, id),
          eq(marketplaceListing.orgId, ctx.orgId),
        ),
      )
      .returning();
    return deleted;
  });
  if (!result) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: { id: result.id, deleted: true } });
});
