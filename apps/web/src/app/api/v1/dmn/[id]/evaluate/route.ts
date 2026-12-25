import { db, dmnDecision } from "@grc/db";
import { dmnEvaluateSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { evaluateDmnRules } from "@/lib/dmn-evaluate";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/dmn/:id/evaluate — Evaluate DMN decision
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "process_owner", "viewer");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = dmnEvaluateSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [decision] = await db
    .select()
    .from(dmnDecision)
    .where(
      and(
        eq(dmnDecision.id, id),
        eq(dmnDecision.orgId, ctx.orgId),
        // [OP-522] A deleted decision is not evaluated.
        isNull(dmnDecision.deletedAt),
      ),
    );

  if (!decision) {
    return Response.json({ error: "DMN decision not found" }, { status: 404 });
  }

  // [OP-520] Entries are decoded before they are compared (lib/dmn-evaluate.ts).
  const result = evaluateDmnRules(decision, body.data.inputs);

  return Response.json({ data: result });
});
