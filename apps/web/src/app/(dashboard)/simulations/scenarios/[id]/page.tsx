"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useParams, useRouter } from "next/navigation";
import { Loader2, ArrowLeft, Play } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";
import { SimulationRunResults } from "@/components/simulations/run-results";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

interface ScenarioDetail {
  id: string;
  simulationType: string;
  name: string;
  description: string | null;
  tag: string;
  status: string;
  assumptionsJson: string[];
}

interface Run {
  id: string;
  runNumber: number;
  iterations: number;
  status: string;
  durationMs: number | null;
  startedAt: string;
  completedAt: string | null;
}

interface Parameter {
  id: string;
  parameterKey: string;
  displayName: string;
  minValue: string | null;
  maxValue: string | null;
  defaultValue: string | null;
  distribution: string | null;
  unit: string | null;
}

export default function ScenarioDetailPage() {
  return (
    <ModuleGate moduleKey="simulations">
      <ScenarioDetail />
    </ModuleGate>
  );
}

function ScenarioDetail() {
  const t = useTranslations("simulations");
  const apiErrorMessage = useApiErrorMessage();
  const label = useEnumLabel();
  // [OP-405] A refused run (no model, invalid parameters) said nothing.
  const [runError, setRunError] = useState<string | null>(null);
  const { formatDateTime, formatNumber } = useDateFormat();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). Scenario, runs and parameters were always
  // fetched together — hence ONE query with `id` in the key. A non-ok
  // response leaves the respective part empty, as before.
  const {
    data,
    isPending: loading,
    refetch,
  } = useQuery<{
    scenario: ScenarioDetail | null;
    runs: Run[];
    parameters: Parameter[];
  }>({
    queryKey: ["simulations", "scenarios", id],
    queryFn: async () => {
      const [sRes, rRes, pRes] = await Promise.all([
        fetch(`/api/v1/simulations/scenarios/${id}`),
        fetch(`/api/v1/simulations/runs?scenarioId=${id}`),
        fetch(`/api/v1/simulations/parameters?scenarioId=${id}`),
      ]);
      return {
        scenario: sRes.ok
          ? ((await sRes.json()).data as ScenarioDetail | null)
          : null,
        runs: rRes.ok ? (((await rRes.json()).data ?? []) as Run[]) : [],
        parameters: pRes.ok
          ? (((await pRes.json()).data ?? []) as Parameter[])
          : [],
      };
    },
  });
  const scenario = data?.scenario ?? null;
  const runs = data?.runs ?? [];
  const parameters = data?.parameters ?? [];

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleRun = async () => {
    const res = await fetch("/api/v1/simulations/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenarioId: id, iterations: 10000 }),
    });
    if (res.ok) {
      setRunError(null);
      void fetchData();
    } else {
      const json = await res.json().catch(() => ({}));
      setRunError(
        apiErrorMessage(
          apiErrorFromBody(res.status, json),
          t("results.startFailed"),
        ),
      );
    }
  };

  if (loading)
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  if (!scenario)
    return (
      <div className="text-center py-12 text-gray-400">{t("notFound")}</div>
    );

  return (
    <div className="space-y-6">
      <button
        onClick={() => router.back()}
        className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <ArrowLeft size={14} /> {t("backToScenarios")}
      </button>

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{scenario.name}</h1>
          <div className="flex gap-2 mt-1">
            <Badge variant="outline">
              {enumLabel(t, "types", scenario.simulationType)}
            </Badge>
            <Badge variant="outline">
              {enumLabel(t, "tags", scenario.tag)}
            </Badge>
            <Badge variant="outline">{label("status", scenario.status)}</Badge>
          </div>
        </div>
        <Button onClick={handleRun}>
          <Play size={14} className="mr-1" /> {t("runSimulation")}
        </Button>
      </div>

      {runError && (
        <p role="alert" className="text-sm text-red-700">
          {runError}
        </p>
      )}

      {scenario.description && (
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <p className="text-sm text-gray-700">{scenario.description}</p>
        </div>
      )}

      {/* Parameters */}
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <h2 className="text-base font-semibold mb-4">
          {t("parameters")} ({parameters.length})
        </h2>
        {parameters.length === 0 ? (
          <p className="text-sm text-gray-400">{t("noParameters")}</p>
        ) : (
          <div className="space-y-2">
            {parameters.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded border border-gray-100 p-3 text-sm"
              >
                <div>
                  <span className="font-medium">{p.displayName}</span>
                  <span className="text-gray-400 ml-2">({p.parameterKey})</span>
                </div>
                <div className="flex gap-4 text-xs text-gray-500">
                  {p.minValue && (
                    <span>
                      {t("min")}: {p.minValue}
                    </span>
                  )}
                  {p.maxValue && (
                    <span>
                      {t("max")}: {p.maxValue}
                    </span>
                  )}
                  {p.distribution && <span>{p.distribution}</span>}
                  {p.unit && <span>{p.unit}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Runs */}
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <h2 className="text-base font-semibold mb-4">
          {t("runs")} ({runs.length})
        </h2>
        {runs.length === 0 ? (
          <p className="text-sm text-gray-400">{t("noRuns")}</p>
        ) : (
          <div className="space-y-2">
            {runs.map((r) => (
              <div
                key={r.id}
                className="rounded border border-gray-100 p-3 text-sm"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">#{r.runNumber}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {label("status", r.status)}
                    </Badge>
                    <span className="text-gray-400">
                      {formatNumber(r.iterations)} {t("iterations")}
                    </span>
                  </div>
                  <div className="text-xs text-gray-400">
                    {r.durationMs && <span>{r.durationMs}ms</span>}
                    <span className="ml-2">{formatDateTime(r.startedAt)}</span>
                  </div>
                </div>
                <SimulationRunResults runId={r.id} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
