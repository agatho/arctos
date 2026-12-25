import {
  db,
  materialityAssessment,
  materialityStakeholderEngagement,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { updateStakeholderEngagementSchema } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { requireUuidParam } from "@/lib/param-validation";
import {
  IRO_DELETE_ROLES,
  IRO_WRITE_ROLES,
  iroIdsOfYear,
  loadMaterialityYear,
  lockedResponse,
  parseReportingYear,
} from "@/lib/esg-materiality-iro";

type Params = { params: Promise<{ year: string; id: string }> };

/** The engagement, if it belongs to the organisation and a container of the year. */
async function findEngagement(
  orgId: string,
  reportingYear: number,
  id: string,
) {
  const [row] = await db
    .select({ id: materialityStakeholderEngagement.id })
    .from(materialityStakeholderEngagement)
    .innerJoin(
      materialityAssessment,
      eq(
        materialityAssessment.id,
        materialityStakeholderEngagement.assessmentId,
      ),
    )
    .where(
      and(
        eq(materialityStakeholderEngagement.id, id),
        eq(materialityStakeholderEngagement.orgId, orgId),
        eq(materialityAssessment.orgId, orgId),
        eq(materialityAssessment.reportingPeriodYear, reportingYear),
      ),
    );
  return row;
}

/** Shared checks of PATCH and DELETE: year, id, assessment open, row found. */
async function resolve(
  orgId: string,
  params: Params["params"],
): Promise<Response | { reportingYear: number; id: string }> {
  const p = await params;
  const reportingYear = parseReportingYear(p.year);
  if (reportingYear === null) {
    return Response.json({ error: "Invalid year" }, { status: 400 });
  }
  const id = requireUuidParam(p.id, "id");
  const year = await loadMaterialityYear(orgId, reportingYear);
  if (!year) {
    return Response.json({ error: "Assessment not found" }, { status: 404 });
  }
  if (year.status === "completed") return lockedResponse();
  if (!(await findEngagement(orgId, reportingYear, id))) {
    return Response.json({ error: "Engagement not found" }, { status: 404 });
  }
  return { reportingYear, id };
}

/** PATCH /api/v1/esg/materiality/[year]/engagements/[id] — [OP-536] */
export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth(...IRO_WRITE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = updateStakeholderEngagementSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  if (Object.keys(body.data).length === 0) {
    return Response.json({ error: "No fields to update" }, { status: 422 });
  }

  const target = await resolve(ctx.orgId, params);
  if (target instanceof Response) return target;

  const values = { ...body.data };
  if (values.linkedIroIds) {
    const linked = [...new Set(values.linkedIroIds)];
    const known = await iroIdsOfYear(ctx.orgId, target.reportingYear, linked);
    const unknown = linked.filter((i) => !known.has(i));
    if (unknown.length > 0) {
      return Response.json(
        {
          error: "Linked IROs not found in this assessment",
          details: { linkedIroIds: unknown },
        },
        { status: 422 },
      );
    }
    values.linkedIroIds = linked;
  }

  const updated = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .update(materialityStakeholderEngagement)
      .set(values)
      .where(
        and(
          eq(materialityStakeholderEngagement.id, target.id),
          eq(materialityStakeholderEngagement.orgId, ctx.orgId),
        ),
      )
      .returning();
    return row;
  });

  if (!updated) {
    return Response.json({ error: "Engagement not found" }, { status: 404 });
  }
  return Response.json({ data: updated });
});

/** DELETE /api/v1/esg/materiality/[year]/engagements/[id] — [OP-536] */
export const DELETE = withErrorHandler(async function DELETE(
  req: Request,
  { params }: Params,
) {
  const ctx = await withAuth(...IRO_DELETE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("esg", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const target = await resolve(ctx.orgId, params);
  if (target instanceof Response) return target;

  await withAuditContext(ctx, async (tx) => {
    await tx
      .delete(materialityStakeholderEngagement)
      .where(
        and(
          eq(materialityStakeholderEngagement.id, target.id),
          eq(materialityStakeholderEngagement.orgId, ctx.orgId),
        ),
      );
  });

  return Response.json({ data: { id: target.id, deleted: true } });
});
