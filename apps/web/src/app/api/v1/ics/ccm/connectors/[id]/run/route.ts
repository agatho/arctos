import { db, ccmConnector, collectForConnector, recordCcmRun } from "@grc/db";
import { requireModule } from "@grc/auth";
import { and, eq } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { CCM_MANAGE_ROLES } from "@/lib/ccm-connectors";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the collection route).
import { withErrorHandler } from "@/lib/api-wrapper";

interface RouteParams {
  params: Promise<{ id: string }>;
}

// POST /api/v1/ics/ccm/connectors/:id/run — collect now
//
// [OP-483] The same collection the worker cron runs on schedule
// (packages/db/src/ccm-run.ts): the request first, outside the transaction,
// then the evidence and run state. Answers the outcome, including an
// unreachable endpoint ("error"), which is recorded like any other result.
// A paused connector is not run.
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const ctx = await withAuth(...CCM_MANAGE_ROLES);
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const [connector] = await db
    .select()
    .from(ccmConnector)
    .where(and(eq(ccmConnector.id, id), eq(ccmConnector.orgId, ctx.orgId)));
  if (!connector) return Response.json({ error: "Not found" }, { status: 404 });
  if (!connector.isActive) {
    return Response.json(
      { error: "The connector is paused", detailCode: "connector_paused" },
      { status: 409 },
    );
  }

  const outcome = await collectForConnector(connector);
  const now = new Date();
  const evidenceWritten = await withAuditContext(ctx, (tx) =>
    recordCcmRun(tx, connector, outcome, now),
  );

  return Response.json({
    data: {
      evaluationResult: outcome.evaluationResult,
      score: outcome.score,
      httpStatus: outcome.httpStatus,
      detail: outcome.detail,
      errorCode: outcome.errorCode,
      rules: outcome.rules,
      evidenceWritten,
      collectedAt: now.toISOString(),
    },
  });
});
