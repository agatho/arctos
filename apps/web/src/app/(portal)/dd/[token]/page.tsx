"use client";
// [OP-424] Texts were hard-coded (the default locale is English); they come from `portals.supplierDdPage` now.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  pickBilingual,
  portalLanguage,
  type PortalLanguage,
} from "@/lib/portal/bilingual-text";
import { useNow } from "@/hooks/use-now";
import {
  SUBMIT_BODY,
  toPortalSession,
  toSavePayload,
  type PortalApiPayload,
} from "@/lib/portal/dd-portal-session";
import {
  ddSubmissionGaps,
  isDdEvidenceDue,
  isDdQuestionVisible,
  type DdCondition,
  type DdSubmissionGaps,
} from "@/lib/portal/dd-submission-gaps";
import { useParams, useRouter } from "next/navigation";
import {
  Loader2,
  CheckCircle2,
  Circle,
  CircleDot,
  Upload,
  X,
  ChevronLeft,
  ChevronRight,
  Calendar,
  FileText,
  AlertCircle,
  MessageSquare,
} from "lucide-react";

// ──────────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────────

interface QuestionOption {
  value: string;
  labelDe: string;
  labelEn: string;
  score: number;
}

interface Question {
  id: string;
  sectionId: string;
  questionType: string;
  questionDe: string;
  questionEn: string;
  helpTextDe?: string;
  helpTextEn?: string;
  options: QuestionOption[];
  isRequired: boolean;
  isEvidenceRequired: boolean;
  conditionalOn?: DdCondition;
  sortOrder: number;
}

interface Section {
  id: string;
  titleDe: string;
  titleEn: string;
  descriptionDe?: string;
  descriptionEn?: string;
  sortOrder: number;
  questions: Question[];
}

interface SessionData {
  id: string;
  vendorName: string;
  orgName: string;
  templateName: string;
  language: string;
  deadline: string;
  estimatedMinutes: number;
  status: string;
  progressPercent: number;
  contactEmail: string;
  sections: Section[];
  responses: Record<string, ResponseValue>;
}

interface ResponseValue {
  answerText?: string;
  answerChoice?: string[];
  answerNumber?: string;
  answerDate?: string;
  answerBoolean?: boolean;
}

interface EvidenceFile {
  id: string;
  questionId: string | null;
  fileName: string;
  fileSize: number;
}

// [OP-491] An open request of the reviewer to clarify answers.
interface Clarification {
  id: string;
  message: string;
  questionIds: string[];
  requestedAt: string;
}

// The error state holds a catalogue key, not a rendered sentence, so the
// message follows the locale switcher without re-running the load effect.
type PageError = "loadFailed";

// [OP-485] A refused submission stays on the review page: either the server
// names what is missing, or the request failed and can be repeated.
type SubmitProblem =
  { kind: "gaps"; gaps: DdSubmissionGaps } | { kind: "failed" };

// Upload refusals by status, as catalogue keys under `upload.errors`.
type UploadError =
  | "tooLarge"
  | "sessionLimit"
  | "wrongType"
  | "rejected"
  | "scanUnavailable"
  | "failed";

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

function uploadErrorFor(status: number): UploadError {
  if (status === 413) return "sessionLimit";
  if (status === 415) return "wrongType";
  if (status === 422) return "rejected";
  if (status === 503) return "scanUnavailable";
  return "failed";
}

const YES_NO_OPTIONS = [
  { val: true, key: "yes" },
  { val: false, key: "no" },
] as const;

// ──────────────────────────────────────────────────────────────
// Main Component
// ──────────────────────────────────────────────────────────────

export default function DdPortalPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const now = useNow();
  const t = useTranslations("portals.supplierDdPage");
  const locale = useLocale();

  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<SessionData | null>(null);
  const [responses, setResponses] = useState<Record<string, ResponseValue>>({});
  const [evidence, setEvidence] = useState<EvidenceFile[]>([]);
  const [clarifications, setClarifications] = useState<Clarification[]>([]);
  const [currentSectionIdx, setCurrentSectionIdx] = useState(-1); // -1 = landing
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">(
    "idle",
  );
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitProblem, setSubmitProblem] = useState<SubmitProblem | null>(
    null,
  );
  const [uploadErrors, setUploadErrors] = useState<Record<string, UploadError>>(
    {},
  );
  const [error, setError] = useState<PageError | null>(null);

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ──────────────────────────────────────────────────────────────
  // Load session data
  // ──────────────────────────────────────────────────────────────

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch(`/api/v1/portal/dd/${token}`);
        if (!res.ok) {
          // [OP-507] An unknown token is most often a link that was
          // replaced: a clarification request rotates it and mails a new one.
          if (res.status === 401) {
            router.replace("/dd/invalid");
            return;
          }
          if (res.status === 410 || res.status === 404) {
            router.replace("/dd/expired");
            return;
          }
          // [OP-475] validateDdToken answers 403 for a submitted session
          // ("Already submitted") and for a revoked one.
          if (res.status === 403) {
            const body = (await res.json().catch(() => ({}))) as {
              error?: string;
            };
            router.replace(
              body.error === "Already submitted"
                ? `/dd/${token}/complete`
                : "/dd/expired",
            );
            return;
          }
          setError("loadFailed");
          return;
        }
        // [OP-475] The route answers its own shape; see dd-portal-session.ts.
        const mapped = toPortalSession((await res.json()) as PortalApiPayload);
        const data: SessionData = mapped.session;
        setSession(data);
        setResponses(data.responses);
        setEvidence(mapped.evidence);
        setClarifications(mapped.clarifications);

        if (data.status === "submitted") {
          router.replace(`/dd/${token}/complete`);
          return;
        }
        if (data.status === "expired" || data.status === "revoked") {
          router.replace("/dd/expired");
          return;
        }
      } catch {
        setError("loadFailed");
      } finally {
        setLoading(false);
      }
    }
    void load();
  }, [token, router]);

  // ──────────────────────────────────────────────────────────────
  // Auto-save with 500ms debounce
  // ──────────────────────────────────────────────────────────────

  const saveResponses = useCallback(
    async (updated: Record<string, ResponseValue>) => {
      const payload = toSavePayload(updated);
      if (!payload) return;
      setSaveStatus("saving");
      try {
        await fetch(`/api/v1/portal/dd/${token}/responses`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        setSaveStatus("saved");
        setTimeout(() => setSaveStatus("idle"), 2000);
      } catch {
        setSaveStatus("idle");
      }
    },
    [token],
  );

  const debouncedSave = useCallback(
    (updated: Record<string, ResponseValue>) => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        void saveResponses(updated);
      }, 500);
    },
    [saveResponses],
  );

  const updateResponse = useCallback(
    (questionId: string, value: ResponseValue) => {
      setResponses((prev) => {
        const next = { ...prev, [questionId]: value };
        debouncedSave(next);
        return next;
      });
    },
    [debouncedSave],
  );

  // ──────────────────────────────────────────────────────────────
  // Conditional visibility
  // ──────────────────────────────────────────────────────────────

  const isQuestionVisible = useCallback(
    (q: Question): boolean => isDdQuestionVisible(q, responses),
    [responses],
  );

  // [OP-485] The rules POST …/submit applies, evaluated on the page.
  const gaps = useMemo<DdSubmissionGaps>(
    () =>
      session
        ? ddSubmissionGaps(
            session.sections.flatMap((sec) => sec.questions),
            responses,
            evidence.map((e) => e.questionId),
          )
        : { unanswered: [], missingEvidence: [] },
    [session, responses, evidence],
  );

  // ──────────────────────────────────────────────────────────────
  // Progress calculation
  // ──────────────────────────────────────────────────────────────

  const { totalRequired, answeredRequired, sectionProgress } = useMemo(() => {
    if (!session)
      return {
        totalRequired: 0,
        answeredRequired: 0,
        sectionProgress: [] as number[],
      };

    let total = 0;
    let answered = 0;
    const sectionProg: number[] = [];

    // A required answer and a due piece of evidence count one step each,
    // so 100 % means the questionnaire can be submitted.
    const unanswered = new Set(gaps.unanswered);
    const missingEvidence = new Set(gaps.missingEvidence);
    for (const section of session.sections) {
      let sTotal = 0;
      let sAnswered = 0;
      for (const q of section.questions) {
        if (!isQuestionVisible(q)) continue;
        if (q.isRequired) {
          sTotal++;
          if (!unanswered.has(q.id)) sAnswered++;
        }
        if (isDdEvidenceDue(q, responses[q.id])) {
          sTotal++;
          if (!missingEvidence.has(q.id)) sAnswered++;
        }
      }
      total += sTotal;
      answered += sAnswered;
      sectionProg.push(
        sTotal > 0 ? Math.round((sAnswered / sTotal) * 100) : 100,
      );
    }

    return {
      totalRequired: total,
      answeredRequired: answered,
      sectionProgress: sectionProg,
    };
  }, [session, responses, isQuestionVisible, gaps]);

  const progressPercent =
    totalRequired > 0
      ? Math.round((answeredRequired / totalRequired) * 100)
      : 0;

  // [OP-490] A supplier who comes back sees how far they got and continues
  // at the first section with something open, or at the summary.
  const started = Object.keys(responses).length > 0 || evidence.length > 0;
  const firstOpen = sectionProgress.findIndex((p) => p < 100);
  // [OP-491] A questionnaire sent back for clarification continues at the
  // first section with a question the reviewer named.
  const flaggedQuestions = new Set(
    clarifications.flatMap((c) => c.questionIds),
  );
  const firstFlagged =
    session?.sections.findIndex((sec) =>
      sec.questions.some((q) => flaggedQuestions.has(q.id)),
    ) ?? -1;
  const resumeIdx =
    firstFlagged !== -1
      ? firstFlagged
      : firstOpen === -1
        ? sectionProgress.length
        : firstOpen;

  // ──────────────────────────────────────────────────────────────
  // Submit
  // ──────────────────────────────────────────────────────────────

  const handleSubmit = useCallback(async () => {
    if (!confirmChecked) return;
    setSubmitting(true);
    setSubmitProblem(null);
    try {
      // Answers are saved with a 500 ms delay; send the pending ones first.
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        await saveResponses(responses);
      }
      const res = await fetch(`/api/v1/portal/dd/${token}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(SUBMIT_BODY),
      });
      if (res.ok) {
        router.push(`/dd/${token}/complete`);
        return;
      }
      const body = (await res.json().catch(() => ({}))) as {
        unanswered?: Array<{ id: string }>;
        missing?: Array<{ id: string }>;
      };
      if (res.status === 400 && (body.unanswered || body.missing)) {
        setSubmitProblem({
          kind: "gaps",
          gaps: {
            unanswered: (body.unanswered ?? []).map((q) => q.id),
            missingEvidence: (body.missing ?? []).map((q) => q.id),
          },
        });
      } else {
        setSubmitProblem({ kind: "failed" });
      }
    } catch {
      setSubmitProblem({ kind: "failed" });
    } finally {
      setSubmitting(false);
    }
  }, [token, confirmChecked, router, responses, saveResponses]);

  // ──────────────────────────────────────────────────────────────
  // Render states
  // ──────────────────────────────────────────────────────────────

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <AlertCircle size={32} className="text-red-400 mb-4" />
        <p className="text-gray-600">
          {error ? t(`errors.${error}`) : t("errors.unableToLoad")}
        </p>
      </div>
    );
  }

  // [OP-425] Questionnaire content follows the active locale, like the
  // interface around it; see lib/portal/bilingual-text.ts.
  const lang = portalLanguage(locale);
  const sections = session.sections;
  const isReviewPage = currentSectionIdx === sections.length;
  const daysRemaining = Math.max(
    0,
    Math.ceil(
      (new Date(session.deadline).getTime() - now) / (1000 * 60 * 60 * 24),
    ),
  );

  // ──────────────────────────────────────────────────────────────
  // Landing page
  // ──────────────────────────────────────────────────────────────

  if (currentSectionIdx === -1) {
    return (
      <div className="space-y-8">
        <div className="text-center space-y-3">
          <h1 className="text-2xl font-bold text-gray-900">
            {t("landing.title", { vendorName: session.vendorName })}
          </h1>
          <p className="text-gray-600">{session.templateName}</p>
        </div>

        <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-4">
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">{t("landing.deadline")}</span>
            <span className="font-medium text-gray-900">
              {/* The date sits in a UI sentence, so it follows the UI locale. */}
              {new Date(session.deadline).toLocaleDateString(
                locale === "de" ? "de-DE" : "en-US",
              )}
              <span className="ml-2 text-gray-500">
                {t("landing.daysRemaining", { count: daysRemaining })}
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">{t("landing.estimatedTime")}</span>
            <span className="font-medium text-gray-900">
              {t("landing.minutes", { count: session.estimatedMinutes })}
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">{t("landing.sections")}</span>
            <span className="font-medium text-gray-900">{sections.length}</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-gray-500">{t("landing.organization")}</span>
            <span className="font-medium text-gray-900">{session.orgName}</span>
          </div>
        </div>

        <ClarificationNotice
          clarifications={clarifications}
          orgName={session.orgName}
          questionTitle={(id) => {
            const q = sections
              .flatMap((sec) => sec.questions)
              .find((x) => x.id === id);
            return q
              ? pickBilingual(lang, q.questionDe, q.questionEn)
              : undefined;
          }}
        />

        <div className="rounded-lg border border-blue-100 bg-blue-50 p-4">
          <p className="text-sm text-blue-800">
            {t("landing.confidentiality")}
          </p>
        </div>

        <div className="text-center space-y-3">
          {started && (
            <p className="text-sm text-gray-600">
              {t("landing.progress", { percent: progressPercent })}
            </p>
          )}
          <button
            type="button"
            onClick={() => setCurrentSectionIdx(started ? resumeIdx : 0)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-6 py-3 text-sm font-medium text-white shadow-sm hover:bg-blue-700 transition-colors"
          >
            {t(started ? "landing.resume" : "landing.start")}
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
    );
  }

  // ──────────────────────────────────────────────────────────────
  // Review & Submit page
  // ──────────────────────────────────────────────────────────────

  if (isReviewPage) {
    // The server's verdict wins when it names something the page missed.
    const shownGaps: DdSubmissionGaps =
      submitProblem?.kind === "gaps" &&
      submitProblem.gaps.unanswered.length +
        submitProblem.gaps.missingEvidence.length >
        gaps.unanswered.length + gaps.missingEvidence.length
        ? submitProblem.gaps
        : gaps;
    const unanswered = new Set(shownGaps.unanswered);
    const missingEvidence = new Set(shownGaps.missingEvidence);
    const readyToSubmit = unanswered.size === 0 && missingEvidence.size === 0;

    return (
      <div className="space-y-6">
        {/* Progress bar */}
        <ProgressBar percent={progressPercent} saveStatus={saveStatus} />

        <h2 className="text-xl font-bold text-gray-900">{t("review.title")}</h2>

        <div className="space-y-3">
          {sections.map((section, idx) => {
            const visibleQuestions =
              section.questions.filter(isQuestionVisible);
            const requiredQs = visibleQuestions.filter((q) => q.isRequired);
            const answeredQs = requiredQs.filter((q) => !unanswered.has(q.id));
            const open = visibleQuestions.filter(
              (q) => unanswered.has(q.id) || missingEvidence.has(q.id),
            );
            const complete = open.length === 0;

            return (
              <div
                key={section.id}
                className={`rounded-lg border p-4 space-y-2 ${
                  complete
                    ? "border-green-200 bg-green-50"
                    : "border-red-200 bg-red-50"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {complete ? (
                      <CheckCircle2 size={20} className="text-green-500" />
                    ) : (
                      <AlertCircle size={20} className="text-red-500" />
                    )}
                    <span className="text-sm font-medium text-gray-900">
                      {pickBilingual(lang, section.titleDe, section.titleEn)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-gray-500">
                      {answeredQs.length}/{requiredQs.length}
                    </span>
                    {!complete && (
                      <button
                        type="button"
                        onClick={() => setCurrentSectionIdx(idx)}
                        className="text-xs text-blue-600 hover:underline"
                      >
                        {t("review.backToSection", {
                          number: String(idx + 1),
                        })}
                      </button>
                    )}
                  </div>
                </div>
                {open.length > 0 && (
                  <ul className="ml-8 space-y-1">
                    {open.map((q) => (
                      <li key={q.id} className="text-xs text-red-700">
                        {pickBilingual(lang, q.questionDe, q.questionEn)}
                        {" — "}
                        {unanswered.has(q.id)
                          ? t("review.answerMissing")
                          : t("review.evidenceMissing")}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>

        {/* Confirmation checkbox */}
        <label className="flex items-start gap-3 rounded-lg border border-gray-200 bg-white p-4 cursor-pointer">
          <input
            type="checkbox"
            checked={confirmChecked}
            onChange={(e) => setConfirmChecked(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-gray-300 text-blue-600"
          />
          <span className="text-sm text-gray-700">{t("review.confirm")}</span>
        </label>

        {!readyToSubmit && (
          <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-3">
            <p className="text-sm text-yellow-800">
              {t("review.requiredMissing")}
            </p>
          </div>
        )}

        {submitProblem?.kind === "failed" && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 p-3"
          >
            <p className="text-sm text-red-800">{t("errors.submitFailed")}</p>
          </div>
        )}

        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setCurrentSectionIdx(sections.length - 1)}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors"
          >
            <ChevronLeft size={16} />
            {t("nav.back")}
          </button>

          <button
            type="button"
            disabled={!confirmChecked || !readyToSubmit || submitting}
            onClick={handleSubmit}
            className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-6 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {submitting && <Loader2 size={14} className="animate-spin" />}
            {t("review.submit")}
          </button>
        </div>
      </div>
    );
  }

  // ──────────────────────────────────────────────────────────────
  // Section questionnaire view
  // ──────────────────────────────────────────────────────────────

  const currentSection = sections[currentSectionIdx];
  const visibleQuestions = currentSection.questions.filter(isQuestionVisible);

  return (
    <div className="space-y-6">
      {/* Progress bar */}
      <ProgressBar percent={progressPercent} saveStatus={saveStatus} />

      {/* Section navigation sidebar (horizontal on mobile) */}
      <div className="flex gap-2 overflow-x-auto pb-2">
        {sections.map((section, idx) => {
          const isActive = idx === currentSectionIdx;
          const prog = sectionProgress[idx] ?? 0;
          return (
            <button
              key={section.id}
              type="button"
              onClick={() => setCurrentSectionIdx(idx)}
              className={`flex-shrink-0 flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                isActive
                  ? "bg-blue-50 text-blue-700 border border-blue-200"
                  : "bg-gray-50 text-gray-600 border border-gray-200 hover:bg-gray-100"
              }`}
            >
              {prog >= 100 ? (
                <CheckCircle2 size={14} className="text-green-500" />
              ) : prog > 0 ? (
                <CircleDot size={14} className="text-blue-500" />
              ) : (
                <Circle size={14} className="text-gray-500" />
              )}
              <span className="whitespace-nowrap">
                {pickBilingual(lang, section.titleDe, section.titleEn)}
              </span>
              {section.questions.some((q) => flaggedQuestions.has(q.id)) && (
                <MessageSquare
                  size={12}
                  className="text-amber-600"
                  aria-label={t("clarification.flagged")}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Section header */}
      <div>
        <h2 className="text-lg font-bold text-gray-900">
          {pickBilingual(lang, currentSection.titleDe, currentSection.titleEn)}
        </h2>
        {pickBilingual(
          lang,
          currentSection.descriptionDe,
          currentSection.descriptionEn,
        ) && (
          <p className="text-sm text-gray-500 mt-1">
            {pickBilingual(
              lang,
              currentSection.descriptionDe,
              currentSection.descriptionEn,
            )}
          </p>
        )}
      </div>

      {clarifications.length > 0 && (
        <ClarificationNotice
          clarifications={clarifications}
          orgName={session.orgName}
          compact
        />
      )}

      {/* Questions */}
      <div className="space-y-6">
        {visibleQuestions.map((question, qIdx) => (
          <QuestionRenderer
            key={question.id}
            question={question}
            index={qIdx}
            lang={lang}
            flagged={flaggedQuestions.has(question.id)}
            value={responses[question.id]}
            onChange={(val) => updateResponse(question.id, val)}
            evidence={evidence.filter((e) => e.questionId === question.id)}
            uploadError={uploadErrors[question.id] ?? null}
            onEvidenceUpload={async (file) => {
              const setUploadError = (e: UploadError | null) =>
                setUploadErrors((prev) => {
                  const next = { ...prev };
                  if (e) next[question.id] = e;
                  else delete next[question.id];
                  return next;
                });
              if (file.size > MAX_UPLOAD_BYTES) {
                setUploadError("tooLarge");
                return;
              }
              const formData = new FormData();
              formData.append("file", file);
              formData.append("questionId", question.id);
              try {
                const res = await fetch(`/api/v1/portal/dd/${token}/evidence`, {
                  method: "POST",
                  body: formData,
                });
                if (res.ok) {
                  const json = await res.json();
                  setEvidence((prev) => [...prev, json.data]);
                  setUploadError(null);
                } else {
                  setUploadError(uploadErrorFor(res.status));
                }
              } catch {
                setUploadError("failed");
              }
            }}
            onEvidenceDelete={async (evidenceId) => {
              try {
                await fetch(
                  `/api/v1/portal/dd/${token}/evidence/${evidenceId}`,
                  {
                    method: "DELETE",
                  },
                );
                setEvidence((prev) => prev.filter((e) => e.id !== evidenceId));
              } catch {
                // ignore
              }
            }}
          />
        ))}
      </div>

      {/* Navigation buttons */}
      <div className="flex items-center justify-between pt-4 border-t border-gray-100">
        <button
          type="button"
          onClick={() => setCurrentSectionIdx((prev) => Math.max(-1, prev - 1))}
          disabled={currentSectionIdx <= 0}
          className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          <ChevronLeft size={16} />
          {t("nav.back")}
        </button>

        <span className="text-xs text-gray-400">
          {currentSectionIdx + 1} / {sections.length}
        </span>

        <button
          type="button"
          onClick={() => setCurrentSectionIdx((prev) => prev + 1)}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-blue-700 transition-colors"
        >
          {currentSectionIdx === sections.length - 1
            ? t("nav.review")
            : t("nav.next")}
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────
// Sub-components
// ──────────────────────────────────────────────────────────────

/** [OP-491] The reviewer's open clarification request(s). */
function ClarificationNotice({
  clarifications,
  orgName,
  questionTitle,
  compact = false,
}: {
  clarifications: Clarification[];
  orgName: string;
  questionTitle?: (id: string) => string | undefined;
  compact?: boolean;
}) {
  const t = useTranslations("portals.supplierDdPage");
  const locale = useLocale();
  if (clarifications.length === 0) return null;
  return (
    <div
      role="status"
      className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-3"
    >
      <div className="flex items-center gap-2">
        <MessageSquare
          size={16}
          className="text-amber-700"
          aria-hidden="true"
        />
        <h3 className="text-sm font-semibold text-amber-900">
          {t("clarification.title")}
        </h3>
      </div>
      {!compact && (
        <p className="text-sm text-amber-900">
          {t("clarification.intro", { orgName })}
        </p>
      )}
      {clarifications.map((c) => {
        const titles = questionTitle
          ? c.questionIds
              .map((id) => questionTitle(id))
              .filter((x): x is string => Boolean(x))
          : [];
        return (
          <div key={c.id} className="rounded-md bg-white/70 p-3 space-y-2">
            <p className="text-xs text-amber-800">
              {t("clarification.requestedAt", {
                date: new Date(c.requestedAt).toLocaleDateString(
                  locale === "de" ? "de-DE" : "en-US",
                ),
              })}
            </p>
            <p className="whitespace-pre-wrap break-words text-sm text-gray-900">
              {c.message}
            </p>
            {titles.length > 0 && (
              <div>
                <p className="text-xs font-medium text-amber-900">
                  {t("clarification.questions")}
                </p>
                <ul className="ml-4 list-disc text-xs text-gray-700">
                  {titles.map((title) => (
                    <li key={title}>{title}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ProgressBar({
  percent,
  saveStatus,
}: {
  percent: number;
  saveStatus: "idle" | "saving" | "saved";
}) {
  const t = useTranslations("portals.supplierDdPage");
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-gray-500">
          {t("progress.label", { percent: String(percent) })}
        </span>
        <span className="text-gray-400">
          {saveStatus === "saving" && t("progress.saving")}
          {saveStatus === "saved" && t("progress.saved")}
        </span>
      </div>
      <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
        <div
          className="h-full rounded-full bg-blue-500 transition-all duration-300"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

function QuestionRenderer({
  question,
  index,
  lang,
  flagged,
  value,
  onChange,
  evidence,
  uploadError,
  onEvidenceUpload,
  onEvidenceDelete,
}: {
  question: Question;
  index: number;
  lang: PortalLanguage;
  /** [OP-491] Named in the reviewer's open clarification request. */
  flagged: boolean;
  value?: ResponseValue;
  onChange: (val: ResponseValue) => void;
  evidence: EvidenceFile[];
  uploadError: UploadError | null;
  onEvidenceUpload: (file: File) => Promise<void>;
  onEvidenceDelete: (id: string) => Promise<void>;
}) {
  const t = useTranslations("portals.supplierDdPage");
  // Question content comes from the template in both languages and follows
  // the active locale, with a fallback when one variant is empty.
  const text = pickBilingual(lang, question.questionDe, question.questionEn);
  const helpText = pickBilingual(
    lang,
    question.helpTextDe,
    question.helpTextEn,
  );

  return (
    <div
      className={`rounded-lg border p-5 space-y-3 ${
        flagged ? "border-amber-300 bg-amber-50" : "border-gray-200 bg-white"
      }`}
      data-flagged={flagged ? "true" : undefined}
    >
      <div className="flex items-start gap-3">
        <span className="text-xs font-medium text-gray-400 mt-0.5">
          {index + 1}.
        </span>
        <div className="flex-1">
          {flagged && (
            <span className="mb-1 inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
              <MessageSquare size={12} aria-hidden="true" />
              {t("clarification.flagged")}
            </span>
          )}
          <p className="text-sm font-medium text-gray-900">
            {text}
            {question.isRequired && (
              <span className="text-red-500 ml-1">*</span>
            )}
          </p>
          {helpText && <p className="text-xs text-gray-500 mt-1">{helpText}</p>}
        </div>
      </div>

      <div className="ml-7">
        {question.questionType === "text" && (
          <textarea
            value={value?.answerText ?? ""}
            onChange={(e) => onChange({ answerText: e.target.value })}
            rows={3}
            maxLength={5000}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            placeholder={t("question.placeholder")}
          />
        )}

        {question.questionType === "single_choice" && (
          <div className="space-y-2">
            {(question.options ?? []).map((opt) => (
              <label
                key={opt.value}
                className="flex items-center gap-3 rounded-lg border border-gray-100 px-3 py-2 cursor-pointer hover:bg-gray-50 transition-colors"
              >
                <input
                  type="radio"
                  name={`q-${question.id}`}
                  checked={value?.answerChoice?.[0] === opt.value}
                  onChange={() => onChange({ answerChoice: [opt.value] })}
                  className="h-4 w-4 text-blue-600"
                />
                <span className="text-sm text-gray-700">
                  {pickBilingual(lang, opt.labelDe, opt.labelEn) ?? opt.value}
                </span>
              </label>
            ))}
          </div>
        )}

        {question.questionType === "multi_choice" && (
          <div className="space-y-2">
            {(question.options ?? []).map((opt) => (
              <label
                key={opt.value}
                className="flex items-center gap-3 rounded-lg border border-gray-100 px-3 py-2 cursor-pointer hover:bg-gray-50 transition-colors"
              >
                <input
                  type="checkbox"
                  checked={value?.answerChoice?.includes(opt.value) ?? false}
                  onChange={(e) => {
                    const current = value?.answerChoice ?? [];
                    const next = e.target.checked
                      ? [...current, opt.value]
                      : current.filter((v) => v !== opt.value);
                    onChange({ answerChoice: next });
                  }}
                  className="h-4 w-4 rounded text-blue-600"
                />
                <span className="text-sm text-gray-700">
                  {pickBilingual(lang, opt.labelDe, opt.labelEn) ?? opt.value}
                </span>
              </label>
            ))}
          </div>
        )}

        {question.questionType === "yes_no" && (
          <div className="flex gap-3">
            {YES_NO_OPTIONS.map(({ val, key }) => (
              <button
                key={String(val)}
                type="button"
                onClick={() => onChange({ answerBoolean: val })}
                aria-pressed={value?.answerBoolean === val}
                // Neither answer is "good" by colour: for "is our data used
                // for training?" the expected answer is no.
                className={`flex-1 rounded-lg border px-4 py-3 text-sm font-medium transition-colors ${
                  value?.answerBoolean === val
                    ? "border-blue-300 bg-blue-50 text-blue-700"
                    : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                }`}
              >
                {t(`question.yesNo.${key}`)}
              </button>
            ))}
          </div>
        )}

        {question.questionType === "number" && (
          <input
            type="number"
            value={value?.answerNumber ?? ""}
            onChange={(e) => onChange({ answerNumber: e.target.value })}
            className="w-48 rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            placeholder="0"
          />
        )}

        {question.questionType === "date" && (
          <div className="relative w-48">
            <Calendar
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400"
            />
            <input
              type="date"
              value={value?.answerDate ?? ""}
              onChange={(e) => onChange({ answerDate: e.target.value })}
              className="w-full rounded-md border border-gray-300 pl-9 pr-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>
        )}

        {question.questionType === "file_upload" && (
          <FileUploadZone
            evidence={evidence}
            error={uploadError}
            onUpload={onEvidenceUpload}
            onDelete={onEvidenceDelete}
          />
        )}

        {/* [OP-485] Evidence for non-file questions, when the answer calls
            for it (a yes/no question only on "yes"). */}
        {isDdEvidenceDue(question, value) && (
          <div className="mt-3 pt-3 border-t border-gray-100">
            <p className="text-xs font-medium text-gray-500 mb-2">
              {t("question.uploadEvidence")}
              <span className="text-red-500 ml-1">*</span>
            </p>
            <FileUploadZone
              evidence={evidence}
              error={uploadError}
              onUpload={onEvidenceUpload}
              onDelete={onEvidenceDelete}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function FileUploadZone({
  evidence,
  error,
  onUpload,
  onDelete,
}: {
  evidence: EvidenceFile[];
  error: UploadError | null;
  onUpload: (file: File) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const t = useTranslations("portals.supplierDdPage");
  const [uploading, setUploading] = useState(false);

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    setUploading(true);
    for (const file of Array.from(files)) {
      await onUpload(file);
    }
    setUploading(false);
  };

  return (
    <div className="space-y-2">
      <label className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 px-4 py-6 cursor-pointer hover:border-blue-300 hover:bg-blue-50 transition-colors">
        <input
          type="file"
          className="hidden"
          multiple
          accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg"
          onChange={(e) => void handleFiles(e.target.files)}
        />
        {uploading ? (
          <Loader2 size={20} className="animate-spin text-gray-400 mb-2" />
        ) : (
          <Upload size={20} className="text-gray-400 mb-2" />
        )}
        <span className="text-xs text-gray-500">{t("upload.dropHint")}</span>
        <span className="text-xs text-gray-400 mt-1">
          {t("upload.maxSize")}
        </span>
      </label>

      {error && (
        <p role="alert" className="text-xs text-red-600">
          {t(`upload.errors.${error}`)}
        </p>
      )}

      {evidence.map((e) => (
        <div
          key={e.id}
          className="flex items-center justify-between rounded-lg border border-gray-200 bg-white px-3 py-2"
        >
          <div className="flex items-center gap-2">
            <FileText size={14} className="text-gray-400" />
            <span className="text-xs text-gray-700">{e.fileName}</span>
            <span className="text-xs text-gray-400">
              {t("upload.fileSize", {
                size: String(Math.round(e.fileSize / 1024)),
              })}
            </span>
          </div>
          <button
            type="button"
            aria-label={t("upload.remove", { fileName: e.fileName })}
            onClick={() => void onDelete(e.id)}
            className="text-gray-400 hover:text-red-500 transition-colors"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
