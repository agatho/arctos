"use client";

// The learner's side of a course: work through the lessons, take the quiz.
// Progress, completion and the certificate are decided by the server
// (lib/academy-completion.ts); this component only reports "lesson worked
// through" and "these are my answers" and shows what the server made of it.

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import {
  Award,
  BookOpen,
  CheckCircle,
  ChevronDown,
  ChevronRight,
  Loader2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { apiErrorFromBody } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";

export interface PlayerLesson {
  id: string;
  title: string;
  lessonType: string;
  durationMinutes: number;
  sortOrder: number;
  isActive?: boolean;
  contentJson?: unknown;
  quizQuestionsJson?: unknown;
}

interface Enrollment {
  id: string;
  status: string;
  progressPct: number;
  completedLessons: unknown;
}

interface QuizQuestion {
  question: string;
  options: string[];
}

interface QuizResult {
  scorePct: number;
  passed: boolean;
}

function quizQuestions(lesson: PlayerLesson): QuizQuestion[] {
  if (!Array.isArray(lesson.quizQuestionsJson)) return [];
  return lesson.quizQuestionsJson.flatMap((q) => {
    const item = q as { question?: unknown; options?: unknown } | null;
    if (typeof item?.question !== "string" || !Array.isArray(item.options))
      return [];
    return [
      {
        question: item.question,
        options: item.options.filter((o): o is string => typeof o === "string"),
      },
    ];
  });
}

function LessonContent({ content }: { content: unknown }) {
  if (typeof content !== "object" || content === null) return null;
  const { text, steps } = content as { text?: unknown; steps?: unknown };
  const list = Array.isArray(steps)
    ? steps.filter((s): s is string => typeof s === "string")
    : [];
  if (typeof text !== "string" && list.length === 0) return null;
  return (
    <div className="space-y-2 text-sm text-gray-700">
      {typeof text === "string" && (
        <p className="whitespace-pre-line">{text}</p>
      )}
      {list.length > 0 && (
        <ol className="list-decimal space-y-1 pl-5">
          {list.map((step, i) => (
            <li key={i}>{step}</li>
          ))}
        </ol>
      )}
    </div>
  );
}

export function CoursePlayer({
  courseId,
  passingScorePct,
  lessons,
}: {
  courseId: string;
  passingScorePct: number;
  lessons: PlayerLesson[];
}) {
  const t = useTranslations("academy");
  const apiErrorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const userId = session?.user?.id;

  // The list route returns every enrolment to an administrator, so the
  // request names the signed-in user; for everyone else the server does.
  const enrollmentKey = ["academy", "enrollment", courseId, userId];
  const { data: enrollment = null, isPending } = useQuery<Enrollment | null>({
    queryKey: enrollmentKey,
    enabled: Boolean(userId),
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/academy/enrollments?courseId=${courseId}&userId=${userId}&limit=1`,
      );
      if (!res.ok) return null;
      const rows = ((await res.json()).data ?? []) as Enrollment[];
      return rows[0] ?? null;
    },
  });

  const [openId, setOpenId] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const active = lessons.filter((l) => l.isActive !== false);
  const done = new Set(
    Array.isArray(enrollment?.completedLessons)
      ? enrollment.completedLessons.filter(
          (l): l is string => typeof l === "string",
        )
      : [],
  );
  const canLearn = enrollment !== null && enrollment.status !== "exempted";

  function open(lessonId: string) {
    setOpenId((current) => (current === lessonId ? null : lessonId));
    setAnswers({});
    setResult(null);
    setError(null);
  }

  async function send(url: string, method: string, body: unknown) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        setError(
          apiErrorMessage(
            apiErrorFromBody(res.status, json),
            t("player.failed"),
          ),
        );
        return null;
      }
      await queryClient.invalidateQueries({ queryKey: enrollmentKey });
      return (json as { data?: unknown } | null)?.data ?? null;
    } catch {
      setError(t("player.failed"));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function markDone(lessonId: string) {
    if (!enrollment) return;
    await send(
      `/api/v1/academy/enrollments/${enrollment.id}/progress`,
      "PATCH",
      { lessonId },
    );
  }

  async function submitQuiz(lessonId: string) {
    if (!enrollment) return;
    const data = (await send("/api/v1/academy/quiz-attempts", "POST", {
      enrollmentId: enrollment.id,
      lessonId,
      answersJson: Object.entries(answers).map(([index, selected]) => ({
        questionIndex: Number(index),
        selectedIndex: selected,
      })),
    })) as QuizResult | null;
    if (data) setResult({ scorePct: data.scorePct, passed: data.passed });
  }

  return (
    <div className="space-y-6">
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        {isPending && userId ? (
          <Loader2 size={18} className="animate-spin text-gray-400" />
        ) : enrollment === null ? (
          <p className="text-sm text-gray-500">{t("player.notEnrolled")}</p>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold">
                {t("player.myProgress")}
              </h2>
              <Badge variant="outline">
                {enumLabel(t, "enrollmentStatus", enrollment.status)}
              </Badge>
            </div>
            <Progress
              value={enrollment.progressPct}
              className="h-2"
              aria-label={t("player.myProgress")}
            />
            <p className="text-sm text-gray-600">
              {enrollment.progressPct}% {t("complete")}
            </p>
            {enrollment.status === "exempted" && (
              <p className="text-sm text-gray-500">{t("player.exempted")}</p>
            )}
            {enrollment.status === "completed" && (
              <p className="flex items-center gap-2 text-sm text-green-800">
                <Award size={16} aria-hidden="true" />
                <span>{t("player.completed")}</span>
                <Link
                  href="/academy/certificates"
                  className="font-medium text-blue-700 underline"
                >
                  {t("player.toCertificates")}
                </Link>
              </p>
            )}
          </div>
        )}
      </div>

      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <h2 className="text-base font-semibold mb-4">
          {t("lessons.title")} ({active.length})
        </h2>
        {active.length === 0 ? (
          <p className="text-sm text-gray-500">{t("lessons.empty")}</p>
        ) : (
          <div className="space-y-2">
            {active.map((lesson, i) => {
              const isOpen = openId === lesson.id;
              const isDone = done.has(lesson.id);
              const questions = quizQuestions(lesson);
              const allAnswered =
                questions.length > 0 &&
                questions.every((_, index) => answers[index] !== undefined);
              return (
                <div key={lesson.id} className="rounded border border-gray-200">
                  <button
                    type="button"
                    onClick={() => open(lesson.id)}
                    aria-expanded={isOpen}
                    className="flex w-full items-center justify-between gap-3 p-3 text-left"
                  >
                    <span className="flex items-center gap-3">
                      {isOpen ? (
                        <ChevronDown size={14} aria-hidden="true" />
                      ) : (
                        <ChevronRight size={14} aria-hidden="true" />
                      )}
                      <span className="text-xs text-gray-600 w-6">
                        {i + 1}.
                      </span>
                      {isDone ? (
                        <CheckCircle
                          size={14}
                          className="text-green-700"
                          aria-label={t("player.lessonDone")}
                        />
                      ) : (
                        <BookOpen
                          size={14}
                          className="text-gray-500"
                          aria-hidden="true"
                        />
                      )}
                      <span className="text-sm font-medium">
                        {lesson.title}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {enumLabel(t, "lessonTypes", lesson.lessonType)}
                      </Badge>
                    </span>
                    <span className="text-xs text-gray-600">
                      {t("courses.minutes", { count: lesson.durationMinutes })}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="space-y-4 border-t border-gray-200 p-4">
                      <LessonContent content={lesson.contentJson} />

                      {questions.length > 0 && !isDone && canLearn && (
                        <div className="space-y-4">
                          {questions.map((q, index) => (
                            <fieldset key={index} className="space-y-1">
                              <legend className="text-sm font-medium text-gray-900">
                                {index + 1}. {q.question}
                              </legend>
                              {q.options.map((option, optionIndex) => (
                                <label
                                  key={optionIndex}
                                  className="flex items-center gap-2 text-sm text-gray-700"
                                >
                                  <input
                                    type="radio"
                                    name={`${lesson.id}-${index}`}
                                    checked={answers[index] === optionIndex}
                                    disabled={busy || result !== null}
                                    onChange={() =>
                                      setAnswers((current) => ({
                                        ...current,
                                        [index]: optionIndex,
                                      }))
                                    }
                                  />
                                  {option}
                                </label>
                              ))}
                            </fieldset>
                          ))}
                          {result === null ? (
                            <Button
                              size="sm"
                              disabled={busy || !allAnswered}
                              onClick={() => submitQuiz(lesson.id)}
                            >
                              {t("player.submitQuiz")}
                            </Button>
                          ) : (
                            <div className="space-y-2" role="status">
                              <p className="text-sm text-red-800">
                                {t("player.quizFailed", {
                                  score: result.scorePct,
                                  required: passingScorePct,
                                })}
                              </p>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setAnswers({});
                                  setResult(null);
                                }}
                              >
                                {t("player.retry")}
                              </Button>
                            </div>
                          )}
                        </div>
                      )}

                      {questions.length > 0 && isDone && (
                        <p className="text-sm text-green-800" role="status">
                          {result
                            ? t("player.quizPassed", { score: result.scorePct })
                            : t("player.quizPassedEarlier")}
                        </p>
                      )}

                      {questions.length === 0 && canLearn && !isDone && (
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => markDone(lesson.id)}
                        >
                          {t("player.markDone")}
                        </Button>
                      )}
                      {questions.length === 0 && isDone && (
                        <p className="text-sm text-green-800">
                          {t("player.lessonDone")}
                        </p>
                      )}

                      {error && (
                        <p className="text-sm text-red-800" role="alert">
                          {error}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
