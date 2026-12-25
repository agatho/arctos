"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { TaxIcfrControl } from "@grc/shared";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { ModuleGate } from "@/components/module/module-gate";

const RESULT_COLORS: Record<string, string> = {
  effective: "bg-green-100 text-green-900",
  partially_effective: "bg-yellow-100 text-yellow-900",
  not_effective: "bg-red-100 text-red-900",
  not_tested: "bg-gray-100 text-gray-700",
};

function TaxIcfrControlsPageContent() {
  const t = useTranslations("taxCms");
  const label = useEnumLabel();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const { data: rows = [], isPending: loading } = useQuery<TaxIcfrControl[]>({
    queryKey: ["tax-cms", "icfr-controls"],
    queryFn: async () => {
      const res = await fetch("/api/v1/tax-cms/icfr-controls?limit=50");
      if (!res.ok) return [];
      return (await res.json()).data as TaxIcfrControl[];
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
        <h1 className="text-2xl font-bold">{t("nav.icfrControls")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("page.addControl")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((ctrl) => (
          <Card key={ctrl.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {ctrl.controlCode} - {ctrl.title}
                </p>
                <p className="text-sm text-muted-foreground">
                  {ctrl.processArea} |{" "}
                  {enumLabel(t, "controlTypes", ctrl.controlType)} |{" "}
                  {label("frequency", ctrl.frequency)}{" "}
                  {ctrl.keyControl ? `| ${t("page.keyControl")}` : ""}
                </p>
              </div>
              <div className="flex gap-2">
                {ctrl.lastTestResult && (
                  <Badge className={RESULT_COLORS[ctrl.lastTestResult] ?? ""}>
                    {label("result", ctrl.lastTestResult)}
                  </Badge>
                )}
                <Badge variant="outline">
                  {enumLabel(t, "automationLevels", ctrl.automationLevel)}
                </Badge>
              </div>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("page.emptyIcfr")}
          </p>
        )}
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function TaxIcfrControlsPage() {
  return (
    <ModuleGate moduleKey="ics">
      <TaxIcfrControlsPageContent />
    </ModuleGate>
  );
}
