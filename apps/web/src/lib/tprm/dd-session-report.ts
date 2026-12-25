// [OP-475] Due-diligence session report: loads a session with its
// questionnaire, answers and evidence, and turns it into a structured PDF
// (rendered by `@/lib/pdf`, pdfkit). Two audiences:
//
//   * "internal" — the reviewer's results export: scores per section and per
//     question, gaps, the review decision.
//   * "supplier" — the supplier's own copy of what they submitted: questions,
//     answers and evidence file names. No scores: the portal never shows the
//     supplier the internal scoring (see GET /portal/dd/:token), and the PDF
//     must not leak it either.
//
// The caller must already run inside an org-pinned request context (withAuth
// on the internal side, runWithRequestContext on the portal side); every read
// here goes through the request-bound `db`, so RLS scopes it to that org.

import {
  db,
  ddEvidence,
  ddResponse,
  organization,
  questionnaireQuestion,
  questionnaireSection,
  questionnaireTemplate,
  vendor,
} from "@grc/db";
import type { ddSession } from "@grc/db";
import { asc, eq, inArray } from "drizzle-orm";
import type { PdfReport, PdfSection } from "@/lib/pdf";
import { LOCALE_INTL_TAGS } from "@grc/shared/locales";
import de from "../../../messages/de/tprm-advanced.json";
import en from "../../../messages/en/tprm-advanced.json";

type DdReportLanguage = "de" | "en";
type DdReportAudience = "internal" | "supplier";

type SessionRow = typeof ddSession.$inferSelect;
type QuestionRow = typeof questionnaireQuestion.$inferSelect;
type ResponseRow = typeof ddResponse.$inferSelect;
type EvidenceRow = typeof ddEvidence.$inferSelect;

interface DdReportQuestion {
  question: QuestionRow;
  response: ResponseRow | undefined;
}

interface DdReportSection {
  id: string;
  titleDe: string;
  titleEn: string;
  questions: DdReportQuestion[];
}

export interface DdReportData {
  session: SessionRow;
  templateName: string;
  vendorName: string;
  orgName: string;
  sections: DdReportSection[];
  evidence: EvidenceRow[];
}

/** Load everything the report needs for one (already authorised) session. */
export async function loadDdReportData(
  session: SessionRow,
): Promise<DdReportData> {
  const [template] = await db
    .select({ name: questionnaireTemplate.name })
    .from(questionnaireTemplate)
    .where(eq(questionnaireTemplate.id, session.templateId));

  const [vendorRow] = await db
    .select({ name: vendor.name })
    .from(vendor)
    .where(eq(vendor.id, session.vendorId));

  const [org] = await db
    .select({ name: organization.name })
    .from(organization)
    .where(eq(organization.id, session.orgId));

  const sections = await db
    .select()
    .from(questionnaireSection)
    .where(eq(questionnaireSection.templateId, session.templateId))
    .orderBy(asc(questionnaireSection.sortOrder));

  const sectionIds = sections.map((s) => s.id);
  const questions: QuestionRow[] =
    sectionIds.length > 0
      ? await db
          .select()
          .from(questionnaireQuestion)
          .where(inArray(questionnaireQuestion.sectionId, sectionIds))
          .orderBy(asc(questionnaireQuestion.sortOrder))
      : [];

  const responses = await db
    .select()
    .from(ddResponse)
    .where(eq(ddResponse.sessionId, session.id));
  const responseByQuestion = new Map(responses.map((r) => [r.questionId, r]));

  const evidence = await db
    .select()
    .from(ddEvidence)
    .where(eq(ddEvidence.sessionId, session.id))
    .orderBy(asc(ddEvidence.uploadedAt));

  return {
    session,
    templateName: template?.name ?? "",
    vendorName: vendorRow?.name ?? session.supplierName ?? "",
    orgName: org?.name ?? "",
    sections: sections.map((s) => ({
      id: s.id,
      titleDe: s.titleDe,
      titleEn: s.titleEn,
      questions: questions
        .filter((q) => q.sectionId === s.id)
        .map((q) => ({ question: q, response: responseByQuestion.get(q.id) })),
    })),
    evidence,
  };
}

type Labels = (typeof en)["ddReport"];

function labelsFor(lang: DdReportLanguage): Labels {
  return (lang === "en" ? en : de).ddReport;
}

function pick(lang: DdReportLanguage, deText: string, enText: string): string {
  return (lang === "en" ? enText : deText) || deText || enText;
}

/** DE = dd.MM.yyyy, EN = MM/dd/yyyy (project convention). */
export function formatReportDate(
  value: Date | string | null | undefined,
  lang: DdReportLanguage,
): string {
  if (!value) return "-";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "-";
  // [OP-497] Tags from the platform locale set, not literals.
  return d.toLocaleDateString(LOCALE_INTL_TAGS[lang === "en" ? "en" : "de"], {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    timeZone: "UTC",
  });
}

interface OptionShape {
  value: string;
  labelDe?: string;
  labelEn?: string;
}

/** Render one answer the way the supplier gave it, in the report language. */
export function formatAnswer(
  question: QuestionRow,
  response: ResponseRow | undefined,
  lang: DdReportLanguage,
): string {
  const l = labelsFor(lang);
  if (!response) return l.noAnswer;
  const options = Array.isArray(question.options)
    ? (question.options as OptionShape[])
    : [];
  const optionLabel = (value: string): string => {
    const opt = options.find((o) => o.value === value);
    return opt ? pick(lang, opt.labelDe ?? "", opt.labelEn ?? "") : value;
  };

  if (response.answerChoice && response.answerChoice.length > 0) {
    return response.answerChoice.map(optionLabel).join(", ");
  }
  if (response.answerBoolean !== null && response.answerBoolean !== undefined) {
    return response.answerBoolean ? l.yes : l.no;
  }
  if (response.answerText && response.answerText.trim().length > 0) {
    return response.answerText;
  }
  if (response.answerNumber !== null && response.answerNumber !== undefined) {
    return String(Number(response.answerNumber));
  }
  if (response.answerDate) return formatReportDate(response.answerDate, lang);
  return l.noAnswer;
}

function kb(bytes: number): string {
  return String(Math.max(1, Math.round(bytes / 1024)));
}

function scoreOf(q: DdReportQuestion): { score: number; max: number } {
  return { score: q.response?.score ?? 0, max: q.question.maxScore ?? 0 };
}

/** Build the structured PDF for one session. */
export function buildDdReport(
  data: DdReportData,
  lang: DdReportLanguage,
  audience: DdReportAudience,
): PdfReport {
  const l = labelsFor(lang);
  const { session } = data;
  const allQuestions = data.sections.flatMap((s) => s.questions);
  const answered = allQuestions.filter((q) => q.response !== undefined).length;

  const summaryRows: Array<[string, string]> = [
    [l.vendor, data.vendorName || "-"],
    [l.questionnaire, data.templateName || "-"],
    [l.submittedAt, formatReportDate(session.submittedAt, lang)],
    [l.answered, `${answered} / ${allQuestions.length}`],
    [l.evidenceFiles, String(data.evidence.length)],
  ];

  const sections: PdfSection[] = [];

  if (audience === "internal") {
    const totals = allQuestions.reduce(
      (acc, q) => {
        const s = scoreOf(q);
        return { score: acc.score + s.score, max: acc.max + s.max };
      },
      { score: 0, max: 0 },
    );
    const percent =
      totals.max > 0 ? Math.round((totals.score / totals.max) * 100) : 0;
    const gaps = allQuestions.filter((q) => {
      const s = scoreOf(q);
      return s.max > 0 && s.score < s.max;
    });

    summaryRows.push(
      [
        l.status,
        (l.statuses as Record<string, string>)[session.status] ??
          session.status,
      ],
      [
        l.review,
        session.acceptedAt
          ? `${l.acceptedOn} ${formatReportDate(session.acceptedAt, lang)}`
          : l.reviewPending,
      ],
    );
    if (session.acceptanceComment) {
      summaryRows.push([l.reviewNote, session.acceptanceComment]);
    }

    sections.push({
      heading: l.summary,
      kpis: [
        {
          label: l.overallScore,
          value: `${percent}%`,
          trend: percent >= 80 ? "ok" : percent >= 50 ? "warn" : "crit",
        },
        { label: l.points, value: `${totals.score} / ${totals.max}` },
        {
          label: l.gaps,
          value: gaps.length,
          trend: gaps.length > 0 ? "warn" : "ok",
        },
      ],
      table: { headers: [l.field, l.value], rows: summaryRows },
    });

    sections.push({
      heading: l.sectionScores,
      table: {
        headers: [l.section, l.score, l.maxScore, l.percent],
        rows: data.sections.map((s) => {
          const t = s.questions.reduce(
            (acc, q) => {
              const v = scoreOf(q);
              return { score: acc.score + v.score, max: acc.max + v.max };
            },
            { score: 0, max: 0 },
          );
          return [
            pick(lang, s.titleDe, s.titleEn),
            t.score,
            t.max,
            `${t.max > 0 ? Math.round((t.score / t.max) * 100) : 0}%`,
          ];
        }),
      },
    });

    for (const s of data.sections) {
      sections.push({
        heading: pick(lang, s.titleDe, s.titleEn),
        table: {
          headers: [l.question, l.answer, l.score, l.maxScore],
          rows: s.questions.map((q) => {
            const v = scoreOf(q);
            return [
              pick(lang, q.question.questionDe, q.question.questionEn),
              formatAnswer(q.question, q.response, lang),
              v.score,
              v.max,
            ];
          }),
        },
      });
    }
  } else {
    sections.push({
      heading: l.summary,
      paragraph: l.supplierIntro,
      table: { headers: [l.field, l.value], rows: summaryRows },
    });
    for (const s of data.sections) {
      sections.push({
        heading: pick(lang, s.titleDe, s.titleEn),
        table: {
          headers: [l.question, l.answer],
          rows: s.questions.map((q) => [
            pick(lang, q.question.questionDe, q.question.questionEn),
            formatAnswer(q.question, q.response, lang),
          ]),
        },
      });
    }
  }

  const questionTitle = new Map(
    allQuestions.map((q) => [
      q.question.id,
      pick(lang, q.question.questionDe, q.question.questionEn),
    ]),
  );
  sections.push(
    data.evidence.length > 0
      ? {
          heading: l.evidence,
          table: {
            headers:
              audience === "internal"
                ? [l.fileName, l.question, l.fileSize, l.uploadedAt, l.scan]
                : [l.fileName, l.question, l.fileSize, l.uploadedAt],
            rows: data.evidence.map((e) => {
              const row = [
                e.fileName,
                (e.questionId && questionTitle.get(e.questionId)) || "-",
                kb(e.fileSize),
                formatReportDate(e.uploadedAt, lang),
              ];
              return audience === "internal"
                ? [...row, e.virusScanStatus ?? "-"]
                : row;
            }),
          },
        }
      : { heading: l.evidence, paragraph: l.noEvidence },
  );

  return {
    locale: lang === "en" ? "en" : "de",
    title: audience === "internal" ? l.internalTitle : l.supplierTitle,
    subtitle: [data.vendorName, data.templateName].filter(Boolean).join(" · "),
    orgName: data.orgName || undefined,
    generatedAt: new Date(),
    sections,
  };
}

/** A file-name stem without characters a Content-Disposition cannot carry. */
export function ddReportFileStem(
  data: DdReportData,
  audience: DdReportAudience,
): string {
  const base = `${audience === "internal" ? "DD-Results" : "DD-Answers"}-${
    data.vendorName || data.session.id
  }`;
  return base.replace(/[^a-zA-Z0-9\-_]/g, "_").slice(0, 120);
}
