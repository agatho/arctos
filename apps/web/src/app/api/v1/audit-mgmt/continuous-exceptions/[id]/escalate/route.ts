import {
  db,
  continuousAuditException,
  continuousAuditRule,
  finding,
  workItem,
} from "@grc/db";
import { createFindingFromAnalysisSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  ExceptionTransitionRefused,
  refusal,
  transitionException,
} from "@/lib/continuous-audit-exception";

// POST /api/v1/audit-mgmt/continuous-exceptions/:id/escalate
//
// [OP-362] Escalates an exception to a finding. The finding (with its work
// item, as every finding route creates it) and the exception's link to it
// are written in one transaction; the status change only applies from new or
// acknowledged, so a second escalation is refused with 409 and creates
// nothing. Body as for findings from audit analytics: title, description,
// severity (default observation) and owner are optional.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = createFindingFromAnalysisSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [existing] = await db
    .select({
      status: continuousAuditException.status,
      description: continuousAuditException.description,
      createdAt: continuousAuditException.createdAt,
      ruleName: continuousAuditRule.name,
    })
    .from(continuousAuditException)
    .innerJoin(
      continuousAuditRule,
      eq(continuousAuditRule.id, continuousAuditException.ruleId),
    )
    .where(
      and(
        eq(continuousAuditException.id, id),
        eq(continuousAuditException.orgId, ctx.orgId),
      ),
    );
  if (!existing) return refusal(false);

  const title =
    body.data.title ?? `Continuous audit: ${existing.ruleName}`.slice(0, 500);
  const description =
    body.data.description ??
    (
      `Flagged by the continuous-audit rule "${existing.ruleName}" on ` +
      `${existing.createdAt.toISOString().slice(0, 10)}: ${existing.description}`
    ).slice(0, 5000);

  const created = await withAuditContext(ctx, async (tx) => {
    const [wi] = await tx
      .insert(workItem)
      .values({
        orgId: ctx.orgId,
        typeKey: "finding",
        name: title,
        status: "draft",
        responsibleId: body.data.ownerId,
        grcPerspective: ["audit"],
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      .returning();

    const [row] = await tx
      .insert(finding)
      .values({
        orgId: ctx.orgId,
        workItemId: wi.id,
        title,
        description,
        severity: body.data.severity,
        source: "audit",
        ownerId: body.data.ownerId,
        createdBy: ctx.userId,
        updatedBy: ctx.userId,
      })
      .returning();

    // Throws (and rolls the finding back) unless the exception is still
    // new or acknowledged.
    await transitionException(tx, ctx.orgId, id, "escalated", {
      escalatedFindingId: row.id,
    });
    return row;
  }).catch((err: unknown) => {
    if (err instanceof ExceptionTransitionRefused) return null;
    throw err;
  });
  if (!created) return refusal(true, existing.status);

  return Response.json(
    { data: { findingId: created.id, title, exceptionId: id } },
    { status: 201 },
  );
});
