import { roniScenarioSchema } from "@grc/shared";
import { withAuth } from "@/lib/api";
import { problem } from "@/lib/api-errors";
import {
  budgetCutScenario,
  currentOrgRoni,
  entityTitles,
  latestRoiCalculations,
  titleOf,
} from "@/lib/budget/roi-figures";
// withErrorHandler opens the requestDbStorage.run() frame that withAuth needs
// to bind the org-pinned connection (see the other budget routes).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/budget/roi/scenario — budget cut what-if, { cutPercent }
//
// [OP-471] The slider on budget/roi. Computes, persists nothing: the
// investments with the lowest ROI are dropped until the cut is covered
// (the rule of POST /roni/scenario, lib/budget/roi-figures), over the latest
// calculation per entity. `newRoni` is the organisation's current RONI plus
// the risk reduction the dropped investments bought; `deltaRoni` is that
// increase alone. [OP-481] The current RONI is the exposure of the accepted
// risks, as on the page; it used to be the sum of every treatment's inherent
// ALE.
export const POST = withErrorHandler(async function POST(req: Request) {
  // [OP-513] not the auditor: the third line reviews, it does not author
  // the records it audits (role matrix: "read-only cross-module")
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const parsed = roniScenarioSchema.safeParse(
    await req.json().catch(() => null),
  );
  if (!parsed.success) {
    return problem.validation({
      requestId: req.headers.get("x-request-id") ?? "",
      instance: req.url,
      errors: parsed.error.issues.map((i) => ({
        path: i.path.map(String).join("."),
        message: i.message,
      })),
    });
  }

  const calcs = await latestRoiCalculations(ctx.orgId);
  const scenario = budgetCutScenario(calcs, parsed.data.cutPercent);
  const currentRoni = await currentOrgRoni(ctx.orgId);
  const titles = await entityTitles(ctx.orgId, scenario.dropped);
  const round2 = (n: number) => Math.round(n * 100) / 100;

  return Response.json({
    data: {
      cutPercent: scenario.cutPercent,
      totalBudget: scenario.totalBudget,
      cutAmount: scenario.cutAmount,
      actualCutAmount: scenario.actualCutAmount,
      droppedTreatments: scenario.dropped.map((d) => ({
        ...d,
        entityTitle: titleOf(titles, d),
      })),
      currentRoni: round2(currentRoni),
      newRoni: round2(currentRoni + scenario.lostAleReduction),
      deltaRoni: scenario.lostAleReduction,
      remainingProtection: round2(
        scenario.currentTotalAleReduction - scenario.lostAleReduction,
      ),
    },
  });
});
