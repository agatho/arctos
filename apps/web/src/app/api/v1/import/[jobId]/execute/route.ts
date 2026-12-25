import { db, importJob } from "@grc/db";
import { eq, and } from "drizzle-orm";
import { withAuth, withAuditContext } from "@/lib/api";
import { executeImport } from "@/lib/import-export/import-executor";
import { importJobRows, REUPLOAD_REQUIRED } from "@/lib/import-export/job-rows";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { log } from "@/lib/logger";
import { resolveOutputLocale } from "@/lib/output-locale";

// POST /api/v1/import/:jobId/execute — Run import in single transaction
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const { jobId } = await params;

  const [job] = await db
    .select()
    .from(importJob)
    .where(and(eq(importJob.id, jobId), eq(importJob.orgId, ctx.orgId)));

  if (!job) {
    return Response.json({ error: "Import job not found" }, { status: 404 });
  }

  if (job.status !== "validated") {
    return Response.json(
      {
        error: `Cannot execute in status '${job.status}'. Must be 'validated'. Run validation first.`,
      },
      { status: 409 },
    );
  }

  const mapping = job.columnMapping as Record<string, string | null>;
  if (!mapping) {
    return Response.json(
      { error: "No column mapping found on this job" },
      { status: 400 },
    );
  }

  // [OP-367] Every row of the upload, not the five-row preview.
  const rawRows = importJobRows(job);
  if (rawRows === null) {
    return Response.json({ error: REUPLOAD_REQUIRED }, { status: 409 });
  }
  if (rawRows.length === 0) {
    return Response.json(
      { error: "No rows available for import" },
      { status: 400 },
    );
  }

  try {
    // Update status to executing
    await withAuditContext(ctx, async (tx) => {
      await tx
        .update(importJob)
        .set({ status: "executing" })
        .where(eq(importJob.id, jobId));
    });

    // Execute the import in a single transaction
    const result = await executeImport(
      rawRows,
      mapping,
      job.entityType,
      ctx.orgId,
      ctx.userId,
      // [OP-497] Log messages in the requester's language, with code + params.
      await resolveOutputLocale(req, ctx),
    );

    // Update job with results
    const finalStatus = result.failed > 0 ? "failed" : "completed";
    await withAuditContext(ctx, async (tx) => {
      await tx
        .update(importJob)
        .set({
          status: finalStatus,
          importedRows: result.imported,
          errorRows: result.failed > 0 ? rawRows.length : 0,
          logJson: result.log,
          completedAt: new Date(),
        })
        .where(eq(importJob.id, jobId));
    });

    return Response.json({
      imported: result.imported,
      failed: result.failed,
      status: finalStatus,
      log: result.log,
    });
  } catch (err) {
    // Update status to failed
    await withAuditContext(ctx, async (tx) => {
      await tx
        .update(importJob)
        .set({
          status: "failed",
          logJson: [
            {
              rowNumber: 0,
              status: "error",
              error: err instanceof Error ? err.message : String(err),
            },
          ],
          completedAt: new Date(),
        })
        .where(eq(importJob.id, jobId));
    });

    // #SEC-LEAK-FIX: the importJob.logJson row above already captures
    // the error detail for the admin who triggered the job (visible
    // via GET /api/v1/import/{jobId}). The response body itself stays
    // generic so the detail isn't double-emitted to the network.
    log.error("[import/execute] failed", { err });
    return Response.json({ error: "Import execution failed" }, { status: 500 });
  }
});
