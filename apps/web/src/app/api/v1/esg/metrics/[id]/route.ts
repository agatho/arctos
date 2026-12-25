import {
  db,
  esrsMetric,
  esrsDatapointDefinition,
  user,
  userOrganizationRole,
} from "@grc/db";
import { updateEsrsMetricSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { requireUuidParam } from "@/lib/param-validation";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// /api/v1/esg/metrics/[id] — [OP-473] one ESRS metric of the org.
//
// GET — the metric with its ESRS datapoint and responsible user (the same
//       columns as the list, plus the formula and the datapoint's
//       disclosure requirement and German name).
// PUT — partial update; the datapoint mapping is fixed at creation (a metric
//       that measures something else is a new metric, its measurements
//       stay attached to what they measured).
//
// Measurements are read and written through /api/v1/esg/measurements.

type RouteParams = { params: Promise<{ id: string }> };

async function loadMetric(orgId: string, id: string) {
  const [row] = await db
    .select({
      id: esrsMetric.id,
      orgId: esrsMetric.orgId,
      datapointId: esrsMetric.datapointId,
      datapointCode: esrsDatapointDefinition.datapointCode,
      esrsStandard: esrsDatapointDefinition.esrsStandard,
      disclosureRequirement: esrsDatapointDefinition.disclosureRequirement,
      datapointNameEn: esrsDatapointDefinition.nameEn,
      datapointNameDe: esrsDatapointDefinition.nameDe,
      name: esrsMetric.name,
      unit: esrsMetric.unit,
      frequency: esrsMetric.frequency,
      collectionMethod: esrsMetric.collectionMethod,
      calculationFormula: esrsMetric.calculationFormula,
      responsibleUserId: esrsMetric.responsibleUserId,
      responsibleUserName: user.name,
      isActive: esrsMetric.isActive,
      createdAt: esrsMetric.createdAt,
      updatedAt: esrsMetric.updatedAt,
    })
    .from(esrsMetric)
    .leftJoin(
      esrsDatapointDefinition,
      eq(esrsMetric.datapointId, esrsDatapointDefinition.id),
    )
    .leftJoin(user, eq(esrsMetric.responsibleUserId, user.id))
    .where(and(eq(esrsMetric.id, id), eq(esrsMetric.orgId, orgId)));
  return row;
}

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id, "id");

  const metric = await loadMetric(ctx.orgId, id);
  if (!metric) {
    return Response.json({ error: "Metric not found" }, { status: 404 });
  }
  return Response.json({ data: metric });
});

export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "esg_manager",
    "esg_contributor",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const id = requireUuidParam((await params).id, "id");

  const body = updateEsrsMetricSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [existing] = await db
    .select({ id: esrsMetric.id })
    .from(esrsMetric)
    .where(and(eq(esrsMetric.id, id), eq(esrsMetric.orgId, ctx.orgId)));
  if (!existing) {
    return Response.json({ error: "Metric not found" }, { status: 404 });
  }

  if (body.data.responsibleUserId) {
    const [membership] = await db
      .select({ userId: userOrganizationRole.userId })
      .from(userOrganizationRole)
      .where(
        and(
          eq(userOrganizationRole.userId, body.data.responsibleUserId),
          eq(userOrganizationRole.orgId, ctx.orgId),
          isNull(userOrganizationRole.deletedAt),
        ),
      );
    if (!membership) {
      return Response.json(
        { error: "Responsible user not found in this organization" },
        { status: 422 },
      );
    }
  }

  await withAuditContext(ctx, async (tx) => {
    await tx
      .update(esrsMetric)
      .set({ ...body.data, updatedAt: new Date() })
      .where(and(eq(esrsMetric.id, id), eq(esrsMetric.orgId, ctx.orgId)));
  });

  const metric = await loadMetric(ctx.orgId, id);
  return Response.json({ data: metric });
});
