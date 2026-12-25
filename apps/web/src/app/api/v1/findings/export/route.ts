import { db, dataExportLog } from "@grc/db";
import { requireModule } from "@grc/auth";
import { withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  exportEntities,
  EXPORT_CONTROL_PARAMS,
} from "@/lib/import-export/export-engine";
import { resolveOutputLocale } from "@/lib/output-locale";
import { log } from "@/lib/logger";

// GET /api/v1/findings/export?format=csv|xlsx
//
// #WAVE12-EXPORT-01: see /dpms/ropa/export/route.ts for the same
// "missing route → /[id] catch-all → empty 500" pattern. This route
// delegates to the finding entity registry entry added in PR #144.

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  // findings live in the ICS module per the controls/findings entity
  // graph; the requireModule key matches the existing /findings GET.
  const moduleCheck = await requireModule("ics", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const url = new URL(req.url);
  const format = url.searchParams.get("format") || "csv";
  if (!["csv", "xlsx"].includes(format)) {
    return Response.json(
      { error: "Invalid format. Supported: csv, xlsx" },
      { status: 422 },
    );
  }

  const filters: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    if (!EXPORT_CONTROL_PARAMS.includes(key)) {
      filters[key] = value;
    }
  });

  // [OP-497] Headers, values and dates in the requesting user's language.
  const locale = await resolveOutputLocale(url, ctx);
  const result = await exportEntities(
    "finding",
    format,
    filters,
    ctx.orgId,
    locale,
  );

  try {
    await db.insert(dataExportLog).values({
      orgId: ctx.orgId,
      userId: ctx.userId,
      exportType: format === "xlsx" ? "excel_export" : "csv_export",
      entityType: "finding",
      description: `Findings export (${format.toUpperCase()}, ${result.rowCount} records)`,
      recordCount: result.rowCount,
      containsPersonalData: false,
      fileName: result.fileName,
    });
  } catch (logErr) {
    log.error("[findings-export] export audit log write failed", {
      err: logErr,
    });
  }

  return new Response(new Uint8Array(result.data), {
    status: 200,
    headers: {
      "Content-Type": result.contentType,
      "Content-Disposition": `attachment; filename="${result.fileName}"`,
    },
  });
});
