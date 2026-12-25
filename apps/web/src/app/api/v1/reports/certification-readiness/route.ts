// GET /api/v1/reports/certification-readiness?format=pdf|xlsx&lang=de|en
//
// [OP-411] Auditor package of the certification audit preparation. The
// "Generate auditor package" button stored a readiness snapshot and told the
// user they would be notified when the package was ready; there was no
// package and no notification. This report is the package: the readiness
// score, every readiness check with its result and details (the same
// evaluation as /api/v1/isms/certification/readiness) and all open SoA gaps
// (applicable, not fully implemented) with the person responsible.

import {
  catalogEntry,
  db,
  evaluateCertReadinessChecks,
  soaEntry,
  user,
} from "@grc/db";
import { requireModule } from "@grc/auth";
import {
  CERT_READINESS_CHECKS,
  computeCertReadinessScore,
  type CertReadinessCheckResult,
} from "@grc/shared";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { searchParamsToObject, withAuth } from "@/lib/api";
import { withErrorHandler } from "@/lib/api-wrapper";
import {
  loadReportBranding,
  renderReportPdf,
  renderReportXlsx,
  reportFileResponse,
  reportLabel,
  soaImplementationLabel,
  REPORT_STYLES,
  type ReportCell,
  type ReportDefinition,
} from "@/lib/reporting";
import { translatorFromTrees } from "@/lib/output-i18n";
import deCertifications from "../../../../../../messages/de/certifications.json";
import enCertifications from "../../../../../../messages/en/certifications.json";

// [OP-546] Check labels come from the same `certifications` catalogue the
// page uses, keyed by check id.
const CERT_TREES = {
  de: { certifications: deCertifications },
  en: { certifications: enCertifications },
} as const;

function checkLabel(locale: "de" | "en", id: string, fallback: string) {
  const t = translatorFromTrees(
    CERT_TREES[locale],
    CERT_TREES.de,
    "certifications.readinessChecks",
  );
  return t.has(id) ? t(id) : fallback;
}

const querySchema = z.object({
  format: z.enum(["pdf", "xlsx"]).default("pdf"),
  lang: z.enum(["de", "en"]).default("de"),
  style: z.enum(REPORT_STYLES).optional(),
});

export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth(
    "admin",
    "ciso",
    "quality_manager",
    "risk_manager",
    "auditor",
  );
  if (ctx instanceof Response) return ctx;
  const moduleCheck = await requireModule("isms", ctx.orgId, req.method);
  if (moduleCheck) return moduleCheck;

  const parsed = querySchema.safeParse(
    searchParamsToObject(new URL(req.url).searchParams),
  );
  if (!parsed.success) {
    return Response.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 422 },
    );
  }
  const query = parsed.data;
  const locale = query.lang;

  const evaluated = await evaluateCertReadinessChecks(db, ctx.orgId);
  const checks: CertReadinessCheckResult[] = CERT_READINESS_CHECKS.map((c) => ({
    id: c.id,
    labelEN: c.labelEN,
    category: c.category,
    passed: evaluated[c.id]?.passed ?? false,
    details: evaluated[c.id]?.details,
  }));
  const readiness = computeCertReadinessScore(checks);

  const gaps = await db
    .select({
      code: catalogEntry.code,
      nameDe: catalogEntry.nameDe,
      name: catalogEntry.name,
      implementation: soaEntry.implementation,
      notes: soaEntry.implementationNotes,
      responsible: user.name,
    })
    .from(soaEntry)
    .leftJoin(catalogEntry, eq(soaEntry.catalogEntryId, catalogEntry.id))
    .leftJoin(user, eq(user.id, soaEntry.responsibleId))
    .where(
      and(
        eq(soaEntry.orgId, ctx.orgId),
        inArray(soaEntry.applicability, ["applicable", "partially_applicable"]),
        inArray(soaEntry.implementation, [
          "not_implemented",
          "planned",
          "partially_implemented",
        ]),
      ),
    )
    .orderBy(
      sql`CASE ${soaEntry.implementation} WHEN 'not_implemented' THEN 1 WHEN 'planned' THEN 2 ELSE 3 END`,
      catalogEntry.sortOrder,
    );

  const gapRows: ReportCell[][] = gaps.map((g) => [
    g.code ?? "",
    (locale === "de" ? g.nameDe : g.name) ?? g.name ?? "",
    soaImplementationLabel(locale, g.implementation ?? "not_implemented"),
    g.responsible ?? "",
    g.notes ?? "",
  ]);

  const def: ReportDefinition = {
    title: reportLabel(locale, "auditorPackageTitle"),
    subtitle: reportLabel(locale, "auditorPackageSubtitle"),
    locale,
    branding: await loadReportBranding(ctx.orgId),
    generatedAt: new Date(),
    style: query.style,
    sections: [
      {
        kind: "kpis",
        items: [
          {
            label: reportLabel(locale, "readinessScore"),
            value: `${readiness.score} %`,
            tone:
              readiness.score >= 80
                ? "ok"
                : readiness.score >= 50
                  ? "warn"
                  : "crit",
          },
          {
            label: reportLabel(locale, "checksPassed"),
            value: `${readiness.passedCount} / ${readiness.totalChecks}`,
          },
          {
            label: reportLabel(locale, "soaGaps"),
            value: gaps.length,
            tone: gaps.length > 0 ? "warn" : "ok",
          },
        ],
      },
      {
        kind: "table",
        title: reportLabel(locale, "readinessChecks"),
        table: {
          columns: [
            {
              key: "category",
              label: reportLabel(locale, "colCategory"),
              width: 1,
            },
            {
              key: "check",
              label: reportLabel(locale, "colCheck"),
              width: 2.4,
            },
            {
              key: "result",
              label: reportLabel(locale, "colResult"),
              width: 0.9,
            },
            {
              key: "details",
              label: reportLabel(locale, "colDetails"),
              width: 2.2,
            },
          ],
          rows: readiness.checks.map((c) => [
            c.category,
            checkLabel(locale, c.id, c.labelEN),
            reportLabel(locale, c.passed ? "passed" : "notPassed"),
            c.details ?? "",
          ]),
        },
      },
      gapRows.length === 0
        ? { kind: "paragraph", text: reportLabel(locale, "noGaps") }
        : {
            kind: "table",
            title: reportLabel(locale, "soaGaps"),
            table: {
              columns: [
                {
                  key: "code",
                  label: reportLabel(locale, "colRef"),
                  width: 0.9,
                },
                {
                  key: "name",
                  label: reportLabel(locale, "colRequirement"),
                  width: 2.6,
                },
                {
                  key: "implementation",
                  label: reportLabel(locale, "colImplementation"),
                  width: 1.3,
                },
                {
                  key: "responsible",
                  label: reportLabel(locale, "colResponsible"),
                  width: 1.3,
                },
                {
                  key: "notes",
                  label: reportLabel(locale, "colNotes"),
                  width: 2,
                },
              ],
              rows: gapRows,
            },
          },
    ],
  };

  const buffer =
    query.format === "pdf"
      ? await renderReportPdf(def)
      : await renderReportXlsx(def);
  return reportFileResponse(buffer, "auditor_package", query.format);
});
