import { db, bowtieElement, bowtiePath, risk } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { saveBowtieSchema } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

/**
 * [ARCTOS-FULL-2026-08-31 / WP2 · S01-01] Cross-Tenant-IDOR.
 *
 * `bowtie_path` carried neither `org_id` nor RLS, and this route filtered
 * the table exclusively by the `riskId` taken from the path. Any
 * authenticated user of tenant A could thereby call
 *   GET  /api/v1/erm/bowtie/<UUID of a risk of tenant B>
 * and read the bowtie paths of the foreign risk, and with a PUT to the same
 * URL (line "delete where riskId") delete ALL paths of the foreign risk and
 * replace them with their own. The sibling table `bowtieElement` was
 * correctly org-filtered in the same file.
 *
 * The fix has two halves, deliberately both:
 *  - DB: migration 0391 gives `bowtie_path` RLS+FORCE with a policy that
 *    checks the parent record via `risk.org_id`.
 *  - Route: the existence of the risk IN THE OWN ORG is checked explicitly
 *    before anything happens — otherwise an access to a foreign risk
 *    silently returns `paths: []` and a PUT would go ahead (unsuccessfully
 *    under RLS, but without feedback). 404 is the right answer, not 200 with
 *    an empty result.
 */
async function assertRiskInOrg(
  riskId: string,
  orgId: string,
): Promise<Response | null> {
  const [own] = await db
    .select({ id: risk.id })
    .from(risk)
    .where(
      and(eq(risk.id, riskId), eq(risk.orgId, orgId), isNull(risk.deletedAt)),
    )
    .limit(1);
  if (!own) return Response.json({ error: "Not found" }, { status: 404 });
  return null;
}

// GET /api/v1/erm/bowtie/:riskId — Get bow-tie data for risk
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ riskId: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { riskId } = await params;

  const notOurs = await assertRiskInOrg(riskId, ctx.orgId);
  if (notOurs) return notOurs;

  const [elements, paths] = await Promise.all([
    db
      .select()
      .from(bowtieElement)
      .where(
        and(
          eq(bowtieElement.riskId, riskId),
          eq(bowtieElement.orgId, ctx.orgId),
        ),
      )
      .orderBy(bowtieElement.sortOrder),
    db
      .select()
      .from(bowtiePath)
      .where(eq(bowtiePath.riskId, riskId))
      .orderBy(bowtiePath.sortOrder),
  ]);

  return Response.json({ data: { riskId, elements, paths } });
});
// PUT /api/v1/erm/bowtie/:riskId — Save bow-tie (full replace)
export const PUT = withErrorHandler(async function PUT(
  req: Request,
  { params }: { params: Promise<{ riskId: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const { riskId } = await params;

  const notOurs = await assertRiskInOrg(riskId, ctx.orgId);
  if (notOurs) return notOurs;

  const body = saveBowtieSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  // [OP-363] The full replace deletes every element and inserts new rows
  // with new ids, so a path could only ever name an element that no longer
  // existed: every bow-tie with a path failed on the foreign key. Paths now
  // name elements of this request by their reference id, and each end must
  // have the right type.
  const typeByRef = new Map<string, string>();
  for (const elem of body.data.elements) {
    if (!elem.id) continue;
    if (typeByRef.has(elem.id)) {
      return Response.json(
        { error: `Duplicate element id ${elem.id}` },
        { status: 422 },
      );
    }
    typeByRef.set(elem.id, elem.type);
  }
  const wrongRef = (ref: string, type: string) => typeByRef.get(ref) !== type;
  for (const path of body.data.paths) {
    if (
      wrongRef(path.sourceElementId, "cause") ||
      wrongRef(path.targetElementId, "consequence") ||
      (path.barrierIds ?? []).some((b) => wrongRef(b, "barrier"))
    ) {
      return Response.json(
        {
          error:
            "Each path must lead from a cause to a consequence of this request, through barriers of this request.",
          detailCode: "bowtie_path_invalid",
        },
        { status: 422 },
      );
    }
  }

  const result = await withAuditContext(ctx, async (tx) => {
    // Delete existing bow-tie data
    await tx.delete(bowtiePath).where(eq(bowtiePath.riskId, riskId));
    await tx
      .delete(bowtieElement)
      .where(
        and(
          eq(bowtieElement.riskId, riskId),
          eq(bowtieElement.orgId, ctx.orgId),
        ),
      );

    // Insert new elements
    const insertedElements = [];
    const storedId = new Map<string, string>();
    for (const { id: ref, ...elem } of body.data.elements) {
      const [inserted] = await tx
        .insert(bowtieElement)
        .values({
          orgId: ctx.orgId,
          riskId,
          ...elem,
        })
        .returning();
      insertedElements.push(inserted);
      if (ref) storedId.set(ref, inserted.id);
    }

    // Insert paths, with the references rewritten to the stored ids
    for (const path of body.data.paths) {
      await tx.insert(bowtiePath).values({
        riskId,
        sourceElementId: storedId.get(path.sourceElementId)!,
        targetElementId: storedId.get(path.targetElementId)!,
        barrierIds: (path.barrierIds ?? []).map((b) => storedId.get(b)!),
        sortOrder: path.sortOrder,
      });
    }

    return insertedElements;
  });

  return Response.json({ data: result });
});
