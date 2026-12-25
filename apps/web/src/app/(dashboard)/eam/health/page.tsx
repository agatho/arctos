"use client";

// [OP-385] Showed two factors that were the constant 80 and scored missing
// data as 100. It now shows what the server measures: a factor without data
// is "not measured", the overall score says which share of the model it
// covers, and without any measured factor there is no score. A failed
// request shows an error instead of an endless spinner, and the "Generate
// Executive Report" button, which did nothing, is gone.

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ArchHealthScore } from "@grc/shared";

interface Snapshot {
  overallScore: number;
  snapshotAt: string;
}

export default function ArchitectureHealthPage() {
  return (
    <ModuleGate moduleKey="eam">
      <ModuleTabNav />
      <HealthInner />
    </ModuleGate>
  );
}

function colour(value: number): string {
  return value >= 80
    ? "text-green-600"
    : value >= 60
      ? "text-yellow-600"
      : "text-red-600";
}

function HealthInner() {
  const t = useTranslations("eam");
  const { data, isPending, isError } = useQuery<{
    score: ArchHealthScore;
    trend: Snapshot[];
  }>({
    queryKey: ["eam", "health-score"],
    queryFn: async () => {
      const [scoreRes, trendRes] = await Promise.all([
        fetch("/api/v1/eam/health-score"),
        fetch("/api/v1/eam/health-score/trend"),
      ]);
      if (!scoreRes.ok) throw new Error(String(scoreRes.status));
      const score = (await scoreRes.json()).data as ArchHealthScore;
      const trend = trendRes.ok
        ? (((await trendRes.json()).data ?? []) as Snapshot[])
        : [];
      return { score, trend };
    },
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }
  if (isError || !data) {
    return (
      <p role="alert" className="text-sm text-red-700">
        {t("health.loadFailed")}
      </p>
    );
  }

  const { score, trend } = data;
  const factors = [
    { key: "portfolioAge", value: score.portfolioAge, weight: 20 },
    { key: "techCurrency", value: score.techCurrency, weight: 20 },
    {
      key: "integrationComplexity",
      value: score.integrationComplexity,
      weight: 15,
    },
    { key: "spofScore", value: score.spofScore, weight: 15 },
    { key: "ruleCompliance", value: score.ruleCompliance, weight: 15 },
    { key: "dataFlowCompliance", value: score.dataFlowCompliance, weight: 15 },
  ] as const;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("health.title")}</h1>

      {/* Overall Score */}
      <Card className="text-center p-8">
        <p className="text-sm text-muted-foreground">
          {t("health.overallScore")}
        </p>
        {score.overall === null ? (
          <p className="mt-2 text-sm text-muted-foreground">
            {t("health.noData")}
          </p>
        ) : (
          <>
            <p className={`text-6xl font-bold ${colour(score.overall)}`}>
              {score.overall}
            </p>
            <p className="text-muted-foreground">/100</p>
            <p className="mt-2 text-xs text-muted-foreground">
              {t("health.coverage", { weight: score.measuredWeight })}
            </p>
          </>
        )}
      </Card>

      {/* Factor Breakdown */}
      <div className="grid gap-3">
        {factors.map((f) => (
          <Card key={f.key}>
            <CardContent className="p-4 flex items-center gap-4">
              <div className="flex-1">
                <p className="text-sm font-medium">{t(`health.${f.key}`)}</p>
                {f.value === null ? (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("health.notMeasured")}
                  </p>
                ) : (
                  <div className="w-full bg-gray-200 rounded-full h-2 mt-1">
                    <div
                      className={`h-2 rounded-full ${f.value >= 80 ? "bg-green-500" : f.value >= 60 ? "bg-yellow-500" : "bg-red-500"}`}
                      style={{ width: `${f.value}%` }}
                    />
                  </div>
                )}
              </div>
              <div className="text-right">
                <p className="text-lg font-bold">{f.value ?? "—"}</p>
                <p className="text-xs text-muted-foreground">{f.weight}%</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Trend */}
      {trend.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t("health.trend")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-end gap-2 h-32">
              {trend.map((s, i) => (
                <div
                  key={i}
                  className="flex-1 bg-primary/80 rounded-t"
                  style={{ height: `${s.overallScore}%` }}
                  title={`${s.overallScore}`}
                />
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
