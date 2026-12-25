"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { DoraIctIncident } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";
import { ModuleGate } from "@/components/module/module-gate";

const CLASS_COLORS: Record<string, string> = {
  major: "bg-red-100 text-red-900",
  significant: "bg-orange-100 text-orange-900",
  minor: "bg-yellow-100 text-yellow-900",
};

function DoraIctIncidentsPageContent() {
  const t = useTranslations("dora");
  const label = useEnumLabel();
  const { formatDate } = useDateFormat();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const { data: rows = [], isPending: loading } = useQuery<DoraIctIncident[]>({
    queryKey: ["dora", "ict-incidents"],
    queryFn: async () => {
      const res = await fetch("/api/v1/dora/ict-incidents?limit=50");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as DoraIctIncident[];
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
        <h1 className="text-2xl font-bold">{t("incidentRegister")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("reportIncident")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((inc) => (
          <Card key={inc.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {inc.incidentCode} - {inc.title}
                </p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(t, "values.incidentType", inc.incidentType)} |{" "}
                  {t("detected")}: {formatDate(inc.detectedAt)}
                </p>
              </div>
              <div className="flex gap-2">
                <Badge className={CLASS_COLORS[inc.classification] ?? ""}>
                  {enumLabel(
                    t,
                    "values.incidentClassification",
                    inc.classification,
                  )}
                </Badge>
                <Badge variant="outline">{label("status", inc.status)}</Badge>
              </div>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("noIncidents")}
          </p>
        )}
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function DoraIctIncidentsPage() {
  return (
    <ModuleGate moduleKey="erm">
      <DoraIctIncidentsPageContent />
    </ModuleGate>
  );
}
