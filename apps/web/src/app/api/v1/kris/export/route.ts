import { db, kri, risk } from "@grc/db";
import { eq, and, isNull, desc } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { requireModule } from "@grc/auth";
import { toCsvRow } from "@/lib/import-export/csv-sanitizer";
// [E2E-TRIAGE-2026-09-02] withErrorHandler opens the requestDbStorage.run()
// frame that withAuth needs to bind the org-pinned connection; without it the
// handler queries the context-less pool and RLS filters every row (api.ts:184).
import { withErrorHandler } from "@/lib/api-wrapper";
import { organisationTimeZone, resolveOutputLocale } from "@/lib/output-locale";
import {
  outputEnumLabel,
  outputFormatter,
  outputLabel,
  outputTranslator,
} from "@/lib/output-i18n";

// GET /api/v1/kris/export?lang=de|en -- Export all KRIs as CSV
// [OP-497] Headers, alert status, trend and dates in the requesting user's
// language.
export const GET = withErrorHandler(async function GET(req: Request) {
  const ctx = await withAuth("admin", "risk_manager");
  if (ctx instanceof Response) return ctx;

  const moduleCheck = await requireModule("erm", ctx.orgId, "GET");
  if (moduleCheck) return moduleCheck;

  const rows = await db
    .select({
      name: kri.name,
      linkedRiskName: risk.title,
      unit: kri.unit,
      currentValue: kri.currentValue,
      alertStatus: kri.currentAlertStatus,
      trend: kri.trend,
      thresholdGreen: kri.thresholdGreen,
      thresholdYellow: kri.thresholdYellow,
      thresholdRed: kri.thresholdRed,
      lastMeasuredAt: kri.lastMeasuredAt,
    })
    .from(kri)
    .leftJoin(risk, eq(kri.riskId, risk.id))
    .where(and(eq(kri.orgId, ctx.orgId), isNull(kri.deletedAt)))
    .orderBy(desc(kri.updatedAt));

  const locale = await resolveOutputLocale(req, ctx);
  // [OP-506] Timestamps in the organisation's time zone.
  const timeZone = await organisationTimeZone(ctx.orgId);
  const t = outputTranslator(locale, "serverOutput.exports.kris");
  const f = outputFormatter(locale, timeZone);
  const header = [
    t("name"),
    t("linkedRisk"),
    t("unit"),
    t("currentValue"),
    t("alertStatus"),
    t("trend"),
    t("thresholdGreen"),
    t("thresholdYellow"),
    t("thresholdRed"),
    t("lastMeasuredAt"),
  ];

  // #S04-05: the local `escapeCsvField` only handled RFC-4180 quoting, so a
  // KRI name or linked risk name beginning with `=`/`+`/`-`/`@` was exported
  // as a live formula. `toCsvRow` neutralizes first, then quotes.
  const csvRows = rows.map((row) =>
    toCsvRow([
      row.name,
      row.linkedRiskName ?? "",
      row.unit ?? "",
      row.currentValue ?? "",
      outputLabel(
        locale,
        "serverOutput.exports.kris.alertStatusValues",
        row.alertStatus,
      ),
      outputEnumLabel(locale, "trend", row.trend),
      row.thresholdGreen ?? "",
      row.thresholdYellow ?? "",
      row.thresholdRed ?? "",
      f.dateTime(row.lastMeasuredAt),
    ]),
  );

  const csv = [toCsvRow(header), ...csvRows].join("\n");

  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="kris-export-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
});
