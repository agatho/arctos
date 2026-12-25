"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { AiConformityAssessment } from "@grc/shared";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";

const RESULT_COLORS: Record<string, string> = {
  pass: "bg-green-100 text-green-900",
  fail: "bg-red-100 text-red-900",
  conditional: "bg-yellow-100 text-yellow-900",
  pending: "bg-gray-100 text-gray-700",
};

function AiConformityAssessmentsPageContent() {
  const t = useTranslations("aiAct");
  const label = useEnumLabel();
  const { formatDate } = useDateFormat();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list as
  // before.
  const { data: rows = [], isPending: loading } = useQuery<
    AiConformityAssessment[]
  >({
    queryKey: ["ai-act", "conformity-assessments"],
    queryFn: async () => {
      const res = await fetch("/api/v1/ai-act/conformity-assessments?limit=50");
      if (!res.ok) return [];
      return (await res.json()).data as AiConformityAssessment[];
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
        <h1 className="text-2xl font-bold">{t("nav.conformityAssessments")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("conformityList.create")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((a) => (
          <Card key={a.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {a.assessmentCode} -{" "}
                  {enumLabel(t, "values.assessmentType", a.assessmentType)}
                </p>
                <p className="text-sm text-muted-foreground">
                  {a.assessorName ?? t("conformityList.selfAssessed")} |{" "}
                  {a.validUntil
                    ? t("conformityList.validUntil", {
                        value: formatDate(a.validUntil),
                      })
                    : ""}
                </p>
              </div>
              <div className="flex gap-2">
                {a.overallResult && (
                  <Badge className={RESULT_COLORS[a.overallResult] ?? ""}>
                    {enumLabel(t, "values.overallResult", a.overallResult)}
                  </Badge>
                )}
                <Badge variant="outline">{label("status", a.status)}</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("conformityList.empty")}
          </p>
        )}
      </div>
    </div>
  );
}

export default function AiConformityAssessmentsPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <AiConformityAssessmentsPageContent />
    </ModuleGate>
  );
}
