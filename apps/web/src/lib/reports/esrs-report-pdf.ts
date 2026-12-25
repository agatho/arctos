// [OP-497] The ESRS annual report PDF (GET|POST /api/v1/esg/report/[year]/
// export?format=pdf) as a document model in the reader's language. Was
// English only, with English status words; labels now come from
// `serverOutput.documents.esrsReport` and the ESG vocabularies of the pages,
// numbers and dates in the locale's format, datapoint names in the
// language the catalogue carries them in.

import type { PdfReport } from "@/lib/pdf";
import type { OutputLocale } from "@/lib/output-locale";
import { outputFormatter } from "@/lib/output-i18n";
import {
  commonDocumentText,
  documentText,
  vocabularyLabel,
} from "@/lib/reports/document-i18n";
import type { loadEsrsCompleteness } from "@/lib/esg-report-completeness";

type EsrsCompleteness = Awaited<ReturnType<typeof loadEsrsCompleteness>>;

interface EsrsReportPdfInput {
  reportingYear: number;
  orgName: string | undefined;
  status: string;
  kind: string;
  assessmentStatus: string | null;
  topics: Array<{
    esrsStandard: string;
    topicName: string;
    impactScore: string | number | null;
    financialScore: string | number | null;
    isMaterial: boolean | null;
  }>;
  metrics: {
    id: string;
    name: string;
    unit: string;
    datapointCode: string | null;
    esrsStandard: string | null;
  }[];
  measurements: Array<{
    metricId: string;
    periodStart: string;
    periodEnd: string;
    value: string | number | null;
    unit: string;
    dataQuality: string | null;
    verifiedAt: Date | string | null;
  }>;
  targets: Array<{
    name: string;
    baselineValue: string | number | null;
    baselineYear: number | null;
    targetValue: string | number | null;
    targetYear: number | null;
    targetType: string | null;
    status: string | null;
  }>;
  completeness: EsrsCompleteness;
}

export function buildEsrsReportPdf(
  input: EsrsReportPdfInput,
  locale: OutputLocale,
): PdfReport {
  const t = documentText(locale, "esrsReport");
  const c = commonDocumentText(locale);
  const f = outputFormatter(locale);
  const num = (v: string | number | null | undefined) => {
    const s = f.number(v ?? null, { maximumFractionDigits: 4 });
    return s === "" ? "-" : s;
  };
  const yesNo = (b: boolean | null | undefined) =>
    b === true ? c("yes") : b === false ? c("no") : "-";
  const metricById = new Map(input.metrics.map((m) => [m.id, m]));
  const materialCount = input.topics.filter((tp) => tp.isMaterial).length;
  const verifiedCount = input.measurements.filter((m) => m.verifiedAt).length;
  const pct = (v: number) => f.percent(v);

  return {
    locale,
    title: t("title", { year: input.reportingYear }),
    subtitle:
      input.kind === "recorded_export"
        ? t("subtitleRecorded")
        : t("subtitlePreview"),
    orgName: input.orgName,
    generatedAt: new Date(),
    sections: [
      {
        heading: t("overview"),
        kpis: [
          {
            label: t("reportStatus"),
            value: vocabularyLabel(
              locale,
              ["esg.report.status", "enums.status"],
              input.status,
            ),
          },
          {
            label: t("completeness"),
            value: pct(input.completeness.completenessPercent),
            trend:
              input.completeness.completenessPercent >= 80
                ? "ok"
                : input.completeness.completenessPercent >= 50
                  ? "warn"
                  : "crit",
          },
          { label: t("materialTopics"), value: materialCount },
          {
            label: t("measurementsVerified"),
            value: `${input.measurements.length} (${verifiedCount})`,
          },
        ],
        paragraph: t("overviewText", {
          status: input.assessmentStatus
            ? vocabularyLabel(locale, ["enums.status"], input.assessmentStatus)
            : t("notStarted"),
          total: input.completeness.totalMandatory,
          covered: input.completeness.covered,
        }),
      },
      {
        heading: t("doubleMateriality"),
        table: {
          headers: [
            t("standard"),
            t("topic"),
            t("impact"),
            t("financial"),
            t("material"),
          ],
          rows: input.topics.map((tp) => [
            tp.esrsStandard,
            tp.topicName,
            num(tp.impactScore),
            num(tp.financialScore),
            yesNo(tp.isMaterial),
          ]),
        },
      },
      {
        heading: t("completenessByStandard"),
        table: {
          headers: [
            t("standard"),
            t("covered"),
            t("mandatory"),
            t("percentage"),
          ],
          rows: input.completeness.byStandard.map((s) => [
            s.standard,
            s.coveredDatapoints,
            s.totalDatapoints,
            pct(s.percentage),
          ]),
        },
      },
      {
        heading: t("measurements"),
        table: {
          headers: [
            t("datapoint"),
            t("metric"),
            t("period"),
            t("value"),
            t("quality"),
            t("verified"),
          ],
          rows: input.measurements.map((m) => {
            const metric = metricById.get(m.metricId);
            return [
              metric?.datapointCode ?? "-",
              metric?.name ?? "-",
              c("period", {
                from: f.day(m.periodStart),
                to: f.day(m.periodEnd),
              }),
              `${num(m.value)} ${m.unit}`,
              vocabularyLabel(locale, ["esg.quality"], m.dataQuality),
              yesNo(Boolean(m.verifiedAt)),
            ];
          }),
        },
      },
      {
        heading: t("targets"),
        table: {
          headers: [
            t("target"),
            t("baseline"),
            t("targetValue"),
            t("type"),
            c("status"),
          ],
          rows: input.targets.map((tg) => [
            tg.name,
            `${num(tg.baselineValue)} (${tg.baselineYear ?? "-"})`,
            `${num(tg.targetValue)} (${tg.targetYear ?? "-"})`,
            vocabularyLabel(locale, ["esg.targets.types"], tg.targetType),
            vocabularyLabel(
              locale,
              ["esg.targetStatus", "enums.status"],
              tg.status,
            ),
          ]),
        },
      },
      {
        heading: t("gaps"),
        table: {
          headers: [t("standard"), t("datapoint"), t("name"), t("issue")],
          rows: input.completeness.gaps.map((g) => [
            g.standard,
            g.datapointCode,
            locale === "en"
              ? g.datapointNameEn
              : g.datapointNameDe || g.datapointNameEn,
            vocabularyLabel(locale, ["esg.report.gapIssue"], g.issue),
          ]),
        },
      },
    ],
  };
}
