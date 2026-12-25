"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useParams, useRouter } from "next/navigation";
import {
  Loader2,
  ArrowLeft,
  Download,
  FileText,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Minus,
  CheckCircle2,
  ShieldCheck,
  MessageSquare,
} from "lucide-react";
import { toast } from "sonner";

import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useDateFormat } from "@/lib/format-date";
import {
  pickBilingual,
  portalLanguage,
  type PortalLanguage,
} from "@/lib/portal/bilingual-text";
import type { DdAnswer } from "@/lib/portal/dd-submission-gaps";
import { formatDdAnswer } from "@/lib/tprm/dd-answer-format";

// ──────────────────────────────────────────────────────────────
// Types — the shape of GET /api/v1/dd-sessions/:id/results
// ──────────────────────────────────────────────────────────────

// [OP-491] The route lists every question with its answer (not only the
// gaps), rates the questionnaire on the server, compares with the previous
// run and returns the clarification history. The page renders that as it
// comes; texts follow the viewer's locale.

interface ApiQuestion {
  id: string;
  questionDe: string;
  questionEn: string;
  questionType: string;
  options: Array<{ value: string; labelDe: string; labelEn: string }>;
  answer: DdAnswer | null;
  score: number;
  maxScore: number;
  hasEvidence: boolean;
  evidenceDue: boolean;
  missingEvidence: boolean;
  isGap: boolean;
}

interface ApiSection {
  sectionId: string;
  titleDe: string;
  titleEn: string;
  sortOrder: number;
  score: number;
  maxScore: number;
  percent: number;
  questions: ApiQuestion[];
}

type Rating =
  "satisfactory" | "needs_improvement" | "insufficient" | "not_scored";
type Trend = "improved" | "declined" | "unchanged";

interface ApiResults {
  session: {
    id: string;
    status: string;
    submittedAt: string | null;
    progressPercent: number | null;
    acceptedAt: string | null;
    acceptanceComment: string | null;
  };
  scoring: { totalScore: number; totalMaxScore: number; percent: number };
  assessment: {
    rating: Rating;
    gapCount: number;
    missingEvidenceCount: number;
    thresholds: { satisfactory: number; needsImprovement: number };
  };
  sections: ApiSection[];
  evidence: Array<{
    id: string;
    questionId: string | null;
    fileName: string;
    fileSize: number;
    virusScanStatus: string | null;
    uploadedAt: string;
  }>;
  previousComparison: {
    sessionId: string;
    submittedAt: string | null;
    currentPercent: number;
    previousPercent: number;
    sections: Array<{
      sectionId: string;
      titleDe: string;
      titleEn: string;
      currentPercent: number;
      previousPercent: number;
      trend: Trend;
    }>;
  } | null;
  clarifications: Array<{
    id: string;
    message: string;
    questionIds: string[];
    requestedAt: string;
    requestedByName: string | null;
    resolvedAt: string | null;
  }>;
}

// Shape of GET /api/v1/dd-sessions/:id (only the fields used here).
interface ApiSessionDetail {
  vendorName: string | null;
  templateName: string | null;
}

interface ResultsData {
  results: ApiResults;
  vendorName: string;
  templateName: string;
}

const RATING_COLORS: Record<Rating, string> = {
  satisfactory: "bg-green-100 text-green-800 border-green-200",
  needs_improvement: "bg-yellow-100 text-yellow-800 border-yellow-200",
  insufficient: "bg-red-100 text-red-800 border-red-200",
  not_scored: "bg-gray-100 text-gray-800 border-gray-200",
};

const SCAN_STATUSES = ["clean", "pending", "infected", "skipped", "error"];
const SCAN_COLORS: Record<string, string> = {
  clean: "bg-green-100 text-green-900",
  pending: "bg-gray-100 text-gray-600",
  infected: "bg-red-100 text-red-900",
  skipped: "bg-yellow-100 text-yellow-900",
  error: "bg-yellow-100 text-yellow-900",
};

/** Answers longer than this start collapsed, with a toggle. */
const LONG_ANSWER_CHARS = 280;

function scoreColor(percent: number): string {
  return percent >= 80
    ? "text-green-600"
    : percent >= 50
      ? "text-yellow-600"
      : "text-red-600";
}

// ──────────────────────────────────────────────────────────────
// Page
// ──────────────────────────────────────────────────────────────

export default function DdResultsPage() {
  return (
    <ModuleGate moduleKey="tprm">
      <DdResultsInner />
    </ModuleGate>
  );
}

function DdResultsInner() {
  const t = useTranslations("ddResults");
  const tPortal = useTranslations("portal");
  const locale = useLocale();
  const lang = portalLanguage(locale);
  const router = useRouter();
  const { formatDate } = useDateFormat();
  const { id: vendorId, sessionId } = useParams<{
    id: string;
    sessionId: string;
  }>();

  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(
    new Set(),
  );
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [clarifyOpen, setClarifyOpen] = useState(false);

  // [OP-245 · Gestalt A] Fetch on mount through `@tanstack/react-query`.
  const {
    data = null,
    isPending: loading,
    refetch,
  } = useQuery<ResultsData | null>({
    queryKey: ["vendors", vendorId, "dd-sessions", sessionId, "results"],
    queryFn: async () => {
      // [OP-466] Results live under `dd-sessions/:id/results`; vendor and
      // template names come from the session detail.
      const [res, sessionRes] = await Promise.all([
        fetch(`/api/v1/dd-sessions/${sessionId}/results`),
        fetch(`/api/v1/dd-sessions/${sessionId}`),
      ]);
      if (!res.ok) return null;
      const json = (await res.json()) as { data?: ApiResults };
      if (!json.data) return null;
      const detail = sessionRes.ok
        ? ((await sessionRes.json()) as { data?: ApiSessionDetail }).data
        : undefined;
      return {
        results: json.data,
        vendorName: detail?.vendorName ?? "",
        templateName: detail?.templateName ?? "",
      };
    },
  });

  const reload = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleExportPdf = useCallback(() => {
    window.open(
      `/api/v1/dd-sessions/${sessionId}/export-pdf?lang=${lang}`,
      "_blank",
    );
  }, [sessionId, lang]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-500">{t("noResults")}</p>
      </div>
    );
  }

  const { results } = data;
  const { session: sess, scoring, assessment, sections, evidence } = results;
  const pick = (de: string, en: string) => pickBilingual(lang, de, en) ?? "";
  const canReview = sess.status === "submitted" && !sess.acceptedAt;
  const allQuestions = sections.flatMap((s) => s.questions);
  const questionTitle = new Map(
    allQuestions.map((q) => [q.id, pick(q.questionDe, q.questionEn)]),
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-4">
        <Button
          variant="ghost"
          size="sm"
          aria-label={t("title")}
          onClick={() => router.push(`/tprm/vendors/${vendorId}`)}
        >
          <ArrowLeft size={16} />
        </Button>
        <div className="flex-1">
          <h1 className="text-xl font-bold text-gray-900">
            {t("title")}: {data.vendorName}
          </h1>
          <p className="text-xs text-gray-500">
            {data.templateName}
            {sess.submittedAt && <> &middot; {formatDate(sess.submittedAt)}</>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {sess.status === "in_progress" && (
            <Badge variant="outline" className="bg-amber-50 text-amber-800">
              <MessageSquare size={14} />
              {t("reopened")}
            </Badge>
          )}
          <Button variant="outline" size="sm" onClick={handleExportPdf}>
            <Download size={14} />
            {tPortal("exportPdf")}
          </Button>
          {sess.acceptedAt ? (
            <Badge variant="outline" className="bg-green-50 text-green-800">
              <CheckCircle2 size={14} />
              {t("accepted", { date: formatDate(sess.acceptedAt) })}
            </Badge>
          ) : (
            <Button
              size="sm"
              onClick={() => setAcceptOpen(true)}
              disabled={!canReview}
            >
              <CheckCircle2 size={14} />
              {tPortal("acceptAssessment")}
            </Button>
          )}
        </div>
      </div>

      {sess.acceptedAt && sess.acceptanceComment && (
        <div className="rounded-lg border border-green-200 bg-green-50 p-4">
          <p className="text-xs font-medium text-green-900">
            {t("accept.commentLabel")}
          </p>
          <p className="whitespace-pre-wrap break-words text-sm text-green-900">
            {sess.acceptanceComment}
          </p>
        </div>
      )}

      {/* Score, rating, gaps */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-lg border border-gray-200 bg-white p-6 text-center">
          <p className="text-xs text-gray-500 uppercase tracking-wide mb-2">
            {t("overallScore")}
          </p>
          <div className="relative inline-flex items-center justify-center w-28 h-28">
            <svg
              className="w-28 h-28 -rotate-90"
              viewBox="0 0 120 120"
              aria-hidden="true"
            >
              <circle
                cx="60"
                cy="60"
                r="50"
                fill="none"
                stroke="#e5e7eb"
                strokeWidth="10"
              />
              <circle
                cx="60"
                cy="60"
                r="50"
                fill="none"
                stroke={
                  scoring.percent >= 80
                    ? "#22c55e"
                    : scoring.percent >= 50
                      ? "#eab308"
                      : "#ef4444"
                }
                strokeWidth="10"
                strokeDasharray={`${scoring.percent * 3.14} 314`}
                strokeLinecap="round"
              />
            </svg>
            <span
              className={`absolute text-2xl font-bold ${scoreColor(scoring.percent)}`}
            >
              {scoring.percent}%
            </span>
          </div>
          <p className="text-sm text-gray-600 mt-2">
            {scoring.totalScore} / {scoring.totalMaxScore}
          </p>
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <p className="text-xs text-gray-500 uppercase tracking-wide mb-3">
            {t("rating.title")}
          </p>
          <div className="flex items-center gap-3">
            <ShieldCheck size={24} className="text-blue-500" />
            <Badge
              variant="outline"
              className={`text-base px-3 py-1 ${RATING_COLORS[assessment.rating]}`}
            >
              {t(`rating.${assessment.rating}`)}
            </Badge>
          </div>
          <p className="text-xs text-gray-500 mt-3">
            {assessment.rating === "not_scored"
              ? t("rating.notScoredHint")
              : t("rating.basis", {
                  percent: String(scoring.percent),
                  satisfactory: String(assessment.thresholds.satisfactory),
                  needsImprovement: String(
                    assessment.thresholds.needsImprovement,
                  ),
                })}
          </p>
          <p className="text-xs text-gray-500 mt-1">
            {t("rating.missingEvidence", {
              count: assessment.missingEvidenceCount,
            })}
          </p>
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <p className="text-xs text-gray-500 uppercase tracking-wide mb-3">
            {t("gaps.title")}
          </p>
          <div className="flex items-center gap-3">
            <AlertTriangle
              size={24}
              className={
                assessment.gapCount > 0 ? "text-red-500" : "text-green-500"
              }
            />
            <span className="text-2xl font-bold text-gray-900">
              {assessment.gapCount}
            </span>
          </div>
          <p className="text-xs text-gray-500 mt-3">{t("gaps.description")}</p>
        </div>
      </div>

      {/* Section scores */}
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <h3 className="text-sm font-semibold text-gray-900 mb-4">
          {t("sectionBreakdown")}
        </h3>
        <div className="space-y-3">
          {sections.map((ss) => {
            const barColor =
              ss.percent >= 80
                ? "bg-green-500"
                : ss.percent >= 50
                  ? "bg-yellow-500"
                  : "bg-red-500";
            return (
              <div key={ss.sectionId}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="font-medium text-gray-700">
                    {pick(ss.titleDe, ss.titleEn)}
                  </span>
                  <span className="text-gray-500">
                    {ss.score}/{ss.maxScore} ({ss.percent}%)
                  </span>
                </div>
                <div className="h-3 rounded-full bg-gray-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${barColor} transition-all`}
                    style={{ width: `${ss.percent}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Every question, per section */}
      <div className="rounded-lg border border-gray-200 bg-white">
        <div className="p-4 border-b border-gray-100">
          <h3 className="text-sm font-semibold text-gray-900">
            {t("questionDetails")}
          </h3>
        </div>
        {sections.map((ss) => {
          const isExpanded = !collapsedSections.has(ss.sectionId);
          return (
            <div key={ss.sectionId} className="border-b border-gray-50">
              <button
                type="button"
                aria-expanded={isExpanded}
                onClick={() =>
                  setCollapsedSections((prev) => {
                    const next = new Set(prev);
                    if (next.has(ss.sectionId)) next.delete(ss.sectionId);
                    else next.add(ss.sectionId);
                    return next;
                  })
                }
                className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 transition-colors"
              >
                <span className="text-sm font-medium text-gray-800">
                  {pick(ss.titleDe, ss.titleEn)}
                </span>
                <Badge variant="outline" className="text-xs">
                  {ss.score}/{ss.maxScore}
                </Badge>
              </button>
              {isExpanded && (
                <div className="px-4 pb-4 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-gray-100">
                        <th className="text-left py-2 pr-3 text-gray-500 font-medium w-2/5">
                          {t("question")}
                        </th>
                        <th className="text-left py-2 pr-3 text-gray-500 font-medium">
                          {t("answer")}
                        </th>
                        <th className="text-right py-2 text-gray-500 font-medium w-16">
                          {t("score")}
                        </th>
                        <th className="text-right py-2 text-gray-500 font-medium w-16">
                          {t("maxScore")}
                        </th>
                        <th className="text-center py-2 text-gray-500 font-medium w-24">
                          {t("evidence")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {ss.questions.map((q) => (
                        <QuestionRow key={q.id} question={q} lang={lang} />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Evidence */}
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <h3 className="text-sm font-semibold text-gray-900 mb-4">
          {tPortal("evidenceList")} ({evidence.length})
        </h3>
        {evidence.length === 0 ? (
          <p className="text-sm text-gray-500">{tPortal("noEvidence")}</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {evidence.map((ev) => {
              const status = ev.virusScanStatus ?? "pending";
              const statusKey = SCAN_STATUSES.includes(status)
                ? status
                : "unknown";
              const linkedQuestion = ev.questionId
                ? questionTitle.get(ev.questionId)
                : undefined;
              return (
                <div
                  key={ev.id}
                  className="flex items-center justify-between rounded-lg border border-gray-200 px-4 py-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <FileText size={16} className="text-gray-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-gray-800 break-words">
                        {ev.fileName}
                      </p>
                      <p className="text-[10px] text-gray-500">
                        {Math.round(ev.fileSize / 1024)} KB &middot;{" "}
                        {formatDate(ev.uploadedAt)}
                      </p>
                      {linkedQuestion && (
                        <p className="text-[10px] text-gray-500 break-words">
                          {linkedQuestion}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant="outline"
                      className={`text-[10px] ${SCAN_COLORS[statusKey] ?? ""}`}
                      title={tPortal("virusScan")}
                    >
                      {t(`scan.${statusKey}`)}
                    </Badge>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={ev.fileName}
                      onClick={() =>
                        window.open(
                          `/api/v1/dd-sessions/${sessionId}/evidence/${ev.id}`,
                          "_blank",
                        )
                      }
                    >
                      <Download size={12} />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Comparison with the previous run */}
      {results.previousComparison && (
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <h3 className="text-sm font-semibold text-gray-900 mb-1">
            {tPortal("comparison")}
          </h3>
          <p className="text-xs text-gray-500 mb-4">
            {t("comparison.previousRun", {
              date: formatDate(results.previousComparison.submittedAt),
              previous: String(results.previousComparison.previousPercent),
              current: String(results.previousComparison.currentPercent),
            })}
          </p>
          {results.previousComparison.sections.length === 0 ? (
            <p className="text-xs text-gray-500">{t("comparison.noMatch")}</p>
          ) : (
            <div className="space-y-3">
              {results.previousComparison.sections.map((cs) => (
                <div
                  key={cs.sectionId}
                  className="flex items-center justify-between text-xs"
                >
                  <span className="font-medium text-gray-700">
                    {pick(cs.titleDe, cs.titleEn)}
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-gray-500">{cs.previousPercent}%</span>
                    {cs.trend === "improved" && (
                      <TrendingUp
                        size={14}
                        className="text-green-500"
                        aria-label={t("improved")}
                      />
                    )}
                    {cs.trend === "declined" && (
                      <TrendingDown
                        size={14}
                        className="text-red-500"
                        aria-label={t("declined")}
                      />
                    )}
                    {cs.trend === "unchanged" && (
                      <Minus
                        size={14}
                        className="text-gray-400"
                        aria-label={t("unchanged")}
                      />
                    )}
                    <span className="font-medium text-gray-900">
                      {cs.currentPercent}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Clarification history */}
      {results.clarifications.length > 0 && (
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <h3 className="text-sm font-semibold text-gray-900 mb-4">
            {t("clarification.history")}
          </h3>
          <ul className="space-y-3">
            {results.clarifications.map((c) => (
              <li
                key={c.id}
                className="rounded-md border border-gray-100 p-3 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-gray-500">
                    {c.requestedByName
                      ? t("clarification.requestedBy", {
                          name: c.requestedByName,
                          date: formatDate(c.requestedAt),
                        })
                      : t("clarification.requestedOn", {
                          date: formatDate(c.requestedAt),
                        })}
                  </span>
                  {c.resolvedAt ? (
                    <Badge
                      variant="outline"
                      className="bg-green-50 text-green-800"
                    >
                      {t("clarification.resolvedOn", {
                        date: formatDate(c.resolvedAt),
                      })}
                    </Badge>
                  ) : (
                    <Badge
                      variant="outline"
                      className="bg-amber-50 text-amber-800"
                    >
                      {t("clarification.open")}
                    </Badge>
                  )}
                </div>
                <p className="whitespace-pre-wrap break-words text-sm text-gray-800">
                  {c.message}
                </p>
                {c.questionIds.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-gray-600">
                      {t("clarification.flaggedQuestions")}
                    </p>
                    <ul className="ml-4 list-disc text-xs text-gray-600">
                      {c.questionIds.map((qid) => (
                        <li key={qid}>{questionTitle.get(qid) ?? qid}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Actions */}
      <div className="flex items-center justify-end gap-3">
        <Button
          variant="outline"
          size="sm"
          onClick={() => setClarifyOpen(true)}
          disabled={!canReview}
        >
          <MessageSquare size={14} />
          {tPortal("requestClarification")}
        </Button>
        <Button variant="outline" size="sm" onClick={handleExportPdf}>
          <Download size={14} />
          {tPortal("exportPdf")}
        </Button>
        {!sess.acceptedAt && (
          <Button
            size="sm"
            onClick={() => setAcceptOpen(true)}
            disabled={!canReview}
          >
            <CheckCircle2 size={14} />
            {tPortal("acceptAssessment")}
          </Button>
        )}
      </div>

      <AcceptDialog
        open={acceptOpen}
        onOpenChange={setAcceptOpen}
        sessionId={sessionId}
        onDone={reload}
      />
      <ClarificationDialog
        open={clarifyOpen}
        onOpenChange={setClarifyOpen}
        sessionId={sessionId}
        sections={sections}
        lang={lang}
        onDone={reload}
      />
    </div>
  );
}

// ──────────────────────────────────────────────────────────────
// One question row
// ──────────────────────────────────────────────────────────────

function QuestionRow({
  question: q,
  lang,
}: {
  question: ApiQuestion;
  lang: PortalLanguage;
}) {
  const t = useTranslations("ddResults");
  const { formatDate } = useDateFormat();
  const [expanded, setExpanded] = useState(false);
  const answer = formatDdAnswer(q, q.answer, {
    lang,
    yes: t("yes"),
    no: t("no"),
    formatDate: (v) => formatDate(v),
  });
  const isLong = answer !== null && answer.length > LONG_ANSWER_CHARS;
  const shown =
    answer !== null && isLong && !expanded
      ? `${answer.slice(0, LONG_ANSWER_CHARS)}…`
      : answer;

  return (
    <tr
      className={`border-b border-gray-50 align-top ${
        q.isGap || q.missingEvidence ? "bg-red-50" : ""
      }`}
      data-gap={q.isGap ? "true" : undefined}
    >
      <td className="py-2 pr-3 text-gray-700 break-words">
        {pickBilingual(lang, q.questionDe, q.questionEn)}
        {q.isGap && (
          <span className="ml-2 inline-block rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-800">
            {t("gap")}
          </span>
        )}
      </td>
      <td className="py-2 pr-3 text-gray-600">
        {shown === null ? (
          <span className="text-gray-500 italic">{t("noAnswer")}</span>
        ) : (
          <>
            <span className="whitespace-pre-wrap break-words">{shown}</span>
            {isLong && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="ml-1 text-blue-600 hover:underline"
                aria-expanded={expanded}
              >
                {expanded ? t("showLess") : t("showMore")}
              </button>
            )}
          </>
        )}
      </td>
      <td className="py-2 text-right font-medium">
        <span
          className={
            q.maxScore > 0 && q.score === 0 ? "text-red-600" : "text-gray-700"
          }
        >
          {q.score}
        </span>
      </td>
      <td className="py-2 text-right text-gray-500">{q.maxScore}</td>
      <td className="py-2 text-center">
        {q.hasEvidence ? (
          <FileText
            size={14}
            className="inline text-blue-500"
            aria-label={t("evidenceLinked")}
          />
        ) : q.missingEvidence ? (
          <span className="text-[10px] font-medium text-red-700">
            {t("evidenceMissing")}
          </span>
        ) : (
          <span className="text-gray-400">-</span>
        )}
      </td>
    </tr>
  );
}

// ──────────────────────────────────────────────────────────────
// Dialogs
// ──────────────────────────────────────────────────────────────

function AcceptDialog({
  open,
  onOpenChange,
  sessionId,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string;
  onDone: () => Promise<void>;
}) {
  const t = useTranslations("ddResults");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const trimmed = comment.trim();
      const res = await fetch(`/api/v1/dd-sessions/${sessionId}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(trimmed ? { comment: trimmed } : {}),
      });
      if (res.ok) {
        toast.success(t("acceptSuccess"));
        onOpenChange(false);
        setComment("");
        await onDone();
      } else {
        toast.error(res.status === 409 ? t("notSubmitted") : t("acceptFailed"));
      }
    } catch {
      toast.error(t("acceptFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("accept.title")}</DialogTitle>
          <DialogDescription>{t("accept.description")}</DialogDescription>
        </DialogHeader>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-gray-700">
            {t("accept.comment")}
          </span>
          <Textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            maxLength={2000}
            rows={3}
          />
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("accept.cancel")}
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 size={14} className="animate-spin" />}
            {t("accept.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ClarificationDialog({
  open,
  onOpenChange,
  sessionId,
  sections,
  lang,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string;
  sections: ApiSection[];
  lang: PortalLanguage;
  onDone: () => Promise<void>;
}) {
  const t = useTranslations("ddResults");
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showError, setShowError] = useState(false);
  const [busy, setBusy] = useState(false);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = async () => {
    if (message.trim() === "") {
      setShowError(true);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(
        `/api/v1/dd-sessions/${sessionId}/request-clarification`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: message.trim(),
            questionIds: [...selected],
          }),
        },
      );
      if (res.ok) {
        const json = (await res.json()) as {
          mailStatus?: string;
          portalUrl?: string;
        };
        if (json.mailStatus === "queued") {
          toast.success(t("clarification.success"));
        } else {
          toast.warning(
            t("clarification.mailNotSent", { url: json.portalUrl ?? "" }),
            { duration: Infinity },
          );
        }
        onOpenChange(false);
        setMessage("");
        setSelected(new Set());
        setShowError(false);
        await onDone();
      } else {
        toast.error(
          res.status === 409
            ? t("clarification.conflict")
            : t("clarification.failed"),
        );
      }
    } catch {
      toast.error(t("clarification.failed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("clarification.title")}</DialogTitle>
          <DialogDescription>
            {t("clarification.description")}
          </DialogDescription>
        </DialogHeader>
        <label className="block space-y-1">
          <span className="text-sm font-medium text-gray-700">
            {t("clarification.message")}
            <span className="text-red-500 ml-1">*</span>
          </span>
          <Textarea
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              if (e.target.value.trim() !== "") setShowError(false);
            }}
            maxLength={4000}
            rows={4}
            required
            aria-invalid={showError}
            placeholder={t("clarification.messagePlaceholder")}
          />
          {showError && (
            <span role="alert" className="text-xs text-red-600">
              {t("clarification.messageRequired")}
            </span>
          )}
        </label>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-gray-700">
            {t("clarification.questions")}
          </legend>
          <div className="max-h-64 overflow-y-auto rounded-md border border-gray-200 p-3 space-y-3">
            {sections.map((s) => (
              <div key={s.sectionId} className="space-y-1">
                <p className="text-xs font-semibold text-gray-600">
                  {pickBilingual(lang, s.titleDe, s.titleEn)}
                </p>
                {s.questions.map((q) => (
                  <label
                    key={q.id}
                    className="flex items-start gap-2 text-xs text-gray-700"
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(q.id)}
                      onChange={() => toggle(q.id)}
                      className="mt-0.5 h-3.5 w-3.5 rounded border-gray-300"
                    />
                    <span className={q.isGap ? "text-red-700" : undefined}>
                      {pickBilingual(lang, q.questionDe, q.questionEn)}
                    </span>
                  </label>
                ))}
              </div>
            ))}
          </div>
        </fieldset>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("clarification.cancel")}
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy && <Loader2 size={14} className="animate-spin" />}
            {t("clarification.send")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
