import { db, riskExecutiveSummary } from "@grc/db";
import { requireModule } from "@grc/auth";
import { eq, and } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { exportBoardPresentationSchema } from "@grc/shared";
import {
  renderReportDocumentPdf,
  type ReportDocumentSection,
} from "@grc/reporting";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { resolveOutputLocale } from "@/lib/output-locale";
import de from "../../../../../../messages/de/risk-quantification.json";
import en from "../../../../../../messages/en/risk-quantification.json";

// POST /api/v1/risk-quantification/export — Export board presentation
//
// [OP-379] Answered 202 "Export has been queued for processing" and queued
// nothing: no job, no file, no way to fetch a result. It now renders the
// executive summary as a PDF in the request (the report engine's PDF
// renderer) and returns the file. PPTX has no renderer in the product, so
// it is refused with 422 instead of being promised. Labels come from the
// risk-quantification message files in the requested language.
export const POST = withErrorHandler(async function POST(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("erm", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const parsed = exportBoardPresentationSchema.safeParse(await req.json());
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }
  const body = parsed.data;
  if (body.format !== "pdf") {
    return Response.json(
      {
        error:
          'Only PDF export is available; there is no PPTX renderer. Request format "pdf".',
        code: "format_not_available",
      },
      { status: 422 },
    );
  }

  const [summary] = await db
    .select()
    .from(riskExecutiveSummary)
    .where(
      and(
        eq(riskExecutiveSummary.id, body.summaryId),
        eq(riskExecutiveSummary.orgId, ctx.orgId),
      ),
    );
  if (!summary)
    return Response.json({ error: "Summary not found" }, { status: 404 });

  // [OP-506] `language` in the body (the page sends the UI language), else
  // the standard resolution — it defaulted to German for every caller.
  const locale = body.language ?? (await resolveOutputLocale(req, ctx));
  const l = (locale === "en" ? en : de).boardExport;
  const topRisks = (summary.topRisks ?? []) as Array<{
    title: string;
    exposure: number;
    trend: "up" | "down" | "stable";
  }>;
  const recommendations = (summary.recommendations ?? []) as Array<{
    title: string;
    description: string;
    priority: "critical" | "high" | "medium" | "low";
  }>;
  const metrics = Object.entries(
    (summary.keyMetrics ?? {}) as Record<string, unknown>,
  ).filter(([, v]) => typeof v === "number" || typeof v === "string");

  const sections: ReportDocumentSection[] = [
    { kind: "heading", text: summary.title },
  ];
  if (summary.periodLabel) {
    sections.push({
      kind: "paragraph",
      text: `${l.period}: ${summary.periodLabel}`,
    });
  }
  if (summary.executiveSummary) {
    sections.push(
      { kind: "heading", text: l.executiveSummary },
      { kind: "paragraph", text: summary.executiveSummary },
    );
  }
  if (topRisks.length > 0) {
    sections.push({
      kind: "table",
      title: l.topRisks,
      headers: [l.risk, l.exposure, l.trend],
      rows: topRisks.map((r) => [
        r.title,
        r.exposure,
        l.trendValue[r.trend] ?? r.trend,
      ]),
    });
  }
  if (metrics.length > 0) {
    sections.push({
      kind: "table",
      title: l.keyMetrics,
      headers: [l.metric, l.value],
      rows: metrics.map(([k, v]) => [k, v as string | number]),
    });
  }
  if (recommendations.length > 0) {
    sections.push({
      kind: "table",
      title: l.recommendations,
      headers: [l.title, l.priority, l.description],
      rows: recommendations.map((r) => [
        r.title,
        l.priorityValue[r.priority] ?? r.priority,
        r.description,
      ]),
    });
  }

  const pdf = await renderReportDocumentPdf({
    generatedAt: new Date().toISOString(),
    branding: {
      primaryColor: "#1f2937",
      footerText: summary.title,
      confidentiality: l.confidential,
      logoUrl: null,
    },
    sections,
  });

  const fileName = `board-summary-${summary.id.slice(0, 8)}.pdf`;
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Content-Length": String(pdf.length),
    },
  });
});
