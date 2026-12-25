"use client";

// [OP-378] The simulation sent a free-text regulation name and empty
// parameters, and the server answered with invented numbers (a fixed
// 78.5 % before, fixed gaps per scenario). A simulation now runs against a
// framework the user picks, with the day rate and the effort per gap as
// inputs; scenarios that add requirements take them as one per line, and a
// shortened deadline takes the months.

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDateFormat } from "@/lib/format-date";
import { useLocale, useTranslations } from "next-intl";
import { catalogName } from "@/lib/catalog-entry-text";
import { useRouter } from "next/navigation";
import {
  Loader2,
  Play,
  History,
  TrendingDown,
  AlertTriangle,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { RegulationSimulation, SimulationScenarioType } from "@grc/shared";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

const SCENARIO_TYPES: SimulationScenarioType[] = [
  "add_requirement",
  "tighten",
  "shorten_deadline",
  "add_reporting",
];
const EFFORTS = ["S", "M", "L", "XL"] as const;

export default function SimulatorPage() {
  return (
    <ModuleGate moduleKey="ics">
      <ModuleTabNav />
      <SimulatorInner />
    </ModuleGate>
  );
}

function SimulatorInner() {
  // [ARCTOS-FULL-2026-08-31 · OP-070] Amounts were fixed in the German
  // number format, although the page is translated.
  const { formatNumber } = useDateFormat();
  const t = useTranslations("simulator");
  const locale = useLocale();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RegulationSimulation | null>(null);

  // Form state
  const [catalogId, setCatalogId] = useState("");
  const [regulationName, setRegulationName] = useState("");
  const [scenarioType, setScenarioType] =
    useState<SimulationScenarioType>("add_requirement");
  const [dayRate, setDayRate] = useState("");
  const [effortPerGap, setEffortPerGap] = useState<string>("M");
  const [requirements, setRequirements] = useState("");
  const [deadlineMonths, setDeadlineMonths] = useState("6");

  const frameworks = useQuery<
    Array<{ id: string; name: string; nameDe?: string | null }>
  >({
    queryKey: ["catalogs", "control-frameworks"],
    queryFn: async () => {
      const res = await fetch("/api/v1/catalogs?type=control&limit=100");
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
  });

  const addsRequirements =
    scenarioType === "add_requirement" || scenarioType === "add_reporting";
  const requirementLines = requirements
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const canRun =
    catalogId !== "" &&
    regulationName.trim() !== "" &&
    Number(dayRate) > 0 &&
    (!addsRequirements ||
      (requirementLines.length > 0 && requirementLines.length <= 50)) &&
    (scenarioType !== "shorten_deadline" || Number(deadlineMonths) >= 1);

  const runSimulation = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const parameters: Record<string, unknown> = {
        catalogId,
        dayRate: Number(dayRate),
        effortPerGap,
      };
      if (addsRequirements) {
        parameters.requirements = requirementLines.map((title) => ({ title }));
      }
      if (scenarioType === "shorten_deadline") {
        parameters.deadlineMonths = Number(deadlineMonths);
      }
      const res = await fetch("/api/v1/compliance/simulator/simulations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          regulationName: regulationName.trim(),
          scenarioType,
          parameters,
        }),
      });
      if (!res.ok) {
        setError(t("runFailed"));
        return;
      }
      setResult((await res.json()).data);
    } finally {
      setLoading(false);
    }
  }, [
    addsRequirements,
    catalogId,
    dayRate,
    deadlineMonths,
    effortPerGap,
    regulationName,
    requirementLines,
    scenarioType,
    t,
  ]);

  const gaps = (result?.gapsJson ?? []) as Array<{
    requirement: string;
    missingControl: string;
    effort: string;
    estimatedCost: number;
  }>;

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-muted-foreground">{t("description")}</p>
        </div>
        <Button
          variant="outline"
          onClick={() => router.push("/compliance/simulator/history")}
        >
          <History className="mr-2 h-4 w-4" />
          {t("history")}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Scenario Definition */}
        <Card>
          <CardHeader>
            <CardTitle>{t("scenarioDefinition")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="sim-framework">{t("framework")}</Label>
              <select
                id="sim-framework"
                className="w-full rounded border px-2 py-1.5 text-sm"
                value={catalogId}
                onChange={(e) => {
                  setCatalogId(e.target.value);
                  const f = (frameworks.data ?? []).find(
                    (x) => x.id === e.target.value,
                  );
                  if (f && regulationName === "")
                    setRegulationName(catalogName(locale, f));
                }}
              >
                <option value="">{t("chooseFramework")}</option>
                {(frameworks.data ?? []).map((f) => (
                  <option key={f.id} value={f.id}>
                    {catalogName(locale, f)}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="sim-name">{t("regulationName")}</Label>
              <Input
                id="sim-name"
                value={regulationName}
                onChange={(e) => setRegulationName(e.target.value)}
                placeholder={t("regulationPlaceholder")}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sim-scenario">{t("scenarioType")}</Label>
              <select
                id="sim-scenario"
                className="w-full rounded border px-2 py-1.5 text-sm"
                value={scenarioType}
                onChange={(e) =>
                  setScenarioType(e.target.value as SimulationScenarioType)
                }
              >
                {SCENARIO_TYPES.map((st) => (
                  <option key={st} value={st}>
                    {t(`scenario.${st}`)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                {t(`scenarioHelp.${scenarioType}`)}
              </p>
            </div>
            {addsRequirements && (
              <div className="space-y-2">
                <Label htmlFor="sim-reqs">{t("newRequirements")}</Label>
                <Textarea
                  id="sim-reqs"
                  rows={4}
                  value={requirements}
                  onChange={(e) => setRequirements(e.target.value)}
                />
              </div>
            )}
            {scenarioType === "shorten_deadline" && (
              <div className="space-y-2">
                <Label htmlFor="sim-deadline">{t("deadlineMonths")}</Label>
                <Input
                  id="sim-deadline"
                  type="number"
                  min={1}
                  max={60}
                  value={deadlineMonths}
                  onChange={(e) => setDeadlineMonths(e.target.value)}
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="sim-rate">{t("dayRate")}</Label>
                <Input
                  id="sim-rate"
                  type="number"
                  min={1}
                  value={dayRate}
                  onChange={(e) => setDayRate(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="sim-effort">{t("effortPerGap")}</Label>
                <select
                  id="sim-effort"
                  className="w-full rounded border px-2 py-1.5 text-sm"
                  value={effortPerGap}
                  onChange={(e) => setEffortPerGap(e.target.value)}
                >
                  {EFFORTS.map((e) => (
                    <option key={e} value={e}>
                      {t(`effort.${e}`)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <Button onClick={runSimulation} disabled={loading || !canRun}>
              {loading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Play className="mr-2 h-4 w-4" />
              )}
              {t("runSimulation")}
            </Button>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
          </CardContent>
        </Card>

        {/* Result Visualization */}
        <Card>
          <CardHeader>
            <CardTitle>{t("results")}</CardTitle>
          </CardHeader>
          <CardContent>
            {!result ? (
              <p className="text-muted-foreground">{t("noResults")}</p>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-4">
                  <div className="text-center">
                    <p className="text-sm text-muted-foreground">
                      {t("before")}
                    </p>
                    <p className="text-2xl font-bold">
                      {formatNumber(Number(result.beforeScore))} %
                    </p>
                  </div>
                  <TrendingDown className="h-6 w-6 text-destructive" />
                  <div className="text-center">
                    <p className="text-sm text-muted-foreground">
                      {t("after")}
                    </p>
                    <p className="text-2xl font-bold text-destructive">
                      {formatNumber(Number(result.afterScore))} %
                    </p>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("scoreExplanation")}
                </p>

                <div className="flex flex-wrap gap-2">
                  <Badge variant="destructive">
                    <AlertTriangle className="mr-1 h-3 w-3" />
                    {result.gapCount} {t("gaps")}
                  </Badge>
                  {result.estimatedTotalCost && (
                    <Badge variant="secondary">
                      {t("estimatedCost", {
                        cost: formatNumber(Number(result.estimatedTotalCost)),
                      })}
                    </Badge>
                  )}
                </div>

                <div className="space-y-2">
                  <h4 className="font-medium">{t("identifiedGaps")}</h4>
                  {result.gapCount > gaps.length && (
                    <p className="text-xs text-muted-foreground">
                      {t("gapsTruncated", {
                        shown: gaps.length,
                        total: result.gapCount,
                      })}
                    </p>
                  )}
                  {gaps.map((gap, i) => (
                    <div key={i} className="rounded border p-3 text-sm">
                      <p className="font-medium">{gap.requirement}</p>
                      <p className="text-muted-foreground">
                        {t(`missing.${gap.missingControl}`)}
                      </p>
                      <Badge variant="outline" className="mt-1">
                        {t(`effort.${gap.effort}`)}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
