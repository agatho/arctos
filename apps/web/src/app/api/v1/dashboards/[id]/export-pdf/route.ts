import {
  db,
  customDashboard,
  customDashboardWidget,
  widgetDefinition,
} from "@grc/db";
import { exportPdfSchema } from "@grc/shared";
import { eq, and, isNull } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { organisationTimeZone, resolveOutputLocale } from "@/lib/output-locale";
import { outputFormatter } from "@/lib/output-i18n";
import { documentText } from "@/lib/reports/document-i18n";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";

// POST /api/v1/dashboards/:id/export-pdf — Export dashboard as PDF
export const POST = withErrorHandler(async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const ctx = await withAuth();
  if (ctx instanceof Response) return ctx;

  const { id } = await params;

  // Parse body (format options)
  let format: "a4_landscape" | "a4_portrait" = "a4_landscape";
  try {
    const body = await req.json();
    const parsed = exportPdfSchema.safeParse(body);
    if (parsed.success) {
      format = parsed.data.format;
    }
  } catch {
    // Body may be empty, use defaults
  }

  // Verify dashboard exists and user has access
  const dashboard = await db.query.customDashboard.findFirst({
    where: and(
      eq(customDashboard.id, id),
      eq(customDashboard.orgId, ctx.orgId),
      isNull(customDashboard.deletedAt),
    ),
  });

  if (!dashboard) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  if (dashboard.visibility === "personal" && dashboard.userId !== ctx.userId) {
    return Response.json({ error: "Not found" }, { status: 404 });
  }

  // Fetch widgets for the report
  const widgets = await db
    .select({
      id: customDashboardWidget.id,
      positionJson: customDashboardWidget.positionJson,
      configJson: customDashboardWidget.configJson,
      definitionKey: widgetDefinition.key,
      definitionNameDe: widgetDefinition.nameDe,
      definitionNameEn: widgetDefinition.nameEn,
      definitionType: widgetDefinition.type,
    })
    .from(customDashboardWidget)
    .innerJoin(
      widgetDefinition,
      eq(customDashboardWidget.widgetDefinitionId, widgetDefinition.id),
    )
    .where(eq(customDashboardWidget.dashboardId, id))
    .orderBy(customDashboardWidget.sortOrder);

  // [OP-412] An HTML overview of the dashboard's widgets (names, types, data
  // sources), not a PDF and without widget data; the dashboard page prints
  // itself to PDF instead. Every interpolated value is escaped: dashboard
  // and widget names are user input and went into the HTML as given.
  const esc = (v: unknown) =>
    String(v ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  const isLandscape = format === "a4_landscape";
  // [OP-497] In the requester's language (lang query param, then their
  // stored language, then the org default).
  const locale = await resolveOutputLocale(req, ctx);
  // [OP-506] Timestamps in the organisation's time zone.
  const timeZone = await organisationTimeZone(ctx.orgId);
  const t = documentText(locale, "dashboardExport");
  const now = outputFormatter(locale, timeZone).dateTime(new Date());

  const htmlContent = `<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="UTF-8">
  <title>${esc(dashboard.name)}</title>
  <style>
    @page { size: A4 ${isLandscape ? "landscape" : "portrait"}; margin: 20mm; }
    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #1a1a1a; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #3B82F6; padding-bottom: 12px; margin-bottom: 24px; }
    .header h1 { font-size: 24px; margin: 0; }
    .header .meta { font-size: 12px; color: #666; text-align: right; }
    .widget-grid { display: grid; grid-template-columns: repeat(${isLandscape ? 3 : 2}, 1fr); gap: 16px; }
    .widget-card { border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; }
    .widget-card h3 { margin: 0 0 8px 0; font-size: 14px; color: #374151; }
    .widget-card .type-badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 11px; background: #EFF6FF; color: #3B82F6; }
    .widget-card .data-source { font-size: 11px; color: #9CA3AF; margin-top: 8px; }
    .footer { margin-top: 32px; border-top: 1px solid #e5e7eb; padding-top: 12px; font-size: 10px; color: #9CA3AF; text-align: center; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>${esc(dashboard.name)}</h1>
      ${dashboard.description ? `<p style="margin:4px 0 0;color:#666;font-size:13px;">${esc(dashboard.description)}</p>` : ""}
    </div>
    <div class="meta">
      <div>${esc(t("created", { date: now }))}</div>
      <div>${esc(t("title"))}</div>
    </div>
  </div>
  <div class="widget-grid">
    ${widgets
      .map(
        (w) => `
    <div class="widget-card">
      <span class="type-badge">${esc(w.definitionType.toUpperCase())}</span>
      <h3>${esc(locale === "en" ? w.definitionNameEn || w.definitionNameDe : w.definitionNameDe)}</h3>
      <div class="data-source">${esc((w.configJson as Record<string, unknown>)?.dataSource ?? "-")}</div>
    </div>`,
      )
      .join("")}
  </div>
  <div class="footer">
    ARCTOS GRC Platform &mdash; ${esc(t("title"))} &mdash; ${esc(now)}
  </div>
</body>
</html>`;

  return new Response(htmlContent, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `attachment; filename="dashboard-${id}.html"`,
    },
  });
});
