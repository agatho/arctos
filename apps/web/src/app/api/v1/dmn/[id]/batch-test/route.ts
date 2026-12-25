import { db, dmnDecision } from "@grc/db";
import { dmnBatchTestSchema } from "@grc/shared";
import { requireModule } from "@grc/auth";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import {
  evaluateDmnRules,
  outputsMeetExpectation,
  parseDmnRules,
} from "@/lib/dmn-evaluate";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/dmn/:id/batch-test — Batch test DMN decision
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth("admin", "process_owner");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("bpm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = dmnBatchTestSchema.safeParse(await req.json());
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

  // [OP-520] Each case is evaluated; the stub returned no matches and
  // `passed: true` for every case. `passed` is set when the case states
  // expected outputs, and coverage is counted over the rules.
  const results = body.data.testCases.map((tc, idx) => {
    const evaluation = evaluateDmnRules(decision, tc.inputs);
    return {
      testCaseIndex: idx,
      inputs: tc.inputs,
      matchedRules: evaluation.matchedRules,
      outputs: evaluation.outputs,
      ...(tc.expectedOutputs
        ? {
            passed: outputsMeetExpectation(
              evaluation.outputs,
              tc.expectedOutputs,
            ),
          }
        : {}),
    };
  });

  const allMatchedRules = new Set(results.flatMap((r) => r.matchedRules));
  const totalRules = parseDmnRules(decision.dmnXml).length;
  const untriggeredRules = Array.from(
    { length: totalRules },
    (_, i) => i,
  ).filter((i) => !allMatchedRules.has(i));

  return Response.json({
    data: {
      results,
      coverage: {
        triggeredRules: allMatchedRules.size,
        totalRules,
        untriggeredRules,
        coveragePct:
          totalRules > 0 ? (allMatchedRules.size / totalRules) * 100 : 100,
      },
    },
  });
});
