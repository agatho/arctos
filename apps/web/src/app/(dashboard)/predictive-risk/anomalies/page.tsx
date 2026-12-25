"use client";

// [OP-529] With no anomalies the page showed only its heading, a failed load
// looked the same, and the status buttons ignored the response. It now has
// an empty state and an error state, checks the PATCH response, and offers
// the status actions only to the roles the route admits.

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { AlertTriangle, Check, Eye } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { RiskAnomalyDetection } from "@grc/shared";
import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useDateFormat } from "@/lib/format-date";

/** Mirrors `withAuth(...)` of PATCH /api/v1/predictive-risk/anomalies/[id]. */
const UPDATE_ROLES = ["admin", "risk_manager"] as const;

const SEVERITY_COLORS: Record<string, string> = {
  critical: "bg-red-100 text-red-900",
  high: "bg-orange-100 text-orange-900",
  medium: "bg-yellow-100 text-yellow-900",
  low: "bg-blue-100 text-blue-900",
};

const STATUS_COLORS: Record<string, string> = {
  new: "bg-blue-100 text-blue-900",
  investigating: "bg-yellow-100 text-yellow-900",
  resolved: "bg-green-100 text-green-900",
  false_positive: "bg-gray-100 text-gray-500",
};

function AnomaliesContent() {
  const t = useTranslations("predictiveRisk");
  const label = useEnumLabel();
  const apiErrorMessage = useApiErrorMessage();
  const { formatNumber } = useDateFormat();
  const canUpdate = useHasOrgRole(UPDATE_ROLES);
  const {
    data: anomalies = [],
    isPending,
    isError,
    refetch,
  } = useQuery<RiskAnomalyDetection[]>({
    queryKey: ["predictive-risk", "anomalies"],
    queryFn: async () => {
      const res = await fetch("/api/v1/predictive-risk/anomalies?limit=50");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as RiskAnomalyDetection[];
    },
  });

  const updateStatus = async (id: string, status: string) => {
    const res = await fetch(`/api/v1/predictive-risk/anomalies/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      toast.error(
        apiErrorMessage(
          await apiErrorFromResponse(res),
          t("anomalies.updateFailed"),
        ),
      );
      return;
    }
    await refetch();
  };

  return (
    <div className="space-y-6">
      <ModuleTabNav />
      <h1 className="text-2xl font-bold">{t("anomalies.title")}</h1>
      {isPending ? (
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
        </div>
      ) : isError ? (
        <p role="alert" className="text-sm text-red-700">
          {t("anomalies.loadFailed")}
        </p>
      ) : anomalies.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <AlertTriangle className="h-12 w-12 text-muted-foreground/40 mb-4" />
            <h2 className="text-lg font-semibold mb-1">
              {t("anomalies.emptyTitle")}
            </h2>
            <p className="text-sm text-muted-foreground max-w-md">
              {t("anomalies.emptyDescription")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {anomalies.map((anomaly) => (
            <Card key={anomaly.id}>
              <CardContent className="p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <AlertTriangle className="h-5 w-5 text-muted-foreground" />
                    <div>
                      <p className="font-medium">{anomaly.metricName}</p>
                      <p className="text-sm text-muted-foreground">
                        {anomaly.description}
                      </p>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
                        <span>{label("entityType", anomaly.entityType)}</span>
                        <span>
                          {enumLabel(t, "anomalyTypes", anomaly.anomalyType)}
                        </span>
                        {anomaly.deviationPercent && (
                          <span>
                            {formatNumber(
                              Number(anomaly.deviationPercent) / 100,
                              { style: "percent", maximumFractionDigits: 1 },
                            )}{" "}
                            {t("anomalies.deviation")}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge className={SEVERITY_COLORS[anomaly.severity] ?? ""}>
                      {label("severity", anomaly.severity)}
                    </Badge>
                    <Badge className={STATUS_COLORS[anomaly.status] ?? ""}>
                      {enumLabel(t, "anomalyStatus", anomaly.status)}
                    </Badge>
                    {canUpdate && anomaly.status === "new" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          updateStatus(anomaly.id, "investigating")
                        }
                      >
                        <Eye className="h-3 w-3 mr-1" />
                        {t("anomalies.investigate")}
                      </Button>
                    )}
                    {canUpdate && anomaly.status === "investigating" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => updateStatus(anomaly.id, "resolved")}
                      >
                        <Check className="h-3 w-3 mr-1" />
                        {t("anomalies.resolve")}
                      </Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

export default function AnomaliesPage() {
  return (
    <ModuleGate moduleKey="erm">
      <AnomaliesContent />
    </ModuleGate>
  );
}
