import {
  db,
  consolidationGroup,
  consolidationEntry,
  toNumericInput,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { updateConsolidationGroupSchema } from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import { orgSubtree } from "@/lib/org-subtree";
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

async function loadGroup(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(consolidationGroup)
    .where(
      and(eq(consolidationGroup.id, id), eq(consolidationGroup.orgId, orgId)),
    );
  return row;
}

// [OP-474] GET /api/v1/financial-reporting/consolidation-groups/:id
//
// The group, its entities (the hierarchy below the parent entity) and the
// consolidated totals of the POSTED entries per reporting period, in EUR.
// Draft entries are listed but do not count towards the totals.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const group = await loadGroup(ctx.orgId, id);
  if (!group) return notFound("Consolidation group");

  const [entities, entries] = await Promise.all([
    orgSubtree(group.parentEntityId ?? ctx.orgId),
    db
      .select({
        entityId: consolidationEntry.entityId,
        reportingPeriod: consolidationEntry.reportingPeriod,
        entryType: consolidationEntry.entryType,
        amountEur: consolidationEntry.amountEur,
        status: consolidationEntry.status,
      })
      .from(consolidationEntry)
      .where(
        and(
          eq(consolidationEntry.groupId, id),
          eq(consolidationEntry.orgId, ctx.orgId),
        ),
      ),
  ]);

  // Ownership share applies to proportional consolidation only; full
  // consolidation takes 100 % and shows minorities as their own entries.
  const share =
    group.consolidationMethod === "proportional"
      ? Number(group.ownershipPct ?? 100) / 100
      : 1;

  const periods = new Map<
    string,
    {
      reportingPeriod: string;
      reported: number;
      adjustments: number;
      eliminations: number;
      consolidated: number;
    }
  >();
  const perEntity = new Map<string, number>();
  for (const e of entries) {
    perEntity.set(e.entityId, (perEntity.get(e.entityId) ?? 0) + 1);
    if (e.status !== "posted") continue;
    const p = periods.get(e.reportingPeriod) ?? {
      reportingPeriod: e.reportingPeriod,
      reported: 0,
      adjustments: 0,
      eliminations: 0,
      consolidated: 0,
    };
    const amount = Number(e.amountEur ?? 0);
    if (e.entryType === "reported") p.reported += amount;
    else if (e.entryType === "eliminated") p.eliminations += amount;
    else p.adjustments += amount;
    p.consolidated =
      Math.round((p.reported + p.adjustments - p.eliminations) * share * 100) /
      100;
    periods.set(e.reportingPeriod, p);
  }

  return Response.json({
    data: {
      ...group,
      method: group.consolidationMethod,
      ownershipPercentage:
        group.ownershipPct === null ? 100 : Number(group.ownershipPct),
      status: group.isActive ? "active" : "archived",
      entityCount: entities.length,
      entities: entities.map((o) => ({
        ...o,
        entryCount: perEntity.get(o.id) ?? 0,
      })),
      totals: [...periods.values()].sort((a, b) =>
        b.reportingPeriod.localeCompare(a.reportingPeriod),
      ),
    },
  });
});

// PUT /api/v1/financial-reporting/consolidation-groups/:id
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = updateConsolidationGroupSchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);

  const existing = await loadGroup(ctx.orgId, id);
  if (!existing) return notFound("Consolidation group");

  const { ownershipPct, parentEntityId, ...rest } = body.data;
  if (
    parentEntityId !== undefined &&
    parentEntityId !== existing.parentEntityId
  ) {
    const scope = await orgSubtree(ctx.orgId);
    if (!scope.some((o) => o.id === parentEntityId)) {
      return Response.json(
        {
          error:
            "parentEntityId must be the active organization or one of its subsidiaries",
        },
        { status: 422 },
      );
    }
    // Moving the parent would orphan the entries of entities outside the
    // new hierarchy.
    const [anyEntry] = await db
      .select({ id: consolidationEntry.id })
      .from(consolidationEntry)
      .where(
        and(
          eq(consolidationEntry.groupId, id),
          eq(consolidationEntry.orgId, ctx.orgId),
        ),
      )
      .limit(1);
    if (anyEntry) {
      return conflict(
        "The parent entity of a group with entries cannot change",
      );
    }
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(consolidationGroup)
      .set({
        ...rest,
        ...(parentEntityId !== undefined ? { parentEntityId } : {}),
        ...(ownershipPct !== undefined
          ? { ownershipPct: toNumericInput(ownershipPct) }
          : {}),
      })
      .where(
        and(
          eq(consolidationGroup.id, id),
          eq(consolidationGroup.orgId, ctx.orgId),
        ),
      )
      .returning();
    return row;
  });

  return Response.json({ data: updated });
});

// DELETE /api/v1/financial-reporting/consolidation-groups/:id
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const existing = await loadGroup(ctx.orgId, id);
  if (!existing) return notFound("Consolidation group");

  const [posted] = await db
    .select({ id: consolidationEntry.id })
    .from(consolidationEntry)
    .where(
      and(
        eq(consolidationEntry.groupId, id),
        eq(consolidationEntry.orgId, ctx.orgId),
        eq(consolidationEntry.status, "posted"),
      ),
    )
    .limit(1);
  if (posted) {
    return conflict(
      "A group with posted entries cannot be deleted; archive it instead",
    );
  }

  // Draft entries go with the group (ON DELETE CASCADE).
  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(consolidationGroup)
      .where(
        and(
          eq(consolidationGroup.id, id),
          eq(consolidationGroup.orgId, ctx.orgId),
        ),
      );
  });

  return Response.json({ data: { id, deleted: true } });
});
