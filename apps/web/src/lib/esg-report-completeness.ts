// [OP-473] ESRS completeness of an annual report — one computation for the
// completeness check, the gap list, the workflow (submit stores the figure)
// and the PDF export, so the four never disagree.
//
// Scope of the check: the mandatory ESRS datapoints of the standards the
// org's double materiality assessment of that year marked material. A
// datapoint is covered when at least one metric of the org that maps to it
// has a measurement inside the reporting year. A mandatory datapoint without
// a covering measurement is a gap; the gap says whether no metric maps to the
// datapoint at all (`no_metric`) or a metric exists but carries no value for
// the year (`no_value`).

import {
  db,
  esgMaterialityAssessment,
  esgMaterialityTopic,
  esrsDatapointDefinition,
  esrsMetric,
  esgMeasurement,
} from "@grc/db";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";

interface EsrsDatapointCoverageRow {
  datapointId: string;
  datapointCode: string;
  nameEn: string;
  nameDe: string;
  esrsStandard: string;
  metricCount: number;
  measurementCount: number;
}

interface EsrsStandardCompleteness {
  standard: string;
  totalDatapoints: number;
  coveredDatapoints: number;
  percentage: number;
}

type EsrsGapIssue = "no_metric" | "no_value";

interface EsrsGap {
  datapointId: string;
  datapointCode: string;
  /** English name; `datapointNameDe` carries the German one. */
  datapointName: string;
  datapointNameEn: string;
  datapointNameDe: string;
  standard: string;
  issue: EsrsGapIssue;
}

interface EsrsCompletenessSummary {
  totalMandatory: number;
  covered: number;
  completenessPercent: number;
  byStandard: EsrsStandardCompleteness[];
  gaps: EsrsGap[];
}

interface EsrsCompleteness extends EsrsCompletenessSummary {
  reportingYear: number;
  materialityComplete: boolean;
  materialTopics: string[];
}

function percent(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/** Pure aggregation of per-datapoint coverage rows. */
export function summarizeEsrsCompleteness(
  rows: readonly EsrsDatapointCoverageRow[],
): EsrsCompletenessSummary {
  const perStandard = new Map<string, { total: number; covered: number }>();
  const gaps: EsrsGap[] = [];
  let covered = 0;

  for (const row of rows) {
    const bucket = perStandard.get(row.esrsStandard) ?? {
      total: 0,
      covered: 0,
    };
    bucket.total += 1;
    if (Number(row.measurementCount) > 0) {
      bucket.covered += 1;
      covered += 1;
    } else {
      gaps.push({
        datapointId: row.datapointId,
        datapointCode: row.datapointCode,
        datapointName: row.nameEn,
        datapointNameEn: row.nameEn,
        datapointNameDe: row.nameDe,
        standard: row.esrsStandard,
        issue: Number(row.metricCount) > 0 ? "no_value" : "no_metric",
      });
    }
    perStandard.set(row.esrsStandard, bucket);
  }

  const byStandard = [...perStandard.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([standard, { total, covered: c }]) => ({
      standard,
      totalDatapoints: total,
      coveredDatapoints: c,
      percentage: percent(c, total),
    }));

  gaps.sort(
    (a, b) =>
      a.standard.localeCompare(b.standard) ||
      a.datapointCode.localeCompare(b.datapointCode),
  );

  return {
    totalMandatory: rows.length,
    covered,
    completenessPercent: percent(covered, rows.length),
    byStandard,
    gaps,
  };
}

/** Load and summarise the completeness of `orgId`'s report for `reportingYear`. */
export async function loadEsrsCompleteness(
  orgId: string,
  reportingYear: number,
): Promise<EsrsCompleteness> {
  const yearStart = `${reportingYear}-01-01`;
  const yearEnd = `${reportingYear}-12-31`;

  const [assessment] = await db
    .select({
      id: esgMaterialityAssessment.id,
      status: esgMaterialityAssessment.status,
    })
    .from(esgMaterialityAssessment)
    .where(
      and(
        eq(esgMaterialityAssessment.orgId, orgId),
        eq(esgMaterialityAssessment.reportingYear, reportingYear),
      ),
    );

  let materialTopics: string[] = [];
  if (assessment) {
    const topics = await db
      .select({ esrsStandard: esgMaterialityTopic.esrsStandard })
      .from(esgMaterialityTopic)
      .where(
        and(
          eq(esgMaterialityTopic.assessmentId, assessment.id),
          eq(esgMaterialityTopic.isMaterial, true),
        ),
      );
    materialTopics = [...new Set(topics.map((t) => t.esrsStandard))].sort();
  }

  let rows: EsrsDatapointCoverageRow[] = [];
  if (materialTopics.length > 0) {
    rows = await db
      .select({
        datapointId: esrsDatapointDefinition.id,
        datapointCode: esrsDatapointDefinition.datapointCode,
        nameEn: esrsDatapointDefinition.nameEn,
        nameDe: esrsDatapointDefinition.nameDe,
        esrsStandard: esrsDatapointDefinition.esrsStandard,
        metricCount: sql<number>`count(distinct ${esrsMetric.id})::int`,
        measurementCount: sql<number>`count(distinct ${esgMeasurement.id})::int`,
      })
      .from(esrsDatapointDefinition)
      .leftJoin(
        esrsMetric,
        and(
          eq(esrsMetric.datapointId, esrsDatapointDefinition.id),
          eq(esrsMetric.orgId, orgId),
        ),
      )
      .leftJoin(
        esgMeasurement,
        and(
          eq(esgMeasurement.metricId, esrsMetric.id),
          eq(esgMeasurement.orgId, orgId),
          gte(esgMeasurement.periodStart, yearStart),
          lte(esgMeasurement.periodEnd, yearEnd),
        ),
      )
      .where(
        and(
          eq(esrsDatapointDefinition.isMandatory, true),
          inArray(esrsDatapointDefinition.esrsStandard, materialTopics),
        ),
      )
      .groupBy(
        esrsDatapointDefinition.id,
        esrsDatapointDefinition.datapointCode,
        esrsDatapointDefinition.nameEn,
        esrsDatapointDefinition.nameDe,
        esrsDatapointDefinition.esrsStandard,
      );
  }

  return {
    reportingYear,
    materialityComplete: assessment?.status === "completed",
    materialTopics,
    ...summarizeEsrsCompleteness(rows),
  };
}
