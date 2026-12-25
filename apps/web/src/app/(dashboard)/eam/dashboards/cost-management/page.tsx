"use client";

import { useTranslations } from "next-intl";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";
import { CostTreemap, type CostGroup } from "@/components/eam/cost-treemap";
import {
  DashboardFrame,
  useEamDashboard,
} from "@/components/eam/dashboard-parts";

interface CostSummary {
  totalApplications: number;
  totalApplicationCost: number;
  totalComponents: number;
  totalComponentCost: number;
}

interface CostTree {
  children?: CostGroup[];
}

// [OP-529] Fetched outside the module gate without checking the response;
// the queries now run behind the gate and a failed load shows the error state.
function CostManagementContent() {
  const t = useTranslations("eamDashboards");
  const { formatCurrency: money } = useDateFormat();
  const summaryQuery = useEamDashboard<CostSummary>("cost-management");
  // [OP-410] The treemap data was fetched and never shown; the infra tree
  // was not fetched at all.
  const appsQuery = useEamDashboard<CostTree>("cost-management/treemap-apps");
  const infraQuery = useEamDashboard<CostTree>("cost-management/treemap-infra");
  const data = summaryQuery.data;
  const treemapApps = appsQuery.data?.children ?? [];
  const treemapInfra = infraQuery.data?.children ?? [];

  return (
    <DashboardFrame
      title={t("costManagement.title")}
      subtitle={t("costManagement.subtitle")}
      isPending={
        summaryQuery.isPending || appsQuery.isPending || infraQuery.isPending
      }
      isError={summaryQuery.isError || appsQuery.isError || infraQuery.isError}
    >
      {/* KPI Bar */}
      <div className="grid grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">
              {t("costManagement.totalApps")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{data?.totalApplications ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">
              {t("costManagement.totalAppCost")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">
              {money(data?.totalApplicationCost ?? 0, "EUR")}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">
              {t("costManagement.totalComponents")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">{data?.totalComponents ?? 0}</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-muted-foreground">
              {t("costManagement.totalComponentCost")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold">
              {money(data?.totalComponentCost ?? 0, "EUR")}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* [OP-410] Treemaps and detail tables (were a "D3.js treemaps would
        render here" placeholder and two tables stuck on "loading"). */}
      <div className="grid grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>{t("costManagement.appCostByCategory")}</CardTitle>
          </CardHeader>
          <CardContent className="h-96">
            <CostTreemap
              groups={treemapApps}
              format={(v) => money(v, "EUR")}
              empty={t("costManagement.noCostData")}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("costManagement.infraCostByProvider")}</CardTitle>
          </CardHeader>
          <CardContent className="h-96">
            <CostTreemap
              groups={treemapInfra}
              format={(v) => money(v, "EUR")}
              empty={t("costManagement.noCostData")}
            />
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {(
          [
            ["appCostTable", treemapApps],
            ["componentCostTable", treemapInfra],
          ] as const
        ).map(([title, groups]) => {
          const rows = groups
            .flatMap((g) => g.children.map((c) => ({ ...c, group: g.name })))
            .sort((a, b) => b.value - a.value);
          return (
            <Card key={title}>
              <CardHeader>
                <CardTitle>{t(`costManagement.${title}`)}</CardTitle>
              </CardHeader>
              <CardContent className="max-h-96 overflow-y-auto">
                {rows.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    {t("costManagement.noCostData")}
                  </p>
                ) : (
                  <table className="w-full text-sm">
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className="border-b last:border-0">
                          <td className="py-1.5 pr-3">{r.name}</td>
                          <td className="py-1.5 pr-3 text-muted-foreground">
                            {r.group}
                          </td>
                          <td className="py-1.5 text-right tabular-nums">
                            {money(r.value, "EUR")}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </DashboardFrame>
  );
}

export default function CostManagementDashboardPage() {
  return (
    <ModuleGate moduleKey="eam">
      <CostManagementContent />
    </ModuleGate>
  );
}
