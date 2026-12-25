import { db, orgEntityRelationship, organization } from "@grc/db";
import { getAccessibleOrgIds, requireModule } from "@grc/auth";
import { createOrgRelationshipSchema } from "@grc/shared";
import { eq, and, or, desc, count, inArray, isNull } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/erm/propagation/relationships — List org-entity relationships
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset } = paginate(req);

  const conditions = [
    or(
      eq(orgEntityRelationship.sourceOrgId, ctx.orgId),
      eq(orgEntityRelationship.targetOrgId, ctx.orgId),
    ),
  ];

  const rows = await db
    .select()
    .from(orgEntityRelationship)
    .where(and(...conditions))
    .orderBy(desc(orgEntityRelationship.strength))
    .limit(limit)
    .offset(offset);

  // [OP-369] Counted in SQL instead of loading every id of the tenant.
  const [{ total }] = await db
    .select({ total: count() })
    .from(orgEntityRelationship)
    .where(and(...conditions));

  return paginatedResponse(rows, total, page, limit);
});
// POST /api/v1/erm/propagation/relationships — Create relationship
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = createOrgRelationshipSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });
  }

  const data = parsed.data;

  // The source is the caller's organisation. The page used to send the
  // placeholder "current" here, which failed validation on every save.
  const sourceOrgId = data.sourceOrgId ?? ctx.orgId;
  if (sourceOrgId !== ctx.orgId) {
    return Response.json(
      { error: "Source organization must be your current organization" },
      { status: 403 },
    );
  }
  if (data.targetOrgId === sourceOrgId) {
    return Response.json(
      { error: "Source and target organization must differ" },
      { status: 422 },
    );
  }

  // The target must be an organisation the caller can see, by the rule of
  // GET /api/v1/organizations: one the caller holds a role in, or a direct
  // subsidiary of one. Without this any id could be named, and the foreign
  // organisation would find a relationship pointing at it in its own list.
  // An organisation that does not exist and one the caller may not see
  // answer alike.
  const accessibleOrgIds = getAccessibleOrgIds(ctx.session);
  const [target] =
    accessibleOrgIds.length === 0
      ? []
      : await db
          .select({ id: organization.id })
          .from(organization)
          .where(
            and(
              eq(organization.id, data.targetOrgId),
              isNull(organization.deletedAt),
              or(
                inArray(organization.id, accessibleOrgIds),
                inArray(organization.parentOrgId, accessibleOrgIds),
              ),
            ),
          )
          .limit(1);
  if (!target) {
    return Response.json(
      { error: "Target organization not found" },
      { status: 404 },
    );
  }

  const result = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(orgEntityRelationship)
      .values({
        sourceOrgId,
        targetOrgId: data.targetOrgId,
        relationshipType: data.relationshipType,
        strength: data.strength,
        description: data.description ?? null,
      })
      .returning();

    return row;
  });

  return Response.json({ data: result }, { status: 201 });
});
