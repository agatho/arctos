import { db, importJob } from "@grc/db";
import { eq, and } from "drizzle-orm";
import { importValidateSchema } from "@grc/shared";
import { withAuth, withAuditContext } from "@/lib/api";
import { validateRows } from "@/lib/import-export/validation-engine";
import { importJobRows, REUPLOAD_REQUIRED } from "@/lib/import-export/job-rows";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { log } from "@/lib/logger";
import { resolveOutputLocale } from "@/lib/output-locale";

// POST /api/v1/import/:jobId/validate — Validate all rows with mapping
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const { jobId } = await params;

  const body = importValidateSchema.safeParse(await req.json());
  if (!body.success) {
    return Response.json(
      { error: "Validation failed", details: body.error.flatten() },
      { status: 422 },
    );
  }

  const [job] = await db
    .select()
    .from(importJob)
    .where(and(eq(importJob.id, jobId), eq(importJob.orgId, ctx.orgId)));

  if (!job) {
    return Response.json({ error: "Import job not found" }, { status: 404 });
  }

  if (!["mapping", "validated"].includes(job.status)) {
    return Response.json(
      {
        error: `Cannot validate in status '${job.status}'. Must be 'mapping' or 'validated'.`,
      },
      { status: 409 },
    );
  }

  // Use provided mapping or fall back to stored mapping
  const mapping =
    body.data.mapping ?? (job.columnMapping as Record<string, string | null>);

  if (!mapping) {
    return Response.json(
      { error: "No column mapping available. Map columns first." },
      { status: 400 },
    );
  }

  if (importJobRows(job) === null) {
    return Response.json({ error: REUPLOAD_REQUIRED }, { status: 409 });
  }

  try {
    // Update status to validating
    await withAuditContext(ctx, async (tx) => {
      await tx
        .update(importJob)
        .set({ status: "validating", columnMapping: mapping })
        .where(eq(importJob.id, jobId));
    });

    // [OP-367] Every row of the upload, not the five-row preview.
    const rawRows = importJobRows(job) ?? [];
    const result = await validateRows(
      rawRows,
      mapping as Record<string, string | null>,
      job.entityType,
      ctx.orgId,
      // [OP-497] Messages in the requester's language; each error also
      // carries a code + params the page renders.
      await resolveOutputLocale(req, ctx),
    );

    // Update job with validation results
    await withAuditContext(ctx, async (tx) => {
      await tx
        .update(importJob)
        .set({
          status: "validated",
          validRows: result.validRows,
          errorRows: result.errorRows,
          validationErrors: result.errors,
          columnMapping: mapping,
        })
        .where(eq(importJob.id, jobId));
    });

    return Response.json({
      totalRows: result.totalRows,
      validRows: result.validRows,
      errorRows: result.errorRows,
      errors: result.errors,
      previewRows: result.previewRows?.slice(0, 10),
      dryRun: body.data.dryRun,
    });
  } catch (err) {
    // Update status to failed
    await withAuditContext(ctx, async (tx) => {
      await tx
        .update(importJob)
        .set({ status: "failed" })
        .where(eq(importJob.id, jobId));
    });

    // #SEC-LEAK-FIX: see /import/[jobId]/execute — the importJob.status
    // = "failed" transition is the operator's signal; detail isn't
    // needed in the response body.
    log.error("[import/validate] failed", { err });
    return Response.json({ error: "Validation failed" }, { status: 500 });
  }
});
