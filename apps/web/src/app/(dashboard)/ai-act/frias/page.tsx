"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEnumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { AiFria } from "@grc/shared";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";

const IMPACT_COLORS: Record<string, string> = {
  high: "bg-red-100 text-red-900",
  medium: "bg-orange-100 text-orange-900",
  low: "bg-yellow-100 text-yellow-900",
  negligible: "bg-green-100 text-green-900",
};

function AiFriasPageContent() {
  const t = useTranslations("aiAct");
  const label = useEnumLabel();
  const { formatDate } = useDateFormat();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list as
  // before.
  const { data: rows = [], isPending: loading } = useQuery<AiFria[]>({
    queryKey: ["ai-act", "frias"],
    queryFn: async () => {
      const res = await fetch("/api/v1/ai-act/frias?limit=50");
      if (!res.ok) return [];
      return (await res.json()).data as AiFria[];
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
        <h1 className="text-2xl font-bold">{t("nav.frias")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("friaList.create")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((fria) => (
          <Card key={fria.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">{fria.assessmentCode}</p>
                <p className="text-sm text-muted-foreground">
                  {fria.nextReviewDate
                    ? t("friaList.nextReview", {
                        value: formatDate(fria.nextReviewDate),
                      })
                    : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <Badge className={IMPACT_COLORS[fria.overallImpact] ?? ""}>
                  {t(`fria.impact.${fria.overallImpact}`)}
                </Badge>
                <Badge variant="outline">{label("status", fria.status)}</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("friaList.empty")}
          </p>
        )}
      </div>
    </div>
  );
}

export default function AiFriasPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <AiFriasPageContent />
    </ModuleGate>
  );
}
