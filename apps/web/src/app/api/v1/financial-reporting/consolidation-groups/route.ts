import { db, consolidationGroup, toNumericInput } from "@grc/db";
import { requireModule } from "@grc/auth";
import { desc, eq, sql } from "drizzle-orm";
import { createConsolidationGroupSchema } from "@grc/shared";
import { withAuth, withAuditContext, paginate } from "@/lib/api";
import { orgSubtree } from "@/lib/org-subtree";
import { readJsonBody, validationFailed } from "@/lib/route-responses";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see apps/web/src/lib/api-wrapper.ts).
import { withErrorHandler } from "@/lib/api-wrapper";

// [OP-474] Consolidation groups — a parent entity and the organisations below
// it in the corporate hierarchy, consolidated with one method and currency.

type GroupRow = typeof consolidationGroup.$inferSelect;

function present(row: GroupRow, entityCount: number) {
  return {
    ...row,
    method: row.consolidationMethod,
    ownershipPercentage:
      row.ownershipPct === null ? 100 : Number(row.ownershipPct),
    status: row.isActive ? "active" : "archived",
    entityCount,
  };
}

// GET /api/v1/financial-reporting/consolidation-groups
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset } = paginate(req);
  const where = eq(consolidationGroup.orgId, ctx.orgId);

  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(consolidationGroup)
      .where(where)
      .orderBy(
        desc(consolidationGroup.isActive),
        desc(consolidationGroup.createdAt),
      )
      .limit(limit)
      .offset(offset),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(consolidationGroup)
      .where(where),
  ]);

  // Groups usually share their parent; walk each distinct parent once.
  const counts = new Map<string, number>();
  for (const parent of new Set(
    rows.map((r) => r.parentEntityId ?? ctx.orgId),
  )) {
    counts.set(parent, (await orgSubtree(parent)).length);
  }

  return Response.json({
    data: rows.map((r) =>
      present(r, counts.get(r.parentEntityId ?? ctx.orgId) ?? 0),
    ),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
});

// POST /api/v1/financial-reporting/consolidation-groups
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = createConsolidationGroupSchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);

  // The parent entity must be the active organisation or one below it.
  const scope = await orgSubtree(ctx.orgId);
  const parentEntityId = body.data.parentEntityId ?? ctx.orgId;
  if (!scope.some((o) => o.id === parentEntityId)) {
    return Response.json(
      {
        error:
          "parentEntityId must be the active organization or one of its subsidiaries",
      },
      { status: 422 },
    );
  }
  const entityCount = (await orgSubtree(parentEntityId)).length;

  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(consolidationGroup)
      .values({
        orgId: ctx.orgId,
        name: body.data.name,
        description: body.data.description ?? null,
        parentEntityId,
        consolidationMethod: body.data.consolidationMethod,
        ownershipPct: toNumericInput(body.data.ownershipPct),
        currency: body.data.currency,
        fiscalYearEnd: body.data.fiscalYearEnd,
        isActive: true,
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json(
    { data: present(created, entityCount) },
    { status: 201 },
  );
});
