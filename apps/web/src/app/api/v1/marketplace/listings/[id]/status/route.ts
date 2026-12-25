import {
  db,
  marketplaceListing,
  marketplaceSecurityScan,
  marketplaceVersion,
} from "@grc/db";
import { eq, and, desc } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { changeListingStatusSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const VALID_TRANSITIONS: Record<string, string[]> = {
  draft: ["pending_review"],
  pending_review: ["published", "rejected"],
  published: ["suspended", "deprecated"],
  suspended: ["published", "deprecated"],
  rejected: ["draft"],
  deprecated: [],
};

// PATCH /api/v1/marketplace/listings/:id/status
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const body = changeListingStatusSchema.parse(await req.json());

  const [existing] = await db
    .select()
    .from(marketplaceListing)
    .where(
      and(
        eq(marketplaceListing.id, id),
        eq(marketplaceListing.orgId, ctx.orgId),
      ),
    );
  if (!existing) return Response.json({ error: "Not found" }, { status: 404 });

  const allowed = VALID_TRANSITIONS[existing.status] ?? [];
  if (!allowed.includes(body.status)) {
    return Response.json(
      { error: `Invalid transition from ${existing.status} to ${body.status}` },
      { status: 422 },
    );
  }

  // [OP-427] Publishing needs a security scan of the newest version that did
  // not fail. The scanner comment said a failed scan blocks publication;
  // until now nothing checked it.
  if (body.status === "published") {
    const blocked = await publicationBlocker(ctx.orgId, id);
    if (blocked) return Response.json({ error: blocked }, { status: 422 });
  }

  const result = await withAuditContext(ctx, async (tx) => {
    const [updated] = await tx
      .update(marketplaceListing)
      .set({
        status: body.status,
        publishedAt:
          body.status === "published" ? new Date() : existing.publishedAt,
        updatedAt: new Date(),
      })
      .where(eq(marketplaceListing.id, id))
      .returning();
    return updated;
  });

  return Response.json({ data: result });
});

async function publicationBlocker(
  orgId: string,
  listingId: string,
): Promise<string | null> {
  const [latest] = await db
    .select({ id: marketplaceVersion.id, version: marketplaceVersion.version })
    .from(marketplaceVersion)
    .where(
      and(
        eq(marketplaceVersion.listingId, listingId),
        eq(marketplaceVersion.orgId, orgId),
      ),
    )
    .orderBy(desc(marketplaceVersion.createdAt))
    .limit(1);
  if (!latest) return "The listing has no version to publish";
  const [scan] = await db
    .select({ status: marketplaceSecurityScan.scanStatus })
    .from(marketplaceSecurityScan)
    .where(
      and(
        eq(marketplaceSecurityScan.versionId, latest.id),
        eq(marketplaceSecurityScan.orgId, orgId),
      ),
    )
    .orderBy(desc(marketplaceSecurityScan.createdAt))
    .limit(1);
  if (!scan) {
    return `Version ${latest.version} has no security scan; request one first`;
  }
  if (scan.status === "passed" || scan.status === "warning") return null;
  if (scan.status === "failed") {
    return `The security scan of version ${latest.version} failed`;
  }
  return `The security scan of version ${latest.version} has not finished`;
}
