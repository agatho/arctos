// [OP-471] The executive budget report of one year (page
// budget/report/[year]): the figures, the printable document and the mail
// that shares it.
//
// The figures follow the same rules as the rest of the budget section:
//   * ONE budget -- `budgetId`, else the year's root budget -- including its
//     child budgets, and only the costs booked against those budgets
//     (lib/budget/year-budget, the rules of GET /budget/executive-report);
//   * the total budget is the plan of that tree (its lines); a budget
//     without lines falls back to its total amount;
//   * the year-end forecast is the per-cell projection of GET
//     /budget/:year/forecast (projectYearEnd);
//   * ROI and RONI are the latest cached calculation per entity
//     (lib/budget/roi-figures).

import { db, organization } from "@grc/db";
import { eq } from "drizzle-orm";
import { formatNumber } from "@/lib/format";
import deCommon from "../../../messages/de/common.json";
import enCommon from "../../../messages/en/common.json";
import {
  reportLabel,
  type ReportBranding,
  type ReportDefinition,
  type ReportLocale,
  type ReportSection,
} from "@/lib/reporting";
import {
  budgetTreeIds,
  costsByAreaCategory,
  mergeAreaCategory,
  monthsElapsedIn,
  plannedByAreaCategory,
  projectYearEnd,
  resolveYearBudget,
  round2,
  unassignedActual,
  type YearBudget,
} from "./year-budget";
import {
  acceptedRiskExposure,
  entityTitles,
  latestRoiCalculations,
  titleOf,
} from "./roi-figures";

// [OP-496] ROI calculation methods are printed with the label the ROI page
// shows (`budget.roi.methods`); an unknown method is printed as stored.
const ROI_METHOD_LABELS: Record<ReportLocale, Record<string, string>> = {
  de: deCommon.budget.roi.methods,
  en: enCommon.budget.roi.methods,
};

/** The `[year]` path segment, or null if it is not a year 2020-2099. */
export function parseReportYear(raw: string): number | null {
  const y = Number(raw);
  return Number.isInteger(y) && y >= 2020 && y <= 2099 ? y : null;
}

const sum = (m: Map<string, number>) =>
  [...m.values()].reduce((s, v) => s + v, 0);

/** Plan and actual of a budget tree in a year. */
async function planAndActual(orgId: string, budget: YearBudget, year: number) {
  const ids = await budgetTreeIds(orgId, budget.id);
  const [planned, actual, forecast] = await Promise.all([
    plannedByAreaCategory(ids),
    costsByAreaCategory(orgId, ids, year, "actual"),
    costsByAreaCategory(orgId, ids, year, "forecast"),
  ]);
  const totalPlanned = sum(planned);
  return { ids, planned, actual, forecast, totalPlanned };
}

export async function buildBudgetYearReport(
  orgId: string,
  year: number,
  budgetId: string | null,
) {
  const budget = await resolveYearBudget(orgId, year, budgetId);
  if (!budget) return null;

  const current = await planAndActual(orgId, budget, year);
  const totalBudget = round2(
    current.totalPlanned > 0
      ? current.totalPlanned
      : Number(budget.totalAmount ?? 0),
  );
  const totalActual = round2(sum(current.actual));
  const monthsElapsed = monthsElapsedIn(year);
  const totalForecast = round2(
    mergeAreaCategory(current.actual, current.forecast).reduce(
      (s, r) =>
        s + projectYearEnd(r.values[0] ?? 0, r.values[1] ?? 0, monthsElapsed),
      0,
    ),
  );
  const delta = round2(totalForecast - totalBudget);

  const [unassigned, calcs, accepted, [org], previousBudget] =
    await Promise.all([
      budget.parentBudgetId
        ? Promise.resolve(0)
        : unassignedActual(orgId, year),
      latestRoiCalculations(orgId),
      acceptedRiskExposure(orgId),
      db
        .select({
          employeeCount: organization.employeeCount,
          revenueEur: organization.revenueEur,
        })
        .from(organization)
        .where(eq(organization.id, orgId))
        .limit(1),
      year - 1 >= 2020
        ? resolveYearBudget(orgId, year - 1, null)
        : Promise.resolve(null),
    ]);

  const top = calcs
    .filter((c) => c.roiPercent !== null)
    .sort((a, b) => (b.roiPercent ?? 0) - (a.roiPercent ?? 0))
    .slice(0, 5);
  // [OP-481] The ALE carried in addition while the investment is deferred
  // (the CISO RONI). It used to be the inherent ALE of the whole risk.
  // A control's reduction is not quantified (OP-479): null, not 0.
  const matrix = calcs
    .filter((c) => c.investmentCost !== null)
    .sort((a, b) => (b.roniCiso ?? -1) - (a.roniCiso ?? -1))
    .slice(0, 10);
  const titles = await entityTitles(orgId, [...top, ...matrix]);

  let previousYear: { totalBudget: number; totalActual: number } | null = null;
  if (previousBudget) {
    const prev = await planAndActual(orgId, previousBudget, year - 1);
    previousYear = {
      totalBudget: round2(
        prev.totalPlanned > 0
          ? prev.totalPlanned
          : Number(previousBudget.totalAmount ?? 0),
      ),
      totalActual: round2(sum(prev.actual)),
    };
  }

  const employees = org?.employeeCount ?? 0;
  const revenue = Number(org?.revenueEur ?? 0);

  return {
    year,
    generatedAt: new Date().toISOString(),
    budgetId: budget.id,
    budgetName: budget.name,
    budgetStatus: budget.status,
    budgetCount: current.ids.length,
    currency: budget.currency,
    totalBudget,
    totalActual,
    totalForecast,
    delta,
    deltaPercent: totalBudget > 0 ? round2((delta / totalBudget) * 100) : 0,
    unassignedActual: round2(unassigned),
    topInvestments: top.map((c) => ({
      entityType: c.entityType,
      entityId: c.entityId,
      entityTitle: titleOf(titles, c),
      investmentCost: c.investmentCost ?? 0,
      roiPercent: c.roiPercent ?? 0,
      method: c.calculationMethod ?? "ale_reduction",
    })),
    roniHighlight: {
      totalAle: round2(accepted.reduce((s, r) => s + r.ale, 0)),
      topRisks: accepted
        .slice(0, 5)
        .map((r) => ({ title: r.title, ale: r.ale })),
    },
    decisionMatrix: matrix.map((c) => ({
      entityTitle: titleOf(titles, c),
      cost: c.investmentCost ?? 0,
      expectedBenefit: c.riskReductionValue,
      roniIfDeferred: c.roniCiso,
    })),
    // [OP-480] null when the organisation records no employees / revenue:
    // "0 %" claimed a figure that cannot be computed.
    costPerEmployee: employees > 0 ? round2(totalActual / employees) : null,
    costAsRevenuePercent:
      revenue > 0
        ? Math.round((totalActual / revenue) * 1_000_000) / 10_000
        : null,
    previousYear,
  };
}

type BudgetYearReport = NonNullable<
  Awaited<ReturnType<typeof buildBudgetYearReport>>
>;

/** Money as the report prints it, e.g. "1.234,50 EUR" / "1,234.50 EUR". */
export function money(
  value: number,
  currency: string,
  locale: ReportLocale,
): string {
  return `${formatNumber(value, locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

/** The report as a document for the PDF and XLSX renderers. */
export function budgetReportDefinition(
  r: BudgetYearReport,
  locale: ReportLocale,
  branding: ReportBranding,
): ReportDefinition {
  const l = (key: string) => reportLabel(locale, key);
  const m = (v: number) => money(v, r.currency, locale);
  const pct = (v: number) =>
    `${formatNumber(v, locale, { maximumFractionDigits: 2 })} %`;

  const sections: ReportSection[] = [
    {
      kind: "paragraph",
      text: `${l("budgetName")}: ${r.budgetName} (${r.year})`,
    },
    {
      kind: "kpis",
      items: [
        { label: l("totalBudget"), value: m(r.totalBudget) },
        { label: l("totalActual"), value: m(r.totalActual) },
        { label: l("totalForecast"), value: m(r.totalForecast) },
        {
          label: l("budgetDelta"),
          value: `${r.delta > 0 ? "+" : ""}${m(r.delta)} (${pct(r.deltaPercent)})`,
          tone: r.delta > 0 ? "crit" : "ok",
        },
      ],
    },
    {
      kind: "kpis",
      items: [
        {
          label: l("costPerEmployee"),
          value:
            r.costPerEmployee === null
              ? l("notAvailable")
              : m(r.costPerEmployee),
        },
        {
          label: l("costAsRevenuePercent"),
          value:
            r.costAsRevenuePercent === null
              ? l("notAvailable")
              : pct(r.costAsRevenuePercent),
        },
        { label: l("unassignedActual"), value: m(r.unassignedActual) },
      ],
    },
    {
      kind: "table",
      title: l("topInvestments"),
      table: {
        columns: [
          { key: "entity", label: l("colEntity"), width: 3 },
          {
            key: "investment",
            label: l("colInvestment"),
            format: "decimal",
            align: "right",
          },
          { key: "roi", label: l("colRoi"), format: "decimal", align: "right" },
          { key: "method", label: l("colMethod") },
        ],
        rows: r.topInvestments.map((i) => [
          i.entityTitle,
          i.investmentCost,
          i.roiPercent,
          ROI_METHOD_LABELS[locale][i.method] ?? i.method,
        ]),
      },
    },
    { kind: "heading", text: l("roniHighlight") },
    {
      kind: "paragraph",
      text: `${l("roniTotalAle")}: ${m(r.roniHighlight.totalAle)}`,
    },
    {
      kind: "table",
      table: {
        columns: [
          { key: "risk", label: l("colRisk"), width: 3 },
          { key: "ale", label: l("colAle"), format: "decimal", align: "right" },
        ],
        rows: r.roniHighlight.topRisks.map((t) => [t.title, t.ale]),
      },
    },
    {
      kind: "table",
      title: l("decisionMatrix"),
      table: {
        columns: [
          { key: "entity", label: l("colEntity"), width: 3 },
          {
            key: "cost",
            label: l("colCost"),
            format: "decimal",
            align: "right",
          },
          {
            key: "benefit",
            label: l("colExpectedBenefit"),
            format: "decimal",
            align: "right",
          },
          {
            key: "roni",
            label: l("colRoniIfDeferred"),
            format: "decimal",
            align: "right",
          },
        ],
        rows: r.decisionMatrix.map((d) => [
          d.entityTitle,
          d.cost,
          d.expectedBenefit ?? l("notAvailable"),
          d.roniIfDeferred ?? l("notAvailable"),
        ]),
      },
    },
  ];

  if (r.previousYear) {
    sections.push({
      kind: "table",
      title: l("yoyComparison"),
      table: {
        columns: [
          { key: "metric", label: l("colMetric"), width: 2 },
          {
            key: "previous",
            label: l("colPreviousYear"),
            format: "decimal",
            align: "right",
          },
          {
            key: "current",
            label: l("colCurrentYear"),
            format: "decimal",
            align: "right",
          },
        ],
        rows: [
          [l("totalBudget"), r.previousYear.totalBudget, r.totalBudget],
          [l("totalActual"), r.previousYear.totalActual, r.totalActual],
        ],
      },
    });
  }

  return {
    title: `${l("budgetReportTitle")} ${r.year}`,
    subtitle: l("budgetReportSubtitle"),
    locale,
    branding,
    generatedAt: new Date(r.generatedAt),
    sections,
  };
}
