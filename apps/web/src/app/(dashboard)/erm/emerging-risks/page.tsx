"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, TrendingUp, TrendingDown, Minus } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { CreateEmergingRiskButton } from "@/components/risk/create-emerging-risk-dialog";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import type { EmergingRisk } from "@grc/shared";

export default function EmergingRisksPage() {
  return (
    <ModuleGate moduleKey="erm">
      <EmergingRisksInner />
    </ModuleGate>
  );
}

function EmergingRisksInner() {
  const t = useTranslations("ermAdvanced");
  const riskT = useTranslations("risk");
  const label = useEnumLabel();
  const [risks, setRisks] = useState<EmergingRisk[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch("/api/v1/erm/emerging-risks?limit=50");
      if (res.ok) {
        const json = await res.json();
        setRisks(json.data ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const trendIcon = (trend: string) => {
    if (trend === "increasing")
      return <TrendingUp className="h-4 w-4 text-red-500" />;
    if (trend === "decreasing")
      return <TrendingDown className="h-4 w-4 text-green-500" />;
    return <Minus className="h-4 w-4 text-yellow-500" />;
  };

  const statusColor = (status: string) => {
    if (status === "monitoring") return "outline";
    if (status === "escalating") return "secondary";
    if (status === "materializing") return "destructive";
    return "default";
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("emergingRisks")}</h1>
          <p className="text-muted-foreground">
            {t("emergingRisksDescription")}
          </p>
        </div>
        {/* [OP-517] Opens the create dialog and reloads the radar. */}
        <CreateEmergingRiskButton onCreated={() => void fetchData()} />
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {risks.map((risk) => (
            <Card key={risk.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <Badge variant={statusColor(risk.status)}>
                    {enumLabel(t, "emergingStatus", risk.status)}
                  </Badge>
                  {trendIcon(risk.probabilityTrend)}
                </div>
                <CardTitle className="text-base">{risk.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-1 text-sm text-muted-foreground">
                  <div>
                    {t("category")}:{" "}
                    {enumLabel(riskT, "category", risk.category)}
                  </div>
                  <div>
                    {t("timeHorizon")}:{" "}
                    {enumLabel(t, "timeHorizons", risk.timeHorizon)}
                  </div>
                  <div>
                    {t("potentialImpact")}:{" "}
                    <Badge variant="outline">
                      {label("severity", risk.potentialImpact)}
                    </Badge>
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
