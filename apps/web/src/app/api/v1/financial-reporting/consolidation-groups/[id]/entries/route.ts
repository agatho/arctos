import {
  db,
  consolidationGroup,
  consolidationEntry,
  organization,
  toNumericInput,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import {
  consolidationAmountEur,
  createConsolidationEntrySchema,
  reportingPeriodSchema,
} from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
import { parseQueryParams } from "@/lib/query-schema";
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

const listQuerySchema = z.object({
  reportingPeriod: reportingPeriodSchema.optional(),
});

async function loadGroup(orgId: string, id: string) {
  const [row] = await db
    .select()
    .from(consolidationGroup)
    .where(
      and(eq(consolidationGroup.id, id), eq(consolidationGroup.orgId, orgId)),
    );
  return row;
}

// [OP-474] GET /api/v1/financial-reporting/consolidation-groups/:id/entries
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const q = parseQueryParams(listQuerySchema, new URL(req.url).searchParams);
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );

  const group = await loadGroup(ctx.orgId, id);
  if (!group) return notFound("Consolidation group");

  const conditions = [
    eq(consolidationEntry.groupId, id),
    eq(consolidationEntry.orgId, ctx.orgId),
  ];
  if (q.data.reportingPeriod)
    conditions.push(
      eq(consolidationEntry.reportingPeriod, q.data.reportingPeriod),
    );

  const rows = await db
    .select({
      id: consolidationEntry.id,
      entityId: consolidationEntry.entityId,
      entityName: organization.name,
      reportingPeriod: consolidationEntry.reportingPeriod,
      entryType: consolidationEntry.entryType,
      accountCode: consolidationEntry.accountCode,
      accountName: consolidationEntry.accountName,
      amount: consolidationEntry.amount,
      currency: consolidationEntry.currency,
      fxRate: consolidationEntry.fxRate,
      amountEur: consolidationEntry.amountEur,
      eliminationType: consolidationEntry.eliminationType,
      notes: consolidationEntry.notes,
      status: consolidationEntry.status,
      createdAt: consolidationEntry.createdAt,
    })
    .from(consolidationEntry)
    .leftJoin(organization, eq(consolidationEntry.entityId, organization.id))
    .where(and(...conditions))
    .orderBy(
      desc(consolidationEntry.reportingPeriod),
      consolidationEntry.accountCode,
    )
    .limit(500);

  return Response.json({
    data: rows.map((r) => ({
      ...r,
      amount: r.amount === null ? null : Number(r.amount),
      fxRate: r.fxRate === null ? null : Number(r.fxRate),
      amountEur: r.amountEur === null ? null : Number(r.amountEur),
    })),
  });
});

// POST /api/v1/financial-reporting/consolidation-groups/:id/entries
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth("admin", "risk_manager", "compliance_officer");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id);
  const body = createConsolidationEntrySchema.safeParse(
    await readJsonBody(req),
  );
  if (!body.success) return validationFailed(body.error);

  const group = await loadGroup(ctx.orgId, id);
  if (!group) return notFound("Consolidation group");
  if (!group.isActive) {
    return conflict("An archived consolidation group takes no new entries");
  }

  const entities = await orgSubtree(group.parentEntityId ?? ctx.orgId);
  if (!entities.some((o) => o.id === body.data.entityId)) {
    return Response.json(
      { error: "entityId is not an entity of this consolidation group" },
      { status: 422 },
    );
  }

  const d = body.data;
  const fxRate = d.currency === "EUR" ? 1 : d.fxRate;
  const created = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(consolidationEntry)
      .values({
        groupId: id,
        orgId: ctx.orgId,
        entityId: d.entityId,
        reportingPeriod: d.reportingPeriod,
        entryType: d.entryType,
        accountCode: d.accountCode ?? null,
        accountName: d.accountName ?? null,
        amount: toNumericInput(d.amount),
        currency: d.currency,
        fxRate: fxRate === undefined ? null : toNumericInput(fxRate),
        amountEur: toNumericInput(
          consolidationAmountEur(d.amount, d.currency, fxRate),
        ),
        eliminationType: d.eliminationType ?? null,
        notes: d.notes ?? null,
        status: "draft",
        createdBy: ctx.userId,
      })
      .returning();
    return row;
  });

  return Response.json({ data: created }, { status: 201 });
});
