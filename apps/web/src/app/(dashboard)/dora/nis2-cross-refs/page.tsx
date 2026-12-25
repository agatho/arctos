"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { DoraNis2CrossRef } from "@grc/shared";
import { ModuleGate } from "@/components/module/module-gate";

const COMP_COLORS: Record<string, string> = {
  compliant: "bg-green-100 text-green-900",
  partially_compliant: "bg-yellow-100 text-yellow-900",
  non_compliant: "bg-red-100 text-red-900",
  not_assessed: "bg-gray-100 text-gray-700",
};

function DoraNis2CrossRefsPageContent() {
  const t = useTranslations("dora");
  const label = useEnumLabel();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const { data: rows = [], isPending: loading } = useQuery<DoraNis2CrossRef[]>({
    queryKey: ["dora", "nis2-cross-refs"],
    queryFn: async () => {
      const res = await fetch("/api/v1/dora/nis2-cross-refs?limit=100");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as DoraNis2CrossRef[];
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
        <h1 className="text-2xl font-bold">{t("nav.nis2CrossRef")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("addCrossRef")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((ref) => (
          <Card key={ref.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  DORA {ref.doraArticle}{" "}
                  {ref.nis2Article ? `/ NIS2 ${ref.nis2Article}` : ""}
                </p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(t, "values.overlapType", ref.overlapType)}
                </p>
              </div>
              <Badge className={COMP_COLORS[ref.complianceStatus] ?? ""}>
                {label("status", ref.complianceStatus)}
              </Badge>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("noCrossRefs")}
          </p>
        )}
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function DoraNis2CrossRefsPage() {
  return (
    <ModuleGate moduleKey="erm">
      <DoraNis2CrossRefsPageContent />
    </ModuleGate>
  );
}
