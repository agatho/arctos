"use client";

// [OP-406] Was a "Coming Soon" stub (#NIGHT-047), although the questionnaire
// (30 questions, five dimensions) and the assessment route existed. The page
// lists the latest maturity level of every process and assesses a process
// with the questionnaire: a dimension reaches a level when every question of
// that level and below is met (the questions carry their level).

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

const DIMENSIONS = [
  "documentation",
  "adherence",
  "measurement",
  "improvement",
  "satisfaction",
] as const;
type Dimension = (typeof DIMENSIONS)[number];

interface Question {
  id: string;
  dimension: Dimension;
  questionNumber: number;
  questionText: Record<string, string>;
  levelMapping: number;
}

interface Latest {
  processId: string;
  processName: string;
  overallLevel: number;
  targetLevel: number | null;
  dimensionScores: Record<Dimension, number>;
  assessmentDate: string;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()).data as T;
}

/** Highest level whose questions (and all below) are all met; at least 1. */
function dimensionScore(questions: Question[], met: Set<string>): number {
  let level = 1;
  for (let l = 2; l <= 5; l++) {
    const atOrBelow = questions.filter((q) => q.levelMapping <= l);
    if (atOrBelow.length === 0 || !atOrBelow.every((q) => met.has(q.id))) break;
    if (questions.some((q) => q.levelMapping === l)) level = l;
  }
  return level;
}

export default function Page() {
  return (
    <ModuleGate moduleKey="bpm">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("bpmAdvanced.maturity");
  const apiErrorMessage = useApiErrorMessage();
  const locale = useLocale();
  const [processId, setProcessId] = useState("");
  const [met, setMet] = useState<Set<string>>(new Set());
  const [targetLevel, setTargetLevel] = useState("3");
  const [message, setMessage] = useState<string | null>(null);
  const [gaps, setGaps] = useState<
    Array<{ dimension: string; action: string; priority: string }>
  >([]);

  const overview = useQuery<Latest[]>({
    queryKey: ["bpm", "maturity", "overview"],
    queryFn: () => getJson("/api/v1/bpm/maturity?overview=1"),
  });
  const questions = useQuery<Question[]>({
    queryKey: ["bpm", "maturity", "questionnaire"],
    queryFn: () => getJson("/api/v1/bpm/maturity"),
  });
  const processes = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["bpm", "maturity", "processes"],
    queryFn: () => getJson("/api/v1/processes?limit=100"),
  });

  const byDimension = useMemo(() => {
    const out = new Map<Dimension, Question[]>();
    for (const q of questions.data ?? []) {
      out.set(q.dimension, [...(out.get(q.dimension) ?? []), q]);
    }
    for (const list of out.values()) {
      list.sort((a, b) => a.questionNumber - b.questionNumber);
    }
    return out;
  }, [questions.data]);

  const scores = Object.fromEntries(
    DIMENSIONS.map((d) => [d, dimensionScore(byDimension.get(d) ?? [], met)]),
  ) as Record<Dimension, number>;

  async function submit() {
    setMessage(null);
    const res = await fetch("/api/v1/bpm/maturity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        processId,
        assessmentDate: new Date().toISOString().slice(0, 10),
        dimensionScores: scores,
        targetLevel: Number(targetLevel),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage(
        apiErrorMessage(apiErrorFromBody(res.status, json), t("failed")),
      );
      return;
    }
    setGaps(json.data?.gapActions ?? []);
    setMessage(
      t("saved", { level: t(`levels.${json.data?.overallLevel ?? 1}`) }),
    );
    setMet(new Set());
    await overview.refetch();
  }

  const latest = overview.data ?? [];
  const distribution = [1, 2, 3, 4, 5].map(
    (l) => latest.filter((a) => a.overallLevel === l).length,
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="mt-1 text-sm text-gray-500">{t("subtitle")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("dashboard")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {overview.isPending ? (
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          ) : latest.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noneYet")}</p>
          ) : (
            <>
              <div className="flex flex-wrap gap-2 text-sm">
                {distribution.map((n, i) => (
                  <span key={i} className="rounded border px-2 py-1">
                    {i + 1} · {t(`levels.${i + 1}`)}: {n}
                  </span>
                ))}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-2 pr-4 font-medium">{t("process")}</th>
                      <th className="py-2 pr-4 font-medium">
                        {t("overallLevel")}
                      </th>
                      {DIMENSIONS.map((d) => (
                        <th key={d} className="py-2 pr-4 font-medium">
                          {t(`dimensions.${d}`)}
                        </th>
                      ))}
                      <th className="py-2 pr-4 font-medium">{t("assessed")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {latest.map((a) => (
                      <tr key={a.processId} className="border-b last:border-0">
                        <td className="py-2 pr-4">
                          <a
                            className="hover:underline"
                            href={`/processes/${a.processId}/maturity`}
                          >
                            {a.processName}
                          </a>
                        </td>
                        <td className="py-2 pr-4">
                          {a.overallLevel} · {t(`levels.${a.overallLevel}`)}
                          {a.targetLevel ? ` → ${a.targetLevel}` : ""}
                        </td>
                        {DIMENSIONS.map((d) => (
                          <td key={d} className="py-2 pr-4">
                            {a.dimensionScores?.[d] ?? "–"}
                          </td>
                        ))}
                        <td className="py-2 pr-4">
                          {new Date(a.assessmentDate).toLocaleDateString(
                            locale,
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("questionnaire")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-sm">
              {t("process")}
              <select
                className="rounded border px-2 py-1.5"
                value={processId}
                onChange={(e) => setProcessId(e.target.value)}
              >
                <option value="">{t("choose")}</option>
                {(processes.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("targetLevel")}
              <select
                className="rounded border px-2 py-1.5"
                value={targetLevel}
                onChange={(e) => setTargetLevel(e.target.value)}
              >
                {[2, 3, 4, 5].map((l) => (
                  <option key={l} value={l}>
                    {l} · {t(`levels.${l}`)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {DIMENSIONS.map((d) => (
            <fieldset key={d} className="space-y-1">
              <legend className="text-sm font-medium">
                {t(`dimensions.${d}`)}: {scores[d]} · {t(`levels.${scores[d]}`)}
              </legend>
              {(byDimension.get(d) ?? []).map((q) => (
                <label key={q.id} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={met.has(q.id)}
                    onChange={() =>
                      setMet((s) => {
                        const next = new Set(s);
                        if (next.has(q.id)) next.delete(q.id);
                        else next.add(q.id);
                        return next;
                      })
                    }
                  />
                  <span>
                    {q.questionText[locale] ??
                      q.questionText.de ??
                      q.questionText.en}{" "}
                    <span className="text-xs text-gray-400">
                      ({t("levelShort", { level: q.levelMapping })})
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
          <Button size="sm" disabled={!processId} onClick={submit}>
            {t("save")}
          </Button>
          {message && (
            <p role="status" className="text-sm">
              {message}
            </p>
          )}
          {gaps.length > 0 && (
            <div>
              <p className="text-sm font-medium">{t("gapActions")}</p>
              <ul className="list-disc pl-5 text-sm">
                {gaps.map((g, i) => (
                  <li key={i}>
                    {t(`dimensions.${g.dimension}`)}: {g.action}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
