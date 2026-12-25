"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useDateFormat } from "@/lib/format-date";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { DoraTlptPlan } from "@grc/shared";
import { ModuleGate } from "@/components/module/module-gate";

function DoraTlptPlansPageContent() {
  const t = useTranslations("dora");
  const label = useEnumLabel();
  const { formatDay } = useDateFormat();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const { data: rows = [], isPending: loading } = useQuery<DoraTlptPlan[]>({
    queryKey: ["dora", "tlpt-plans"],
    queryFn: async () => {
      const res = await fetch("/api/v1/dora/tlpt-plans?limit=50");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as DoraTlptPlan[];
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
        <h1 className="text-2xl font-bold">{t("nav.tlptPlans")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("addTlptPlan")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((plan) => (
          <Card key={plan.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {plan.planCode} - {plan.title}
                </p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(t, "values.testType", plan.testType)} |{" "}
                  {plan.plannedStartDate
                    ? formatDay(plan.plannedStartDate)
                    : t("tlptPlanList.startToBeDetermined")}
                </p>
              </div>
              <Badge variant="outline">{label("status", plan.status)}</Badge>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("noTlptPlans")}
          </p>
        )}
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function DoraTlptPlansPage() {
  return (
    <ModuleGate moduleKey="erm">
      <DoraTlptPlansPageContent />
    </ModuleGate>
  );
}
