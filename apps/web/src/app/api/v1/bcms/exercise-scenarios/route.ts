// [OP-397] GET /api/v1/bcms/exercise-scenarios — the platform-wide scenario
// templates (bc_exercise_scenario has no org_id). The table existed without
// a route and without content; migration 0501 brings three templates.

import { db, bcExerciseScenario } from "@grc/db";
import { requireModule } from "@grc/auth";
import { asc, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("bcms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const rows = await db
    .select()
    .from(bcExerciseScenario)
    .where(eq(bcExerciseScenario.isTemplate, true))
    .orderBy(asc(bcExerciseScenario.difficulty), asc(bcExerciseScenario.id));
  return Response.json({ data: rows });
});
