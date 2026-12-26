import { db, marketplaceSecurityScan, marketplaceVersion } from "@grc/db";
import { eq, and } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { updateMarketplaceVersionSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

const PACKAGE_FIELDS = [
  "version",
  "packageUrl",
  "packageSize",
  "checksumSha256",
] as const;

// GET /api/v1/marketplace/versions/:id
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const [row] = await db
    .select()
    .from(marketplaceVersion)
    .where(
      and(
        eq(marketplaceVersion.id, id),
        eq(marketplaceVersion.orgId, ctx.orgId),
      ),
    );
  if (!row) return Response.json({ error: "Not found" }, { status: 404 });
  return Response.json({ data: row });
});
// PATCH /api/v1/marketplace/versions/:id
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;
  const { id } = await params;
  const raw: unknown = await req.json();
  const parsed = updateMarketplaceVersionSchema.parse(raw);
  // Zod fills in the default of compatibilityJson on a partial schema too, so
  // changing the release notes alone emptied the compatibility data. Only
  // keys the caller sent are written.
  const sent =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const body = Object.fromEntries(
    Object.entries(parsed).filter(([key]) => key in sent),
  ) as typeof parsed;
  if (Object.keys(body).length === 0) {
    return Response.json({ error: "No fields to update" }, { status: 400 });
  }
  // What the security scan looked at. Once a version has left "draft" these
  // stay as they are; otherwise an approved version could be pointed at a
  // package nobody scanned.
  const changesPackage = PACKAGE_FIELDS.some((key) => key in body);
  const [existing] = await db
    .select({ status: marketplaceVersion.status })
    .from(marketplaceVersion)
    .where(
      and(
        eq(marketplaceVersion.id, id),
        eq(marketplaceVersion.orgId, ctx.orgId),
      ),
    );
  if (!existing) return Response.json({ error: "Not found" }, { status: 404 });
  if (changesPackage && existing.status !== "draft") {
    return Response.json(
      {
        error: `The package of a version can only be changed while it is a draft; this one is ${existing.status}`,
      },
      { status: 422 },
    );
  }
  const result = await withAuditContext(ctx, async (tx) => {
    const [updated] = await tx
      .update(marketplaceVersion)
      .set(body)
      .where(
        and(
          eq(marketplaceVersion.id, id),
          eq(marketplaceVersion.orgId, ctx.orgId),
          // The status is checked again in the statement itself, so a
          // submission for review in between does not slip through.
          ...(changesPackage ? [eq(marketplaceVersion.status, "draft")] : []),
        ),
      )
      .returning();
    if (updated && changesPackage) {
      // Earlier scans judged a package this version no longer has.
      await tx
        .delete(marketplaceSecurityScan)
        .where(
          and(
            eq(marketplaceSecurityScan.versionId, id),
            eq(marketplaceSecurityScan.orgId, ctx.orgId),
          ),
        );
    }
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
