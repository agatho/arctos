import { asset, db, entityReference } from "@grc/db";
import { assetConnectionSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, isNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { checkOrgRefs } from "@/lib/org-refs";

// [OP-408] Connections between assets, the edges of the attack path
// analysis: this asset can reach that one (network path, trust relationship,
// shared credentials). Stored as entity_reference asset -> asset with the
// relationship connects_to; until now nothing wrote asset-to-asset
// references.

const RELATIONSHIP = "connects_to";

type Params = { params: Promise<{ id: string }> };

async function ownAsset(orgId: string, id: string) {
  const [row] = await db
    .select({
      id: asset.id,
      exposure: asset.exposure,
      isCrownJewel: asset.isCrownJewel,
    })
    .from(asset)
    .where(
      and(eq(asset.id, id), eq(asset.orgId, orgId), isNull(asset.deletedAt)),
    );
  return row ?? null;
}

// GET — exposure, crown-jewel flag and the connections of the asset
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id } = await params;
  const self = await ownAsset(ctx.orgId, id);
  if (!self) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  const other = alias(asset, "other");
  const rows = await db
    .select({
      sourceId: entityReference.sourceId,
      targetId: entityReference.targetId,
      otherId: other.id,
      otherName: other.name,
    })
    .from(entityReference)
    .innerJoin(
      other,
      or(
        and(
          eq(entityReference.sourceId, id),
          eq(other.id, entityReference.targetId),
        ),
        and(
          eq(entityReference.targetId, id),
          eq(other.id, entityReference.sourceId),
        ),
      ),
    )
    .where(
      and(
        eq(entityReference.orgId, ctx.orgId),
        eq(entityReference.sourceType, "asset"),
        eq(entityReference.targetType, "asset"),
        eq(entityReference.relationship, RELATIONSHIP),
        isNull(other.deletedAt),
      ),
    );

  return Response.json({
    data: {
      exposure: self.exposure,
      isCrownJewel: self.isCrownJewel,
      outgoing: rows
        .filter((r) => r.sourceId === id)
        .map((r) => ({ assetId: r.otherId, name: r.otherName })),
      incoming: rows
        .filter((r) => r.targetId === id)
        .map((r) => ({ assetId: r.otherId, name: r.otherName })),
    },
  });
});

// POST — this asset can reach { targetAssetId }
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "ciso", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id } = await params;
  if (!(await ownAsset(ctx.orgId, id))) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  const body = assetConnectionSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  if (body.data.targetAssetId === id) {
    return Response.json(
      {
        error: "An asset cannot connect to itself",
        detailCode: "self_reference",
      },
      { status: 422 },
    );
  }
  const refError = await checkOrgRefs(ctx.orgId, [
    { field: "targetAssetId", id: body.data.targetAssetId, table: asset },
  ]);
  if (refError) return refError;

  await withAuditContext(ctx, async (tx) => {
    await tx
      .insert(entityReference)
      .values({
        orgId: ctx.orgId,
        sourceType: "asset",
        sourceId: id,
        targetType: "asset",
        targetId: body.data.targetAssetId,
        relationship: RELATIONSHIP,
      })
      .onConflictDoNothing();
  });
  return Response.json(
    { data: { targetAssetId: body.data.targetAssetId } },
    { status: 201 },
  );
});

// DELETE ?targetAssetId= — remove the connection
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "ciso", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id } = await params;
  const target = assetConnectionSchema.safeParse({
    targetAssetId: new URL(req.url).searchParams.get("targetAssetId"),
  });
  if (!target.success) {
    return Response.json({ error: "targetAssetId required" }, { status: 422 });
  }

  const deleted = await withAuditContext(ctx, async (tx) =>
    tx
      .delete(entityReference)
      .where(
        and(
          eq(entityReference.orgId, ctx.orgId),
          eq(entityReference.sourceType, "asset"),
          eq(entityReference.sourceId, id),
          eq(entityReference.targetType, "asset"),
          eq(entityReference.targetId, target.data.targetAssetId),
          eq(entityReference.relationship, RELATIONSHIP),
        ),
      )
      .returning({ id: entityReference.id }),
  );
  if (deleted.length === 0) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }
  return Response.json({ data: { deleted: deleted.length } });
});
