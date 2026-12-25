"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import Link from "next/link";
import { Brain, AlertTriangle, TrendingUp, Radar } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { PredictiveRiskDashboard } from "@grc/shared";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { useDateFormat } from "@/lib/format-date";

const SEVERITY_COLORS: Record<string, string> = {
  critical: "bg-red-100 text-red-900",
  high: "bg-orange-100 text-orange-900",
  medium: "bg-yellow-100 text-yellow-900",
  low: "bg-blue-100 text-blue-900",
};

function PredictiveRiskDashboardContent() {
  const t = useTranslations("predictiveRisk");
  const label = useEnumLabel();
  const { formatNumber } = useDateFormat();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  // [OP-529] A failed load threw nothing and showed the "no models yet"
  // state; it is an error state now.
  const {
    data = null,
    isPending: loading,
    isError,
  } = useQuery<PredictiveRiskDashboard | null>({
    queryKey: ["predictive-risk", "dashboard"],
    queryFn: async () => {
      const res = await fetch("/api/v1/predictive-risk/dashboard");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ??
        null) as PredictiveRiskDashboard | null;
    },
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-6">
        <ModuleTabNav />
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p role="alert" className="text-sm text-red-700">
          {t("loadFailed")}
        </p>
      </div>
    );
  }

  // [OP-529] Without models and predictions the dashboard is all zeros; the
  // empty state says what to do instead.
  if (
    !data ||
    (Number(data.activeModels) === 0 && Number(data.totalPredictions) === 0)
  ) {
    return (
      <div className="space-y-6">
        <ModuleTabNav />
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-muted-foreground">{t("description")}</p>
        </div>
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Brain className="h-12 w-12 text-muted-foreground/40 mb-4" />
            <h3 className="text-lg font-semibold mb-1">
              {t("emptyState.title")}
            </h3>
            <p className="text-sm text-muted-foreground max-w-md mb-6">
              {t("emptyState.description")}
            </p>
            <Link href="/predictive-risk/models">
              <Button>
                <Brain className="h-4 w-4 mr-2" />
                {t("emptyState.createModel")}
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  // [OP-529] The route names the field `avgAccuracy`; the page read
  // `avgModelAccuracy`, which never existed, and showed "NaN%". Without an
  // active model there is no accuracy to average: "—", not "0 %".
  const avgAccuracy = Number(data.avgAccuracy);
  const accuracy =
    Number(data.activeModels) > 0 && Number.isFinite(avgAccuracy)
      ? formatNumber(avgAccuracy / 100, {
          style: "percent",
          maximumFractionDigits: 1,
        })
      : "—";

  return (
    <div className="space-y-6">
      <ModuleTabNav />
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-muted-foreground">{t("description")}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/predictive-risk/models">
            <Button variant="outline">
              <Brain className="h-4 w-4 mr-2" />
              {t("models.title")}
            </Button>
          </Link>
          <Link href="/predictive-risk/radar">
            <Button variant="outline">
              <Radar className="h-4 w-4 mr-2" />
              {t("radar.title")}
            </Button>
          </Link>
          <Link href="/predictive-risk/anomalies">
            <Button variant="outline">
              <AlertTriangle className="h-4 w-4 mr-2" />
              {t("anomalies.title")}
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">{t("activeModels")}</p>
            <p className="text-2xl font-bold">{data.activeModels}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("totalPredictions")}
            </p>
            <p className="text-2xl font-bold">{data.totalPredictions}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("earlyWarnings")}
            </p>
            <p className="text-2xl font-bold text-orange-600">
              {data.earlyWarnings}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("criticalAnomalies")}
            </p>
            <p className="text-2xl font-bold text-red-600">
              {data.criticalAnomalies}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">{t("avgAccuracy")}</p>
            <p className="text-2xl font-bold">{accuracy}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t("topEarlyWarnings")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {data.topEarlyWarnings.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {t("noEarlyWarnings")}
                </p>
              )}
              {data.topEarlyWarnings.map((pred) => (
                <div key={pred.id} className="p-3 border rounded">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-orange-500" />
                      <span className="text-sm font-medium">
                        {label("entityType", pred.entityType)}:{" "}
                        {pred.entityId.substring(0, 8)}
                      </span>
                    </div>
                    <Badge
                      className={
                        SEVERITY_COLORS[pred.riskLevel ?? "medium"] ?? ""
                      }
                    >
                      {label("riskLevel", pred.riskLevel)}
                    </Badge>
                  </div>
                  {pred.earlyWarningMessage && (
                    <p className="text-xs text-muted-foreground mt-1 ml-6">
                      {pred.earlyWarningMessage}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t("topAnomalies")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {data.topAnomalies.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  {t("noAnomalies")}
                </p>
              )}
              {data.topAnomalies.map((anomaly) => (
                <div key={anomaly.id} className="p-3 border rounded">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-red-500" />
                      <div>
                        <span className="text-sm font-medium">
                          {anomaly.metricName}
                        </span>
                        <p className="text-xs text-muted-foreground">
                          {enumLabel(t, "anomalyTypes", anomaly.anomalyType)} -{" "}
                          {label("entityType", anomaly.entityType)}
                        </p>
                      </div>
                    </div>
                    <Badge className={SEVERITY_COLORS[anomaly.severity] ?? ""}>
                      {label("severity", anomaly.severity)}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function PredictiveRiskDashboardPage() {
  return (
    <ModuleGate moduleKey="erm">
      <PredictiveRiskDashboardContent />
    </ModuleGate>
  );
}
