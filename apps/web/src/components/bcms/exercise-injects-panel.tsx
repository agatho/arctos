"use client";

// [OP-397] Scenario injects of an exercise: trigger them while the exercise
// is executing, record the team response and the scores.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

type Localised = Record<string, string> | string | null | undefined;

interface InjectRow {
  index: number;
  offsetMinutes?: number;
  title?: Localised;
  description?: Localised;
  expectedActions?: Localised;
  log: {
    triggeredAt: string;
    respondedAt: string | null;
    teamResponse: string | null;
    observerNotes: string | null;
    scores: Record<string, number> | null;
  } | null;
}

interface InjectData {
  exerciseStatus: string;
  scenario: { name: Localised; description: Localised } | null;
  injects: InjectRow[];
}

const SCORES = [
  "timeliness",
  "completeness",
  "communication",
  "decision",
] as const;

export function ExerciseInjectsPanel({ exerciseId }: { exerciseId: string }) {
  const t = useTranslations("bcms.exercise.injects");
  const apiErrorMessage = useApiErrorMessage();
  const locale = useLocale();
  const [message, setMessage] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<
    Record<
      number,
      {
        teamResponse: string;
        observerNotes: string;
        scores: Record<string, number>;
      }
    >
  >({});

  const q = useQuery<InjectData>({
    queryKey: ["bcms", "exercise-injects", exerciseId],
    queryFn: async () => {
      const res = await fetch(`/api/v1/bcms/exercises/${exerciseId}/injects`);
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as InjectData;
    },
  });

  const text = (v: Localised) =>
    !v ? "" : typeof v === "string" ? v : (v[locale] ?? v.de ?? v.en ?? "");

  async function call(method: "POST" | "PATCH", body: unknown) {
    setMessage(null);
    const res = await fetch(`/api/v1/bcms/exercises/${exerciseId}/injects`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setMessage(
        apiErrorMessage(apiErrorFromBody(res.status, json), t("failed")),
      );
      return;
    }
    await q.refetch();
  }

  if (q.isError) {
    return (
      <p role="alert" className="text-sm text-red-700">
        {t("loadFailed")}
      </p>
    );
  }
  if (q.isPending) {
    return <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />;
  }
  const d = q.data;
  if (!d.scenario) {
    return <p className="text-sm text-gray-500">{t("noScenario")}</p>;
  }
  const executing = d.exerciseStatus === "executing";
  const canRespond = executing || d.exerciseStatus === "evaluation";

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-gray-200 bg-white p-4">
        <p className="font-medium">{text(d.scenario.name)}</p>
        <p className="mt-1 text-sm text-gray-600">
          {text(d.scenario.description)}
        </p>
        {!executing && (
          <p className="mt-2 text-xs text-gray-500">{t("notExecuting")}</p>
        )}
      </div>
      {message && (
        <p role="status" className="text-sm text-red-700">
          {message}
        </p>
      )}
      {d.injects.map((inject) => {
        const draft = drafts[inject.index] ?? {
          teamResponse: inject.log?.teamResponse ?? "",
          observerNotes: inject.log?.observerNotes ?? "",
          scores: inject.log?.scores ?? {},
        };
        const setDraft = (next: Partial<typeof draft>) =>
          setDrafts((all) => ({
            ...all,
            [inject.index]: { ...draft, ...next },
          }));
        const allScored = SCORES.every((s) => draft.scores[s]);
        return (
          <div
            key={inject.index}
            className="space-y-2 rounded-lg border border-gray-200 bg-white p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">
                T+{inject.offsetMinutes ?? 0} min · {text(inject.title)}
              </p>
              {inject.log ? (
                <span className="text-xs text-gray-500">
                  {t("triggeredAt", {
                    at: new Date(inject.log.triggeredAt).toLocaleString(locale),
                  })}
                </span>
              ) : (
                <Button
                  size="sm"
                  disabled={!executing}
                  onClick={() => call("POST", { injectIndex: inject.index })}
                >
                  {t("trigger")}
                </Button>
              )}
            </div>
            <p className="text-sm text-gray-700">{text(inject.description)}</p>
            {inject.expectedActions && (
              <p className="text-xs text-gray-500">
                {t("expected")}: {text(inject.expectedActions)}
              </p>
            )}
            {inject.log && (
              <div className="space-y-2 border-t pt-2">
                <label className="flex flex-col gap-1 text-sm">
                  {t("teamResponse")}
                  <textarea
                    className="rounded border px-2 py-1.5"
                    rows={2}
                    value={draft.teamResponse}
                    disabled={!canRespond}
                    onChange={(e) => setDraft({ teamResponse: e.target.value })}
                  />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  {t("observerNotes")}
                  <textarea
                    className="rounded border px-2 py-1.5"
                    rows={2}
                    value={draft.observerNotes}
                    disabled={!canRespond}
                    onChange={(e) =>
                      setDraft({ observerNotes: e.target.value })
                    }
                  />
                </label>
                <div className="flex flex-wrap gap-3 text-sm">
                  {SCORES.map((s) => (
                    <label key={s} className="flex items-center gap-1">
                      {t(`scores.${s}`)}
                      <select
                        className="rounded border px-1 py-0.5"
                        value={draft.scores[s] ?? ""}
                        disabled={!canRespond}
                        onChange={(e) =>
                          setDraft({
                            scores: {
                              ...draft.scores,
                              [s]: Number(e.target.value),
                            },
                          })
                        }
                      >
                        <option value="">–</option>
                        {[1, 2, 3, 4, 5].map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!canRespond}
                  onClick={() =>
                    call("PATCH", {
                      injectIndex: inject.index,
                      teamResponse: draft.teamResponse || undefined,
                      observerNotes: draft.observerNotes || undefined,
                      scores: allScored ? draft.scores : undefined,
                    })
                  }
                >
                  {t("save")}
                </Button>
                {inject.log.respondedAt && (
                  <p className="text-xs text-gray-500">
                    {t("respondedAt", {
                      at: new Date(inject.log.respondedAt).toLocaleString(
                        locale,
                      ),
                    })}
                  </p>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
