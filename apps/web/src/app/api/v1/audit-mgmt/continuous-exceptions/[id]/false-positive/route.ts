import { db, continuousAuditException } from "@grc/db";
import { falsePositiveExceptionSchema } from "@grc/shared";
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

// POST /api/v1/audit-mgmt/continuous-exceptions/:id/false-positive
//
// [OP-362] Closes the exception as a false positive. The approver and the
// justification are recorded; the runner does not flag the same record for
// this rule again.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "auditor");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("audit", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = falsePositiveExceptionSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [existing] = await db
    .select({ status: continuousAuditException.status })
    .from(continuousAuditException)
    .where(
      and(
        eq(continuousAuditException.id, id),
        eq(continuousAuditException.orgId, ctx.orgId),
      ),
    );
  if (!existing) return refusal(false);

  const updated = await withAuditContext(ctx, (tx) =>
    transitionException(tx, ctx.orgId, id, "false_positive", {
      falsePositiveApprovedBy: ctx.userId,
      acknowledgmentJustification: body.data.justification,
    }),
  ).catch((err: unknown) => {
    if (err instanceof ExceptionTransitionRefused) return null;
    throw err;
  });
  if (!updated) return refusal(true, existing.status);

  return Response.json({ data: updated });
});
