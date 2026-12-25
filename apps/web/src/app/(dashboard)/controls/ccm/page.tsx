"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { CcmConnectorsPanel } from "@/components/ics/ccm-connectors-panel";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorRetry } from "@/components/ui/error-retry";
import type { CCMDashboardData } from "@grc/shared";

const CCM_RESULTS = ["pass", "fail", "degraded", "error", "pending"];

export default function CCMDashboardPage() {
  return (
    <ModuleGate moduleKey="ics">
      <CCMDashboardInner />
    </ModuleGate>
  );
}

function CCMDashboardInner() {
  const t = useTranslations("icsAdvanced");
  // [OP-483] A failed load showed an empty dashboard; it is an error with a
  // retry now, and a connector run reloads the figures.
  const {
    data,
    isPending: loading,
    isError,
    refetch,
  } = useQuery<CCMDashboardData>({
    queryKey: ["ics", "ccm", "dashboard"],
    queryFn: async () => {
      const res = await fetch("/api/v1/ics/ccm/dashboard");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()) as { data: CCMDashboardData }).data;
    },
  });

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (isError) {
    return <ErrorRetry onRetry={() => void refetch()} />;
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("ccmDashboard")}</h1>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">{t("totalMonitored")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {data?.totalMonitored ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-green-600">
              {t("passing")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-green-600">
              {data?.passCount ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-yellow-600">
              {t("degraded")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-yellow-600">
              {data?.degradedCount ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-red-600">
              {t("failing")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-red-600">
              {data?.failCount ?? 0}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* [OP-472] Connector health and evidence freshness. */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">
              {t("ccmConnectorsActive")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {data?.connectors?.active ?? 0}
              <span className="text-sm font-normal text-muted-foreground">
                {" "}
                / {data?.connectors?.total ?? 0}
              </span>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-red-600">
              {t("ccmConnectorsFailing")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-600">
              {(data?.connectors?.failing ?? 0) +
                (data?.connectors?.overdue ?? 0)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-yellow-600">
              {t("ccmStaleEvidence")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-yellow-600">
              {data?.staleCount ?? 0}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("controlStatus")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {data?.controls && data.controls.length > 0 ? (
              data.controls.map((ctrl) => (
                <div
                  key={ctrl.controlId}
                  className="flex items-center justify-between py-2 border-b last:border-0"
                >
                  <span className="font-medium">{ctrl.controlTitle}</span>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        ctrl.latestResult === "pass"
                          ? "default"
                          : ctrl.latestResult === "degraded"
                            ? "secondary"
                            : ctrl.latestResult === "pending"
                              ? "outline"
                              : "destructive"
                      }
                    >
                      {CCM_RESULTS.includes(ctrl.latestResult)
                        ? t(`ccmResult.${ctrl.latestResult}`)
                        : ctrl.latestResult}
                    </Badge>
                    {ctrl.isStale && (
                      <Badge variant="outline">{t("ccmStale")}</Badge>
                    )}
                    {ctrl.latestResult !== "pending" && (
                      <span className="text-sm text-muted-foreground">
                        {ctrl.latestScore}/100
                      </span>
                    )}
                  </div>
                </div>
              ))
            ) : (
              <p className="text-muted-foreground">
                {t("noMonitoredControls")}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <CcmConnectorsPanel onCollected={() => void refetch()} />
    </div>
  );
}
