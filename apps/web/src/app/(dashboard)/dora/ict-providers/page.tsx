"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { DoraIctProvider } from "@grc/shared";
import { ModuleGate } from "@/components/module/module-gate";

const CRIT_COLORS: Record<string, string> = {
  critical: "bg-red-100 text-red-900",
  important: "bg-orange-100 text-orange-900",
  standard: "bg-blue-100 text-blue-900",
};

function DoraIctProvidersPageContent() {
  const t = useTranslations("dora");
  const label = useEnumLabel();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const { data: rows = [], isPending: loading } = useQuery<DoraIctProvider[]>({
    queryKey: ["dora", "ict-providers"],
    queryFn: async () => {
      const res = await fetch("/api/v1/dora/ict-providers?limit=50");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as DoraIctProvider[];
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
        <h1 className="text-2xl font-bold">{t("providerRegister")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("addProvider")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((prov) => (
          <Card key={prov.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {prov.providerCode} - {prov.name}
                </p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(t, "values.serviceType", prov.serviceType)} |{" "}
                  {prov.jurisdiction}
                </p>
              </div>
              <div className="flex gap-2">
                <Badge className={CRIT_COLORS[prov.criticality] ?? ""}>
                  {enumLabel(t, "values.providerCriticality", prov.criticality)}
                </Badge>
                <Badge variant="outline">
                  {label("status", prov.complianceStatus)}
                </Badge>
              </div>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("noProviders")}
          </p>
        )}
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function DoraIctProvidersPage() {
  return (
    <ModuleGate moduleKey="erm">
      <DoraIctProvidersPageContent />
    </ModuleGate>
  );
}
