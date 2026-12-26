import { db, marketplaceVersion } from "@grc/db";
import { eq, and } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { changeVersionStatusSchema } from "@grc/shared";
import { withErrorHandler } from "@/lib/api-wrapper";
import { versionTransitionAllowed } from "@/lib/marketplace-version-status";
import { versionScanBlocker } from "@/lib/marketplace-scan-gate";

// PATCH /api/v1/marketplace/versions/:id/status
//
// The only writer of marketplace_version.status. Without it a version
// created through the API stayed "draft" and could never be installed.
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const body = changeVersionStatusSchema.parse(await req.json());

  const [existing] = await db
    .select()
    .from(marketplaceVersion)
    .where(
      and(
        eq(marketplaceVersion.id, id),
        eq(marketplaceVersion.orgId, ctx.orgId),
      ),
    );
  if (!existing) return Response.json({ error: "Not found" }, { status: 404 });

  if (!versionTransitionAllowed(existing.status, body.status)) {
    return Response.json(
      { error: `Invalid transition from ${existing.status} to ${body.status}` },
      { status: 422 },
    );
  }

  // Four eyes: whoever created the version does not approve it.
  if (body.status === "approved" && existing.createdBy === ctx.userId) {
    return Response.json(
      { error: "A version cannot be approved by the user who created it" },
      { status: 403 },
    );
  }

  // Same rule as for publishing a listing: no approval without a security
  // scan of this version that did not fail.
  if (body.status === "approved") {
    const blocked = await versionScanBlocker(ctx.orgId, existing);
    if (blocked) return Response.json({ error: blocked }, { status: 422 });
  }

  const result = await withAuditContext(ctx, async (tx) => {
    const [updated] = await tx
      .update(marketplaceVersion)
      .set({
        status: body.status,
        publishedAt:
          body.status === "approved" ? new Date() : existing.publishedAt,
      })
      .where(
        and(
          eq(marketplaceVersion.id, id),
          eq(marketplaceVersion.orgId, ctx.orgId),
          // Two reviewers deciding at once: only the first decision counts.
          eq(marketplaceVersion.status, existing.status),
        ),
      )
      .returning();
    return updated;
  });
  if (!result) {
    return Response.json(
      { error: "The version was changed in the meantime" },
      { status: 409 },
    );
  }

  return Response.json({ data: result });
});
