"use client";

// [OP-520] The maturity overview linked "View scorecard" to
// /maturity/scorecard, which had no page. This renders
// GET /api/v1/maturity/scorecard: per module the current and target level,
// the target date and the last calculation, optionally side by side with
// the anonymised industry benchmark (compareBenchmark + industry).

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowLeft, Loader2, RefreshCcw } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ErrorRetry } from "@/components/ui/error-retry";
import { benchmarkIndustryValues } from "@grc/shared";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";

interface ScorecardModule {
  moduleKey: string;
  currentLevel: string;
  targetLevel: string | null;
  targetDate: string | null;
  lastCalculatedAt: string | null;
}

interface BenchmarkFigures {
  avgScore: string | null;
  medianScore: string | null;
  p25Score: string | null;
  p75Score: string | null;
  participantCount: number;
}

interface Scorecard {
  modules: ScorecardModule[];
  benchmarks?: Record<string, BenchmarkFigures>;
  generatedAt: string;
}

export default function MaturityScorecardPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ScorecardView />
    </ModuleGate>
  );
}

function ScorecardView() {
  const t = useTranslations("benchmarking");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate, formatDateTime, formatNumber } = useDateFormat();
  // Empty = no benchmark comparison; then `compareBenchmark` is not sent
  // at all (the route takes exactly "true" or "false").
  const [industry, setIndustry] = useState("");

  const { data, error, isPending, isFetching, refetch } = useQuery<Scorecard>({
    queryKey: ["maturity", "scorecard", industry],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (industry) {
        params.set("compareBenchmark", "true");
        params.set("industry", industry);
      }
      const qs = params.toString();
      const res = await fetch(
        `/api/v1/maturity/scorecard${qs ? `?${qs}` : ""}`,
      );
      if (!res.ok) throw await apiErrorFromResponse(res);
      return (await res.json()).data as Scorecard;
    },
  });

  const score = (raw: string | null | undefined) =>
    raw === null || raw === undefined || raw === ""
      ? "—"
      : formatNumber(Number(raw), { maximumFractionDigits: 2 });

  const modules = data?.modules ?? [];
  const benchmarks = data?.benchmarks;

  return (
    <div className="space-y-6">
      <Link
        href="/maturity/overview"
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={14} /> {t("backToOverview")}
      </Link>

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{t("scorecard.title")}</h1>
          <p className="text-muted-foreground">{t("scorecard.description")}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void refetch()}
          disabled={isFetching}
          aria-label={t("scorecard.refresh")}
        >
          <RefreshCcw size={14} className={isFetching ? "animate-spin" : ""} />
        </Button>
      </div>

      <label className="flex max-w-sm flex-col gap-1 text-sm">
        {t("scorecard.compareBenchmark")}
        <select
          className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
          value={industry}
          onChange={(e) => setIndustry(e.target.value)}
        >
          <option value="">{t("scorecard.noComparison")}</option>
          {benchmarkIndustryValues.map((i) => (
            <option key={i} value={i}>
              {enumLabel(t, "industries", i)}
            </option>
          ))}
        </select>
      </label>

      {error ? (
        <ErrorRetry
          className=""
          title={t("scorecard.loadFailed")}
          message={apiErrorMessage(error, t("scorecard.loadFailed"))}
          onRetry={() => void refetch()}
        />
      ) : isPending ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : modules.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">
          {t("scorecard.empty")}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs text-gray-600">
              <tr>
                <th className="px-4 py-2">{t("assessments.module")}</th>
                <th className="px-4 py-2">{t("overview.currentLevel")}</th>
                <th className="px-4 py-2">{t("overview.targetLevel")}</th>
                <th className="px-4 py-2">{t("scorecard.targetDate")}</th>
                <th className="px-4 py-2">{t("lastCalculated")}</th>
                {benchmarks && (
                  <>
                    <th className="px-4 py-2">{t("scorecard.benchmarkAvg")}</th>
                    <th className="px-4 py-2">
                      {t("scorecard.benchmarkMedian")}
                    </th>
                    <th className="px-4 py-2">
                      {t("scorecard.benchmarkRange")}
                    </th>
                    <th className="px-4 py-2">{t("scorecard.participants")}</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {modules.map((m) => {
                const b = benchmarks?.[m.moduleKey];
                return (
                  <tr key={m.moduleKey} className="border-t">
                    <td className="px-4 py-2 font-medium">
                      <Link
                        className="hover:underline"
                        href={`/maturity/assessments?moduleKey=${m.moduleKey}`}
                      >
                        {enumLabel(t, "moduleKeys", m.moduleKey)}
                      </Link>
                    </td>
                    <td className="px-4 py-2">
                      <Badge variant="secondary">
                        {enumLabel(t, "levels", m.currentLevel)}
                      </Badge>
                    </td>
                    <td className="px-4 py-2">
                      {m.targetLevel ? (
                        <Badge variant="outline">
                          {enumLabel(t, "levels", m.targetLevel)}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-2">{formatDate(m.targetDate)}</td>
                    <td className="px-4 py-2">
                      {formatDate(m.lastCalculatedAt)}
                    </td>
                    {benchmarks && (
                      <>
                        <td className="px-4 py-2">{score(b?.avgScore)}</td>
                        <td className="px-4 py-2">{score(b?.medianScore)}</td>
                        <td className="px-4 py-2">
                          {b
                            ? `${score(b.p25Score)} – ${score(b.p75Score)}`
                            : "—"}
                        </td>
                        <td className="px-4 py-2">
                          {b ? formatNumber(b.participantCount) : "—"}
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {data && !error && (
        <p className="text-xs text-muted-foreground">
          {t("scorecard.generatedAt", {
            date: formatDateTime(data.generatedAt),
          })}
        </p>
      )}
    </div>
  );
}
