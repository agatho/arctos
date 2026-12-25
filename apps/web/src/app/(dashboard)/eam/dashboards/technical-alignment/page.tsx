"use client";

// [OP-390] Showed a fixed "visualization renders here" text and never called
// its route.

import { useTranslations } from "next-intl";
import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DashboardFrame,
  Kpi,
  SimpleTable,
  useEamDashboard,
} from "@/components/eam/dashboard-parts";

interface TechnicalAlignment {
  standardPct: number | null;
  standardCount: number;
  nonStandardCount: number;
  nonStandardTechnologies: Array<{
    technologyId: string;
    technologyName: string;
    ring: string;
    applicationCount: number;
    recommendedAction: string;
  }>;
}

function EamTechnicalAlignmentContent() {
  const t = useTranslations("eamDashboards.technicalAlignment");
  const q = useEamDashboard<TechnicalAlignment>("technical-alignment");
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
            <Kpi label={t("standardPct")} value={d.standardPct} suffix=" %" />
            <Kpi label={t("standardCount")} value={d.standardCount} />
            <Kpi label={t("nonStandardCount")} value={d.nonStandardCount} />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>{t("nonStandard")}</CardTitle>
            </CardHeader>
            <CardContent>
              <SimpleTable
                head={[
                  t("technology"),
                  t("ring"),
                  t("applications"),
                  t("action"),
                ]}
                empty={t("empty")}
                rows={d.nonStandardTechnologies.map((tech) => ({
                  key: tech.technologyId,
                  cells: [
                    tech.technologyName,
                    t(`rings.${tech.ring}`),
                    tech.applicationCount,
                    t(`actions.${tech.recommendedAction}`),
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
export default function EamTechnicalAlignmentPage() {
  return (
    <ModuleGate moduleKey="eam">
      <EamTechnicalAlignmentContent />
    </ModuleGate>
  );
}
