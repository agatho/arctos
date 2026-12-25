"use client";

// [OP-390] Showed a fixed "visualization renders here" text and never called
// its route.

import { useTranslations } from "next-intl";
import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DashboardFrame,
  Kpi,
  SimpleTable,
  useEamDashboard,
} from "@/components/eam/dashboard-parts";

interface BusinessAlignment {
  capabilities: Array<{
    capabilityId: string;
    capabilityName: string;
    applicationCount: number;
    status: "full" | "partial" | "none";
  }>;
  coverageScorePct: number | null;
}

const STATUS_CLASS: Record<string, string> = {
  full: "bg-green-100 text-green-900",
  partial: "bg-amber-100 text-amber-900",
  none: "bg-red-100 text-red-900",
};

function EamBusinessAlignmentContent() {
  const t = useTranslations("eamDashboards.businessAlignment");
  const q = useEamDashboard<BusinessAlignment>("business-alignment");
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
            <Kpi
              label={t("coverageScore")}
              value={d.coverageScorePct}
              suffix=" %"
            />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{t("heatmap")}</CardTitle>
            </CardHeader>
            <CardContent>
              <SimpleTable
                head={[t("capability"), t("applications"), t("statusLabel")]}
                empty={t("empty")}
                rows={d.capabilities.map((cap) => ({
                  key: cap.capabilityId,
                  cells: [
                    cap.capabilityName,
                    cap.applicationCount,
                    <Badge
                      key="s"
                      variant="outline"
                      className={STATUS_CLASS[cap.status]}
                    >
                      {t(`status.${cap.status}`)}
                    </Badge>,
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
export default function EamBusinessAlignmentPage() {
  return (
    <ModuleGate moduleKey="eam">
      <EamBusinessAlignmentContent />
    </ModuleGate>
  );
}
