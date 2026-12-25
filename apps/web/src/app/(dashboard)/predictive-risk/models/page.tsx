"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import { Brain, Plus, Play } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { RiskPredictionModel } from "@grc/shared";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";
import { ModuleGate } from "@/components/module/module-gate";

const STATUS_COLORS: Record<string, string> = {
  untrained: "bg-gray-100 text-gray-700",
  training: "bg-blue-100 text-blue-900",
  active: "bg-green-100 text-green-900",
  degraded: "bg-orange-100 text-orange-900",
  archived: "bg-gray-100 text-gray-500",
};

function PredictionModelsPageContent() {
  const t = useTranslations("predictiveRisk");
  const apiErrorMessage = useApiErrorMessage();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const {
    data: models = [],
    isPending: loading,
    refetch,
  } = useQuery<RiskPredictionModel[]>({
    queryKey: ["predictive-risk", "models"],
    queryFn: async () => {
      const res = await fetch("/api/v1/predictive-risk/models");
      if (!res.ok) return [];
      return (await res.json()).data as RiskPredictionModel[];
    },
  });

  const fetchModels = useCallback(async () => {
    await refetch();
  }, [refetch]);

  // [OP-409] Train and predict answer synchronously now; their answer (or
  // why they refused) is shown on the card instead of being dropped.
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [createError, setCreateError] = useState<string | null>(null);

  const post = async (url: string, body?: unknown) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    const json = await res.json().catch(() => ({}));
    // [OP-506] Localised here from the problem codes, never the text.
    const message = res.ok
      ? ""
      : apiErrorMessage(apiErrorFromBody(res.status, json), t("models.failed"));
    return { ok: res.ok, json, message };
  };

  const trainModel = async (id: string) => {
    const r = await post(`/api/v1/predictive-risk/models/${id}/train`);
    setMessages((m) => ({
      ...m,
      [id]: r.ok ? t("models.trained") : r.message,
    }));
    await fetchModels();
  };

  const predict = async (id: string) => {
    const r = await post(`/api/v1/predictive-risk/models/${id}/predict`, {
      horizonDays: 90,
    });
    setMessages((m) => ({
      ...m,
      [id]: r.ok
        ? t("models.predicted", {
            count: r.json.data?.predictions ?? 0,
            days: 90,
          })
        : r.message,
    }));
  };

  // The one model this build can train: a least-squares trend per KRI.
  const createTrendModel = async () => {
    const r = await post("/api/v1/predictive-risk/models", {
      name: t("models.trendName"),
      modelType: "trend_forecast",
      algorithm: "linear_trend",
      targetMetric: "kri_value",
      inputFeatures: [{ feature: "value", source: "kri_measurement" }],
      trainingConfig: {
        windowDays: 365,
        minSamples: 10,
        retrainFrequencyDays: 7,
      },
    });
    setCreateError(r.ok ? null : r.message);
    await fetchModels();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("models.title")}</h1>
        <Button onClick={createTrendModel}>
          <Plus className="h-4 w-4 mr-2" />
          {t("models.createTrend")}
        </Button>
      </div>
      {createError && (
        <p role="status" className="text-sm text-red-700">
          {createError}
        </p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {models.map((model) => (
          <Card key={model.id}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base flex items-center gap-2">
                  <Brain className="h-4 w-4" />
                  {model.name}
                </CardTitle>
                <Badge className={STATUS_COLORS[model.status] ?? ""}>
                  {enumLabel(t, "modelStatus", model.status)}
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-sm text-muted-foreground space-y-1">
                <p>
                  {t("models.type")}:{" "}
                  {enumLabel(t, "modelTypes", model.modelType)}
                </p>
                <p>
                  {t("models.algorithm")}:{" "}
                  {enumLabel(t, "algorithms", model.algorithm)}
                </p>
                <p>
                  {t("models.target")}: {model.targetMetric}
                </p>
                {model.accuracy && (
                  <p>
                    {t("models.accuracy")}: {Number(model.accuracy).toFixed(1)}%
                  </p>
                )}
                <p>
                  {t("models.samples")}: {model.trainingSamples}
                </p>
              </div>
              <div className="flex gap-2 mt-3">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => trainModel(model.id)}
                >
                  <Play className="h-3 w-3 mr-1" />
                  {t("models.train")}
                </Button>
                {model.status === "active" && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => predict(model.id)}
                  >
                    {t("models.predict")}
                  </Button>
                )}
              </div>
              {messages[model.id] && (
                <p role="status" className="mt-2 text-xs">
                  {messages[model.id]}
                </p>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function PredictionModelsPage() {
  return (
    <ModuleGate moduleKey="erm">
      <PredictionModelsPageContent />
    </ModuleGate>
  );
}
