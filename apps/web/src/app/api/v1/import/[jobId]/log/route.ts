import { db, importJob } from "@grc/db";
import { eq, and } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { escapeCsvField } from "@/lib/import-export/csv-sanitizer";
import type { ImportLogEntry, ValidationError } from "@grc/shared";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { importCatalogue } from "@/lib/import-export/import-labels";
import {
  importErrorDisplay,
  importFieldLabelFrom,
} from "@/lib/import-export/import-error-text";
import { resolveOutputLocale } from "@/lib/output-locale";

// GET /api/v1/import/:jobId/log — Row-level import log (JSON or CSV download)
// [OP-497] The CSV error report is in the requester's language (lang, then
// the stored user language): headers, status, field labels, and messages
// rendered from the stored code + params. The JSON stays as stored.
export const GET = withErrorHandler(async function GET(
  req: Request,
  { params }: { params: Promise<{ jobId: string }> },
) {
  const ctx = await withAuth("admin", "risk_manager", "auditor");
  if (ctx instanceof Response) return ctx;

  const { jobId } = await params;

  const [job] = await db
    .select()
    .from(importJob)
    .where(and(eq(importJob.id, jobId), eq(importJob.orgId, ctx.orgId)));

  if (!job) {
    return Response.json({ error: "Import job not found" }, { status: 404 });
  }

  const log = (job.logJson ?? []) as ImportLogEntry[];
  const validationErrors = (job.validationErrors ?? []) as ValidationError[];

  const url = new URL(req.url);
  const format = url.searchParams.get("format");

  // CSV download of error rows
  if (format === "csv") {
    const t = importCatalogue(await resolveOutputLocale(req, ctx));
    const entity = job.entityType;
    const errorEntries = [
      ...log
        .filter((entry) => entry.status === "error")
        .map((entry) => ({
          rowNumber: entry.rowNumber,
          entityId: entry.entityId ?? "",
          error: importErrorDisplay(t, entity, entry),
        })),
      ...validationErrors.map((e) => {
        const message = importErrorDisplay(t, entity, e);
        return {
          rowNumber: e.row,
          entityId: "",
          error: e.field
            ? `${importFieldLabelFrom(t, entity, e.field)}: ${message}`
            : message,
        };
      }),
    ];

    const csvHeader = [
      t("errorReport.row"),
      t("errorReport.status"),
      t("errorReport.entityId"),
      t("errorReport.error"),
    ]
      .map(escapeCsvField)
      .join(",");
    const statusLabel = escapeCsvField(t("errorReport.statuses.error"));
    const csvRows = errorEntries.map(
      (entry) =>
        `${entry.rowNumber},${statusLabel},${escapeCsvField(entry.entityId)},${escapeCsvField(entry.error)}`,
    );

    const csv = [csvHeader, ...csvRows].join("\n");
    const fileName = `import-errors-${jobId.slice(0, 8)}.csv`;

    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${fileName}"`,
      },
    });
  }

  // JSON response
  return Response.json({
    jobId: job.id,
    entityType: job.entityType,
    fileName: job.fileName,
    status: job.status,
    totalRows: job.totalRows,
    importedRows: job.importedRows,
    errorRows: job.errorRows,
    log,
    validationErrors,
  });
});
