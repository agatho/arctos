import {
  db,
  applicationPortfolio,
  architectureElement,
  toNumericInput,
} from "@grc/db";
import { applicationPortfolioSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/eam/applications/:id/portfolio
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth(
    "admin",
    "risk_manager",
    "ciso",
    "process_owner",
    "auditor",
    "viewer",
  );
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const [portfolio] = await db
    .select()
    .from(applicationPortfolio)
    .where(
      and(
        eq(applicationPortfolio.elementId, id),
        eq(applicationPortfolio.orgId, ctx.orgId),
      ),
    );

  return Response.json({ data: portfolio ?? null });
});
// PUT /api/v1/eam/applications/:id/portfolio — Update TIME assessment + lifecycle
//
// [OP-531] Only the fields in the body change; `null` clears a field (see
// applicationPortfolioSchema). An omitted lifecycleStatus is kept, where the
// former schema default reset it to "active" on every update.
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("eam", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = applicationPortfolioSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // Verify element is an application
  const [element] = await db
    .select({ type: architectureElement.type })
    .from(architectureElement)
    .where(
      and(
        eq(architectureElement.id, id),
        eq(architectureElement.orgId, ctx.orgId),
      ),
    );

  if (!element) {
    return Response.json({ error: "Element not found" }, { status: 404 });
  }
  if (element.type !== "application") {
    return Response.json(
      { error: "Portfolio data only for application type elements" },
      { status: 400 },
    );
  }

  const result = await withAuditContext(ctx, async (tx) => {
    const [existing] = await tx
      .select({ id: applicationPortfolio.id })
      .from(applicationPortfolio)
      .where(eq(applicationPortfolio.elementId, id));

    if (existing) {
      const [updated] = await tx
        .update(applicationPortfolio)
        .set({
          ...body.data,
          annualCost: toNumericInput(body.data.annualCost),
        })
        .where(eq(applicationPortfolio.elementId, id))
        .returning();
      return updated;
    } else {
      const [created] = await tx
        .insert(applicationPortfolio)
        .values({
          ...body.data,
          annualCost: toNumericInput(body.data.annualCost),
          elementId: id,
          orgId: ctx.orgId,
        })
        .returning();
      return created;
    }
  });

  return Response.json({ data: result });
});
