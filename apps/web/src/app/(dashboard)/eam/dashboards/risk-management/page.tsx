"use client";

// [OP-390] Showed a fixed "visualization renders here" text; the route behind
// it failed on every call.

import { useTranslations } from "next-intl";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DashboardFrame,
  Kpi,
  SimpleTable,
  useEamDashboard,
} from "@/components/eam/dashboard-parts";

interface RiskDashboard {
  kpis: { totalRisks: number; criticalRisks: number; appsWithRisks: number };
  categoryDistribution: Array<{ value: string; count: number }>;
  levelDistribution: Array<{ value: string; count: number }>;
  perApplication: Array<{
    applicationId: string;
    applicationName: string;
    riskCount: number;
    byLevel: Record<string, number>;
    maxInherentScore: number | null;
  }>;
}

function EamRiskDashboardContent() {
  const t = useTranslations("eamDashboards.riskManagement");
  const c = useTranslations("eamDashboards.common");
  const q = useEamDashboard<RiskDashboard>("risk-management");
  const d = q.data;

  return (
    <DashboardFrame
      title={t("title")}
      subtitle={t("subtitle")}
      isPending={q.isPending}
      isError={q.isError}
    >
      {d && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Kpi label={t("totalRisks")} value={d.kpis.totalRisks} />
            <Kpi label={t("criticalRisks")} value={d.kpis.criticalRisks} />
            <Kpi label={t("appsWithRisks")} value={d.kpis.appsWithRisks} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{t("riskCategory")}</CardTitle>
              </CardHeader>
              <CardContent>
                <SimpleTable
                  head={[t("category"), c("count")]}
                  empty={t("empty")}
                  rows={d.categoryDistribution.map((r) => ({
                    key: r.value,
                    cells: [t(`categories.${r.value}`), r.count],
                  }))}
                />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>{t("riskRating")}</CardTitle>
              </CardHeader>
              <CardContent>
                <SimpleTable
                  head={[t("level"), c("count")]}
                  empty={t("empty")}
                  rows={d.levelDistribution.map((r) => ({
                    key: r.value,
                    cells: [t(`levels.${r.value}`), r.count],
                  }))}
                />
              </CardContent>
            </Card>
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{t("risksPerApp")}</CardTitle>
            </CardHeader>
            <CardContent>
              <SimpleTable
                head={[
                  c("application"),
                  t("riskCount"),
                  t("levels.critical"),
                  t("levels.high"),
                  t("maxScore"),
                ]}
                empty={t("empty")}
                rows={d.perApplication.map((a) => ({
                  key: a.applicationId,
                  cells: [
                    a.applicationName,
                    a.riskCount,
                    a.byLevel.critical ?? 0,
                    a.byLevel.high ?? 0,
                    a.maxInherentScore ?? c("notMeasured"),
                  ],
                }))}
              />
            </CardContent>
          </Card>
        </>
      )}
    </DashboardFrame>
  );
}

// [OP-529] The dashboard query runs only behind the gate.
export default function EamRiskDashboardPage() {
  return (
    <ModuleGate moduleKey="eam">
      <EamRiskDashboardContent />
    </ModuleGate>
  );
}
