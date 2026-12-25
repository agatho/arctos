import { db, connectorHealthCheck, evidenceConnector } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, desc, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { checkConnectorReachability } from "@grc/shared/lib/connector-reachability";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/connectors/:id/health — Get health check history
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const items = await db
    .select()
    .from(connectorHealthCheck)
    .where(
      and(
        eq(connectorHealthCheck.connectorId, id),
        eq(connectorHealthCheck.orgId, ctx.orgId),
      ),
    )
    .orderBy(desc(connectorHealthCheck.checkedAt))
    .limit(50);

  return Response.json({ data: items });
});
// POST /api/v1/connectors/:id/health — Trigger health check
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;

  const [connector] = await db
    .select()
    .from(evidenceConnector)
    .where(
      and(
        eq(evidenceConnector.id, id),
        eq(evidenceConnector.orgId, ctx.orgId),
        isNull(evidenceConnector.deletedAt),
      ),
    );

  if (!connector) {
    return Response.json({ error: "Connector not found" }, { status: 404 });
  }

  // [ARCTOS-FULL-2026-08-31 / WP9 · S14-02] Health used to be derived
  // from our own status column (an "active" connector with expired
  // credentials was "healthy", with a response time of 0); WP9 replaced it
  // with a 501.
  //
  // [OP-417] What is measured now is reachability: one request to the
  // configured base URL through safeFetch (private targets refused), with
  // status code and response time. Credentials are not tested; the
  // recorded check says so (checkType "reachability").
  if (!connector.baseUrl) {
    return Response.json(
      {
        error:
          "The connector has no base URL, so its reachability cannot be checked",
      },
      { status: 422 },
    );
  }
  const result = await checkConnectorReachability(connector.baseUrl);
  const now = new Date();
  const check = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(connectorHealthCheck)
      .values({
        orgId: ctx.orgId,
        connectorId: id,
        status: result.status,
        responseTimeMs: result.responseTimeMs,
        checkType: "reachability",
        errorMessage: result.error,
        details: {
          baseUrl: connector.baseUrl,
          httpStatus: result.httpStatus,
          credentialsTested: false,
        },
      })
      .returning();
    await tx
      .update(evidenceConnector)
      .set({
        healthStatus: result.status,
        lastHealthCheck: now,
        errorMessage: result.error,
        updatedAt: now,
      })
      .where(eq(evidenceConnector.id, id));
    return row;
  });
  return Response.json({ data: check }, { status: 201 });
});
