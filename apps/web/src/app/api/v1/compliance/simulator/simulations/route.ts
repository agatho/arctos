import { db, catalog, regulationSimulation } from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  runRegulatorySimulationSchema,
  simulationParametersSchemas,
} from "@grc/shared";
import { eq, and, desc, count, sql } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/compliance/simulator/simulations — List saved simulations
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { page, limit, offset, searchParams } = paginate(req);
  const scenarioFilter = searchParams.get("scenarioType");

  const conditions = [eq(regulationSimulation.orgId, ctx.orgId)];
  if (scenarioFilter) {
    conditions.push(eq(regulationSimulation.scenarioType, scenarioFilter));
  }
  const where = and(...conditions);

  const [rows, [{ total }]] = await Promise.all([
    db
      .select()
      .from(regulationSimulation)
      .where(where)
      .orderBy(desc(regulationSimulation.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: count() }).from(regulationSimulation).where(where),
  ]);

  return paginatedResponse(rows, total, page, limit);
});

type Effort = "S" | "M" | "L" | "XL";
const EFFORT_DAYS: Record<Effort, number> = { S: 2, M: 5, L: 15, XL: 30 };
// Calendar days a gap of each size takes to close, for the timeline.
const EFFORT_LEAD_DAYS: Record<Effort, number> = {
  S: 14,
  M: 30,
  L: 60,
  XL: 90,
};
// Gaps listed per simulation; the count and the cost cover all of them.
const MAX_LISTED_GAPS = 200;

interface Gap {
  requirement: string;
  missingControl: string;
  effort: Effort;
  estimatedCost: number;
}

// POST /api/v1/compliance/simulator/simulations — Run simulation
//
// [OP-378] This returned invented results. The score before the change was
// the constant 78.5 for every organisation, the gaps were a fixed list per
// scenario type ("AES-256 for data at rest" for any "tighten"), each gap
// lowered the score by a flat 2.5 points, and the day rate was the constant
// 1,200. The parameters were ignored.
//
// Now a simulation runs against one framework (catalog) and the
// organisation's controls mapped to its requirements (control.catalog_entry_id),
// the same link the framework-coverage view counts:
//
//   before    requirements with at least one control / all requirements
//   add_requirement, add_reporting
//             the given new requirements, uncovered by definition, are added:
//             after = covered / (all + new); each new one is a gap
//   tighten   only controls with status "effective" count:
//             after = effectively covered / all; the requirements covered
//             only by designed, implemented or ineffective controls are gaps
//   shorten_deadline
//             coverage does not change; the uncovered requirements are the
//             gaps and the timeline is compressed into the given months
//
// Cost per gap = effort days × the day rate given by the caller.
// missingControl is a code ("no_control", "not_effective") the page
// translates.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const body = await req.json();
  const parsed = runRegulatorySimulationSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: parsed.error.flatten() }, { status: 422 });
  }
  const data = parsed.data;
  const params = simulationParametersSchemas[data.scenarioType].safeParse(
    data.parameters,
  );
  if (!params.success) {
    return Response.json(
      {
        error: "Invalid parameters for this scenario",
        details: params.error.flatten(),
      },
      { status: 422 },
    );
  }
  const p = params.data;

  const [framework] = await db
    .select({ id: catalog.id, name: catalog.name })
    .from(catalog)
    .where(eq(catalog.id, p.catalogId));
  if (!framework) {
    return Response.json({ error: "Framework not found" }, { status: 404 });
  }

  // One row per requirement of the framework: covered by any live control
  // of the organisation, and by an effective one.
  const requirements = (await db.execute(sql`
    SELECT ce.code, ce.name,
           EXISTS (SELECT 1 FROM control c
                    WHERE c.catalog_entry_id = ce.id AND c.org_id = ${ctx.orgId}
                      AND c.deleted_at IS NULL) AS covered,
           EXISTS (SELECT 1 FROM control c
                    WHERE c.catalog_entry_id = ce.id AND c.org_id = ${ctx.orgId}
                      AND c.deleted_at IS NULL AND c.status = 'effective') AS effective
      FROM catalog_entry ce
     WHERE ce.catalog_id = ${p.catalogId}
     ORDER BY ce.sort_order, ce.code
  `)) as unknown as Array<{
    code: string;
    name: string;
    covered: boolean;
    effective: boolean;
  }>;
  if (requirements.length === 0) {
    return Response.json(
      {
        error: "The framework has no requirements to simulate against",
        detailCode: "framework_without_requirements",
      },
      { status: 422 },
    );
  }

  const total = requirements.length;
  const covered = requirements.filter((r) => r.covered).length;
  const pct = (n: number, d: number) => Math.round((n / d) * 10000) / 100;
  const beforeScore = pct(covered, total);
  const gap = (requirement: string, missing: string, effort: Effort): Gap => ({
    requirement,
    missingControl: missing,
    effort,
    estimatedCost: EFFORT_DAYS[effort] * p.dayRate,
  });

  let afterScore: number;
  let gaps: Gap[];
  let deadlineMonths: number | null = null;
  switch (data.scenarioType) {
    case "add_requirement":
    case "add_reporting": {
      const added = simulationParametersSchemas[data.scenarioType].parse(
        data.parameters,
      ).requirements;
      afterScore = pct(covered, total + added.length);
      gaps = added.map((r) =>
        gap(r.title, "no_control", r.effort ?? p.effortPerGap),
      );
      break;
    }
    case "tighten": {
      afterScore = pct(requirements.filter((r) => r.effective).length, total);
      gaps = requirements
        .filter((r) => r.covered && !r.effective)
        .map((r) =>
          gap(`${r.code} ${r.name}`, "not_effective", p.effortPerGap),
        );
      break;
    }
    case "shorten_deadline": {
      deadlineMonths = simulationParametersSchemas.shorten_deadline.parse(
        data.parameters,
      ).deadlineMonths;
      afterScore = beforeScore;
      gaps = requirements
        .filter((r) => !r.covered)
        .map((r) => gap(`${r.code} ${r.name}`, "no_control", p.effortPerGap));
      break;
    }
  }

  const estimatedTotalCost = gaps.reduce((s, g) => s + g.estimatedCost, 0);
  const listed = gaps.slice(0, MAX_LISTED_GAPS);

  const result = await withAuditContext(ctx, async (tx) => {
    const [row] = await tx
      .insert(regulationSimulation)
      .values({
        orgId: ctx.orgId,
        regulationName: data.regulationName,
        scenarioType: data.scenarioType,
        parametersJson: { ...p, frameworkName: framework.name },
        beforeScore: String(beforeScore),
        afterScore: String(afterScore),
        gapCount: gaps.length,
        gapsJson: listed,
        estimatedTotalCost: String(estimatedTotalCost),
        timelineJson: generateTimeline(listed, deadlineMonths),
        createdBy: ctx.userId,
      })
      .returning();

    return row;
  });

  return Response.json({ data: result }, { status: 201 });
});

// One milestone per gap, staggered by two weeks. With a deadline, the
// milestones are spread evenly up to it instead, and those whose own lead
// time does not fit before their date are marked at risk.
function generateTimeline(
  gaps: Gap[],
  deadlineMonths: number | null,
): Array<{ milestone: string; deadline: string; status: string }> {
  const now = new Date();
  const day = 86400000;
  const deadlineDays =
    deadlineMonths === null ? null : Math.round(deadlineMonths * 30.44);
  return gaps.map((g, i) => {
    const lead = EFFORT_LEAD_DAYS[g.effort];
    const days =
      deadlineDays === null
        ? lead + i * 14
        : Math.round(((i + 1) / gaps.length) * deadlineDays);
    return {
      milestone: `Implement: ${g.requirement}`,
      deadline: new Date(now.getTime() + days * day).toISOString().slice(0, 10),
      status: deadlineDays !== null && lead > days ? "at_risk" : "pending",
    };
  });
}
