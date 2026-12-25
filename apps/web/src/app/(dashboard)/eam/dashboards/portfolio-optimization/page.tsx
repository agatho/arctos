"use client";

// [OP-529] Fetched outside the module gate and stored `r.data` without
// checking the response, so a switched-off module (404) crashed the page into
// the error boundary. The queries now run inside the gate and a failed load
// shows the error state.

import { useTranslations } from "next-intl";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { enumLabel } from "@/lib/enum-label";
import {
  DashboardFrame,
  useEamDashboard,
} from "@/components/eam/dashboard-parts";

type Distributions = Record<string, Array<{ value: string; count: number }>>;

interface PortfolioHealth {
  insufficientFunctionalFitPct: number | null;
  approachingEolPct: number | null;
  unassessedPct: number | null;
  noSixRDecisionPct: number | null;
}

function PortfolioOptimizationContent() {
  const t = useTranslations("eamDashboards");
  const distributionsQuery = useEamDashboard<Distributions>(
    "portfolio-optimization",
  );
  const healthQuery = useEamDashboard<PortfolioHealth>(
    "portfolio-optimization/health",
  );
  const distributions = distributionsQuery.data ?? {};
  const health = healthQuery.data;

  const donutLabels: Record<string, string> = {
    license_type: t("portfolio.category"),
    functional_fit: t("portfolio.functionalFit"),
    technical_fit: t("portfolio.technicalFit"),
    lifecycle_status: t("portfolio.lifecycle"),
    business_criticality: t("portfolio.criticality"),
    time_classification: t("portfolio.time"),
    six_r_strategy: t("portfolio.sixR"),
  };

  // The route divides by the number of applications; with none it yields
  // null, which is "not measured", never "NaN %" or "null %".
  const pct = (value: number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value)
      ? `${value}%`
      : t("common.notMeasured");
  const over = (value: number | null | undefined, limit: number) =>
    typeof value === "number" && value > limit;

  return (
    <DashboardFrame
      title={t("portfolio.title")}
      subtitle={t("portfolio.subtitle")}
      isPending={distributionsQuery.isPending || healthQuery.isPending}
      isError={distributionsQuery.isError || healthQuery.isError}
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {Object.entries(donutLabels).map(([key, label]) => {
          const entries = distributions[key] ?? [];
          return (
            <Card key={key}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">{label}</CardTitle>
              </CardHeader>
              <CardContent>
                {entries.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {t("portfolio.empty")}
                  </p>
                ) : (
                  <div className="space-y-1">
                    {entries.map((entry) => (
                      <div
                        key={entry.value}
                        className="flex justify-between text-sm"
                      >
                        <span>
                          {enumLabel(t, `portfolio.values.${key}`, entry.value)}
                        </span>
                        <span className="font-medium">{entry.count}</span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {health && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <Card
            className={
              over(health.insufficientFunctionalFitPct, 20)
                ? "border-red-500"
                : ""
            }
          >
            <CardContent className="pt-4 text-center">
              <p className="text-2xl font-bold">
                {pct(health.insufficientFunctionalFitPct)}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("portfolio.insufficientFit")}
              </p>
            </CardContent>
          </Card>
          <Card
            className={
              over(health.approachingEolPct, 15) ? "border-yellow-500" : ""
            }
          >
            <CardContent className="pt-4 text-center">
              <p className="text-2xl font-bold">
                {pct(health.approachingEolPct)}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("portfolio.approachingEol")}
              </p>
            </CardContent>
          </Card>
          <Card
            className={over(health.unassessedPct, 30) ? "border-red-500" : ""}
          >
            <CardContent className="pt-4 text-center">
              <p className="text-2xl font-bold">{pct(health.unassessedPct)}</p>
              <p className="text-xs text-muted-foreground">
                {t("portfolio.unassessed")}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 text-center">
              <p className="text-2xl font-bold">
                {pct(health.noSixRDecisionPct)}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("portfolio.noSixR")}
              </p>
            </CardContent>
          </Card>
        </div>
      )}
    </DashboardFrame>
  );
}

export default function PortfolioOptimizationPage() {
  return (
    <ModuleGate moduleKey="eam">
      <PortfolioOptimizationContent />
    </ModuleGate>
  );
}
