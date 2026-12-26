import {
  db,
  marketplaceInstallation,
  marketplaceListing,
  marketplaceVersion,
} from "@grc/db";
import { eq, and, sql, desc, getTableColumns } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { installListingSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { checkOrgRefs } from "@/lib/org-refs";

// GET /api/v1/marketplace/installations
export const GET = withErrorHandler(async function GET(_req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  // The listing name and the version label travel with the row: the page
  // of installed listings has nothing else to show but two ids.
  const rows = await db
    .select({
      ...getTableColumns(marketplaceInstallation),
      listingName: marketplaceListing.name,
      version: marketplaceVersion.version,
    })
    .from(marketplaceInstallation)
    .leftJoin(
      marketplaceListing,
      eq(marketplaceListing.id, marketplaceInstallation.listingId),
    )
    .leftJoin(
      marketplaceVersion,
      eq(marketplaceVersion.id, marketplaceInstallation.versionId),
    )
    .where(
      and(
        eq(marketplaceInstallation.orgId, ctx.orgId),
        eq(marketplaceInstallation.status, "active"),
      ),
    )
    .orderBy(desc(marketplaceInstallation.installedAt));

  return Response.json({ data: rows });
});
// POST /api/v1/marketplace/installations
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const body = installListingSchema.parse(await req.json());
  // A foreign-key check does not go through row level security: listing and
  // version must be rows of the caller's organisation, and the version must
  // be one of that listing.
  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "listingId", id: body.listingId, table: marketplaceListing },
    { field: "versionId", id: body.versionId, table: marketplaceVersion },
  ]);
  if (refError) return refError;
  const [versionOfListing] = await db
    .select({ id: marketplaceVersion.id, status: marketplaceVersion.status })
    .from(marketplaceVersion)
    .where(
      and(
        eq(marketplaceVersion.id, body.versionId),
        eq(marketplaceVersion.listingId, body.listingId),
        eq(marketplaceVersion.orgId, ctx.orgId),
      ),
    );
  const [listing] = await db
    .select({ status: marketplaceListing.status })
    .from(marketplaceListing)
    .where(
      and(
        eq(marketplaceListing.id, body.listingId),
        eq(marketplaceListing.orgId, ctx.orgId),
      ),
    );
  if (listing?.status !== "published") {
    return Response.json(
      {
        error: `Only a published listing can be installed; this one is ${listing?.status ?? "unknown"}`,
      },
      { status: 422 },
    );
  }
  if (!versionOfListing) {
    return Response.json(
      { error: "versionId is not a version of this listing" },
      { status: 422 },
    );
  }
  // The page offered only approved versions; the route accepted any, so a
  // draft or rejected version could be installed by calling it directly.
  if (versionOfListing.status !== "approved") {
    return Response.json(
      {
        error: `Only an approved version can be installed; this one is ${versionOfListing.status}`,
      },
      { status: 422 },
    );
  }

  const result = await withAuditContext(ctx, async (tx) => {
    // An organisation has one row per listing (mp_inst_org_listing), and
    // uninstalling keeps it with status "uninstalled". A plain insert
    // therefore failed on the unique key for every reinstall.
    const [existing] = await tx
      .select({
        id: marketplaceInstallation.id,
        status: marketplaceInstallation.status,
      })
      .from(marketplaceInstallation)
      .where(
        and(
          eq(marketplaceInstallation.orgId, ctx.orgId),
          eq(marketplaceInstallation.listingId, body.listingId),
        ),
      );
    if (existing?.status === "active") return "already_installed" as const;
    if (existing) {
      const [reactivated] = await tx
        .update(marketplaceInstallation)
        .set({
          ...body,
          installedBy: ctx.userId,
          status: "active",
          installedAt: new Date(),
          updatedAt: new Date(),
          uninstalledAt: null,
        })
        .where(eq(marketplaceInstallation.id, existing.id))
        .returning();
      // install_count counts installation rows; this one was counted.
      return reactivated;
    }

    const [created] = await tx
      .insert(marketplaceInstallation)
      .values({
        orgId: ctx.orgId,
        installedBy: ctx.userId,
        ...body,
      })
      .returning();

    // Increment install_count
    await tx
      .update(marketplaceListing)
      .set({
        installCount: sql`${marketplaceListing.installCount} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(marketplaceListing.id, body.listingId));

    return created;
  });

  if (result === "already_installed") {
    return Response.json(
      { error: "This listing is already installed" },
      { status: 409 },
    );
  }
  return Response.json({ data: result }, { status: 201 });
});
