// [OP-397] Injects of an exercise run against a scenario template.
//
// bc_exercise_inject_log existed without a route: an exercise could name a
// scenario only in free text, injects could not be triggered and team
// responses not recorded.
//
// GET   — the scenario's injects in order, each with its log entry, if any.
// POST  — { injectIndex } triggers an inject; only while the exercise is
//         executing, each inject once.
// PATCH — { injectIndex, teamResponse?, observerNotes?, scores? } records the
//         response to a triggered inject (executing or evaluation).

import {
  db,
  bcExercise,
  bcExerciseInjectLog,
  bcExerciseScenario,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { logInjectResponseSchema } from "@grc/shared";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { withAuditContext, withAuth, type ApiContext } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import { invalidUuidParam, isUuidParam } from "@/lib/query-schema";

type RouteParams = { params: Promise<{ id: string }> };

const triggerSchema = z.object({ injectIndex: z.number().int().min(0) });

async function load(ctx: ApiContext, id: string) {
  const [exercise] = await db
    .select({
      id: bcExercise.id,
      status: bcExercise.status,
      scenarioId: bcExercise.scenarioId,
    })
    .from(bcExercise)
    .where(and(eq(bcExercise.id, id), eq(bcExercise.orgId, ctx.orgId)));
  if (!exercise) return null;
  const [scenario] = exercise.scenarioId
    ? await db
        .select()
        .from(bcExerciseScenario)
        .where(eq(bcExerciseScenario.id, exercise.scenarioId))
    : [];
  const injects = Array.isArray(scenario?.injects)
    ? (scenario.injects as Array<Record<string, unknown>>)
    : [];
  return { exercise, scenario: scenario ?? null, injects };
}

async function guard(
  req: Request,
  params: RouteParams["params"],
  write: boolean,
) {
  const ctx = write
    ? await withAuth("admin", "risk_manager")
    : await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("bcms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id } = await params;
  if (!isUuidParam(id)) return invalidUuidParam(req, "id");
  const loaded = await load(ctx, id);
  if (!loaded) {
    return Response.json({ error: "Exercise not found" }, { status: 404 });
  }
  return { ctx, ...loaded };
}

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: RouteParams,
) {
  const g = await guard(req, params, false);
  if (g instanceof Response) return g;

  const logs = await db
    .select()
    .from(bcExerciseInjectLog)
    .where(eq(bcExerciseInjectLog.exerciseId, g.exercise.id))
    .orderBy(asc(bcExerciseInjectLog.injectIndex));
  const byIndex = new Map(logs.map((l) => [l.injectIndex, l]));

  return Response.json({
    data: {
      exerciseStatus: g.exercise.status,
      scenario: g.scenario
        ? {
            id: g.scenario.id,
            name: g.scenario.name,
            description: g.scenario.description,
            crisisType: g.scenario.crisisType,
            durationHours: g.scenario.durationHours,
            difficulty: g.scenario.difficulty,
          }
        : null,
      injects: g.injects.map((inject, index) => ({
        index,
        ...inject,
        log: byIndex.get(index) ?? null,
      })),
    },
  });
});

export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: RouteParams,
) {
  const g = await guard(req, params, true);
  if (g instanceof Response) return g;

  const body = triggerSchema.safeParse(await req.json().catch(() => null));
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  if (g.exercise.status !== "executing") {
    return Response.json(
      {
        error: "Injects can only be triggered while the exercise is executing",
      },
      { status: 409 },
    );
  }
  if (body.data.injectIndex >= g.injects.length) {
    return Response.json(
      { error: "The scenario has no inject with this index" },
      { status: 422 },
    );
  }
  const [already] = await db
    .select({ id: bcExerciseInjectLog.id })
    .from(bcExerciseInjectLog)
    .where(
      and(
        eq(bcExerciseInjectLog.exerciseId, g.exercise.id),
        eq(bcExerciseInjectLog.injectIndex, body.data.injectIndex),
      ),
    );
  if (already) {
    return Response.json(
      { error: "This inject was already triggered" },
      { status: 409 },
    );
  }

  const row = await withAuditContext(g.ctx, async (tx) => {
    const [created] = await tx
      .insert(bcExerciseInjectLog)
      .values({
        exerciseId: g.exercise.id,
        injectIndex: body.data.injectIndex,
      })
      .returning();
    return created;
  });
  return Response.json({ data: row }, { status: 201 });
});

export const PATCH = withErrorHandler(async function PATCH(
  req: Request,
  { params }: RouteParams,
) {
  const g = await guard(req, params, true);
  if (g instanceof Response) return g;

  const body = logInjectResponseSchema.safeParse(
    await req.json().catch(() => null),
  );
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }
  if (!["executing", "evaluation"].includes(g.exercise.status)) {
    return Response.json(
      {
        error:
          "Responses can only be recorded while the exercise is executing or being evaluated",
      },
      { status: 409 },
    );
  }

  const { injectIndex, ...response } = body.data;
  const updated = await withAuditContext(g.ctx, async (tx) => {
    const [row] = await tx
      .update(bcExerciseInjectLog)
      .set({ ...response, respondedAt: new Date() })
      .where(
        and(
          eq(bcExerciseInjectLog.exerciseId, g.exercise.id),
          eq(bcExerciseInjectLog.injectIndex, injectIndex),
        ),
      )
      .returning();
    return row;
  });
  if (!updated) {
    return Response.json(
      { error: "This inject has not been triggered" },
      { status: 409 },
    );
  }
  return Response.json({ data: updated });
});
