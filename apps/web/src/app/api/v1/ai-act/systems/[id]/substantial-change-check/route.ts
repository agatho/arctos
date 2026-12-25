// POST /api/v1/ai-act/systems/[id]/substantial-change-check
//
// Sprint 5.3: Art. 43 (4) substantial change detection.
// On a substantial change => re-assessment + possibly a new conformity assessment required.

import { db, aiSystem } from "@grc/db";
import { requireModule } from "@grc/auth";
import { assessSubstantialChange, type ChangeSignal } from "@grc/shared";
import { and, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

type RouteParams = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  trainingDataChange: z.boolean().default(false),
  architectureChange: z.boolean().default(false),
  purposeChange: z.boolean().default(false),
  performanceDrift: z.boolean().default(false),
  newDataCategories: z.boolean().default(false),
  contextChange: z.boolean().default(false),
});

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const { id } = await params;
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }

  const [system] = await db
    .select({
      id: aiSystem.id,
      riskClassification: aiSystem.riskClassification,
      status: aiSystem.status,
    })
    .from(aiSystem)
    .where(and(eq(aiSystem.id, id), eq(aiSystem.orgId, ctx.orgId)));
  if (!system) {
    return Response.json({ error: "AI system not found" }, { status: 404 });
  }

  const signals: ChangeSignal = parsed.data;
  const result = assessSubstantialChange(signals);

  const requiresConformityReassessment =
    result.isSubstantial && system.riskClassification === "high";

  return Response.json({
    data: {
      aiSystemId: id,
      riskClassification: system.riskClassification,
      changeCount: result.changeCount,
      triggeredSignals: result.triggeredSignals,
      isSubstantial: result.isSubstantial,
      requiresReassessment: result.requiresReassessment,
      requiresConformityReassessment,
      reason: result.reason,
      // [OP-546] `reason` as a code with its figures.
      reasonCode: result.reasonCode,
      reasonParams: result.reasonParams,
      warnings: requiresConformityReassessment
        ? [
            "Substantial change to a high-risk system: a new conformity assessment under Art. 43(4) is required.",
          ]
        : [],
    },
  });
});
