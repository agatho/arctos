import {
  db,
  assessmentControlEval,
  assessmentRun,
  evalResultEnum,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import { submitControlEvalSchema } from "@grc/shared";
import { parseQueryParams, uuidQueryParam } from "@/lib/query-schema";
import { eq, and, sql, desc } from "drizzle-orm";
import {
  withAuth,
  withAuditContext,
  paginate,
  paginatedResponse,
} from "@/lib/api";
import { z } from "zod";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// GET /api/v1/isms/assessments/[id]/evaluations
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  // #S04-09 (ARCTOS-FULL-2026-08-31): query parameters are now validated
  // against a schema instead of being read as `string | null` and cast
  // with `as <enum>`. An unknown filter value used to reach Postgres and
  // surface as a 500 (`invalid input value for enum …`); it is a 422 now,
  // and free-text search terms are length-bounded.
  const evaluationListQuerySchema = z.object({
    result: z.enum(evalResultEnum.enumValues).optional(),
    // Were passed to eq() unvalidated: a non-UUID produced a Postgres
    // "invalid input syntax for type uuid" 500.
    assetId: uuidQueryParam,
    controlId: uuidQueryParam,
  });

  const { page, limit, offset, searchParams } = paginate(req);
  const q = parseQueryParams(evaluationListQuerySchema, searchParams);
  if (!q.ok)
    return Response.json(
      { error: q.message, details: q.details },
      { status: 422 },
    );
  const resultFilter = q.data.result ?? null;
  const assetId = q.data.assetId ?? null;
  const controlId = q.data.controlId ?? null;

  const conditions: ReturnType<typeof eq>[] = [
    eq(assessmentControlEval.orgId, ctx.orgId),
    eq(assessmentControlEval.assessmentRunId, id),
  ];
  if (resultFilter) {
    conditions.push(
      eq(
        assessmentControlEval.result,
        resultFilter as
          | "effective"
          | "partially_effective"
          | "ineffective"
          | "not_applicable"
          | "not_evaluated",
      ),
    );
  }
  if (assetId) {
    conditions.push(eq(assessmentControlEval.assetId, assetId));
  }
  if (controlId) {
    conditions.push(eq(assessmentControlEval.controlId, controlId));
  }

  const rows = await db
    .select()
    .from(assessmentControlEval)
    .where(and(...conditions))
    .orderBy(desc(assessmentControlEval.createdAt))
    .limit(limit)
    .offset(offset);

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(assessmentControlEval)
    .where(and(...conditions));

  return paginatedResponse(rows, total, page, limit);
});
// POST /api/v1/isms/assessments/[id]/evaluations — single or bulk submit
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { id } = await params;
  const body = await req.json();

  // Support bulk: if body is array, validate each; else single
  const items = Array.isArray(body) ? body : [body];
  if (items.length > 100) {
    return Response.json(
      {
        error: "Maximum 100 evaluations per request",
        detailCode: "bulk_limit",
      },
      { status: 400 },
    );
  }

  const parsed = items.map((item) => submitControlEvalSchema.safeParse(item));
  const errors = parsed
    .map((p, i) => (p.success ? null : { index: i, error: p.error.flatten() }))
    .filter(Boolean);
  if (errors.length > 0) {
    return Response.json(
      { error: "Validation failed", details: errors },
      { status: 400 },
    );
  }

  const validData = parsed
    .filter(
      (
        p,
      ): p is {
        success: true;
        data: {
          controlId: string;
          assetId?: string;
          result:
            | "effective"
            | "partially_effective"
            | "ineffective"
            | "not_applicable"
            | "not_evaluated";
          evidence?: string;
          notes?: string;
          evidenceDocumentIds: string[];
          currentMaturity?: number;
          targetMaturity?: number;
        };
      } => p.success,
    )
    .map((p) => p.data);

  const result = await withAuditContext(ctx, async (tx) => {
    const created = [];
    for (const data of validData) {
      // Upsert: if eval for same run+control+asset exists, update it
      const existingConditions = [
        eq(assessmentControlEval.assessmentRunId, id),
        eq(assessmentControlEval.controlId, data.controlId),
        eq(assessmentControlEval.orgId, ctx.orgId),
      ];

      const [existing] = await tx
        .select()
        .from(assessmentControlEval)
        .where(and(...existingConditions))
        .limit(1);

      if (existing && (!data.assetId || existing.assetId === data.assetId)) {
        const [updated] = await tx
          .update(assessmentControlEval)
          .set({
            result: data.result,
            evidence: data.evidence ?? null,
            notes: data.notes ?? null,
            evidenceDocumentIds: data.evidenceDocumentIds,
            currentMaturity: data.currentMaturity ?? null,
            targetMaturity: data.targetMaturity ?? null,
            assessedBy: ctx.userId,
            assessedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(assessmentControlEval.id, existing.id))
          .returning();
        created.push(updated);
      } else {
        const [inserted] = await tx
          .insert(assessmentControlEval)
          .values({
            orgId: ctx.orgId,
            assessmentRunId: id,
            controlId: data.controlId,
            assetId: data.assetId ?? null,
            result: data.result,
            evidence: data.evidence ?? null,
            notes: data.notes ?? null,
            evidenceDocumentIds: data.evidenceDocumentIds,
            currentMaturity: data.currentMaturity ?? null,
            targetMaturity: data.targetMaturity ?? null,
            assessedBy: ctx.userId,
            assessedAt: new Date(),
          })
          .returning();
        created.push(inserted);
      }
    }

    // Update completion stats on assessment run
    const [stats] = await tx
      .select({
        total: sql<number>`count(*)::int`,
        completed: sql<number>`count(*) filter (where result != 'not_evaluated')::int`,
      })
      .from(assessmentControlEval)
      .where(
        and(
          eq(assessmentControlEval.assessmentRunId, id),
          eq(assessmentControlEval.orgId, ctx.orgId),
        ),
      );

    const pct =
      stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0;
    await tx
      .update(assessmentRun)
      .set({
        completedEvaluations: stats.completed,
        totalEvaluations: stats.total,
        completionPercentage: pct,
        updatedAt: new Date(),
      })
      .where(and(eq(assessmentRun.id, id), eq(assessmentRun.orgId, ctx.orgId)));

    return created;
  });

  return Response.json(
    { data: Array.isArray(body) ? result : result[0] },
    { status: 201 },
  );
});
