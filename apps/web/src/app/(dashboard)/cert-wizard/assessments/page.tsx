"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useDateFormat } from "@/lib/format-date";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { CertReadinessAssessment } from "@grc/shared";

export default function CertAssessmentsPage() {
  const t = useTranslations("certWizard");
  const { formatDay } = useDateFormat();
  const label = useEnumLabel();
  // [OP-245 · Gestalt A] Fetch on mount via `@tanstack/react-query` instead
  // of an effect plus mirrored loading/data state (pattern from wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list, as
  // before.
  const { data: rows = [], isPending: loading } = useQuery<
    CertReadinessAssessment[]
  >({
    queryKey: ["cert-wizard", "assessments"],
    queryFn: async () => {
      const res = await fetch("/api/v1/cert-wizard/assessments?limit=50");
      if (!res.ok) return [];
      return (await res.json()).data as CertReadinessAssessment[];
    },
  });
  if (loading)
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("nav.assessments")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("assessmentList.newAssessment")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((a) => (
          <Card key={a.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {a.assessmentCode} - {a.title}
                </p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(t, "frameworks", a.framework)}{" "}
                  {a.frameworkVersion ?? ""} |{" "}
                  {a.targetCertDate
                    ? formatDay(a.targetCertDate)
                    : t("assessmentList.noTargetDate")}
                </p>
              </div>
              <div className="flex gap-2 items-center">
                <div className="text-right">
                  <p className="text-lg font-bold">
                    {a.readinessScore
                      ? `${Number(a.readinessScore).toFixed(0)}%`
                      : t("assessmentList.notAvailable")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {a.implementedControls}/{a.totalControls}
                  </p>
                </div>
                <Badge variant="outline">{label("status", a.status)}</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("assessmentList.empty")}
          </p>
        )}
      </div>
    </div>
  );
}
