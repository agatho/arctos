// GET /api/v1/bi-reports/executions/:id/download — the file of a completed run
//
// [OP-357] The worker job bi-report-executor renders queued runs and stores
// the file through the platform's storage abstraction under
// "{orgId}/bi-reports/{executionId}.{ext}". This route serves it to members
// of the organisation; the mail to a schedule's recipients links here
// through the BI reports page.

import { db, biReportExecution, biReport } from "@grc/db";
import { requireModule } from "@grc/auth";
import { BI_OUTPUT_TYPES, type BiRenderableFormat } from "@grc/reporting";
import {
  getFileStorage,
  orgScopedStorage,
  FileNotFoundInStorageError,
} from "@grc/shared/lib/file-storage";
import { and, eq } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";

export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("reporting", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;
  const { id } = await params;

  const [row] = await db
    .select({
      status: biReportExecution.status,
      outputFormat: biReportExecution.outputFormat,
      filePath: biReportExecution.filePath,
      completedAt: biReportExecution.completedAt,
      reportName: biReport.name,
    })
    .from(biReportExecution)
    .innerJoin(biReport, eq(biReport.id, biReportExecution.reportId))
    .where(
      and(eq(biReportExecution.id, id), eq(biReportExecution.orgId, ctx.orgId)),
    );
  if (!row) return Response.json({ error: "Not found" }, { status: 404 });
  if (row.status !== "completed" || !row.filePath) {
    return Response.json(
      { error: "The run has no file", code: "no_file", status: row.status },
      { status: 409 },
    );
  }

  const type = BI_OUTPUT_TYPES[row.outputFormat as BiRenderableFormat];
  if (!type) return Response.json({ error: "Not found" }, { status: 404 });

  let buffer: Buffer;
  try {
    buffer = await orgScopedStorage(getFileStorage(), ctx.orgId).get(
      row.filePath,
    );
  } catch (err) {
    if (err instanceof FileNotFoundInStorageError) {
      return Response.json(
        { error: "File not found in storage" },
        { status: 404 },
      );
    }
    throw err;
  }

  const stamp = (row.completedAt ?? new Date()).toISOString().slice(0, 10);
  const base =
    row.reportName
      .normalize("NFKD")
      .replace(/[^\w.-]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 80) || "report";
  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": type.contentType,
      "Content-Disposition": `attachment; filename="${base}_${stamp}.${type.extension}"`,
      "Cache-Control": "no-store",
    },
  });
});
