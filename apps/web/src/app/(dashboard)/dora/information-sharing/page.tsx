"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { DoraInformationSharing } from "@grc/shared";
import { ModuleGate } from "@/components/module/module-gate";

function DoraInformationSharingPageContent() {
  const t = useTranslations("dora");
  const label = useEnumLabel();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const { data: rows = [], isPending: loading } = useQuery<
    DoraInformationSharing[]
  >({
    queryKey: ["dora", "information-sharing"],
    queryFn: async () => {
      const res = await fetch("/api/v1/dora/information-sharing?limit=50");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as DoraInformationSharing[];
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
        <h1 className="text-2xl font-bold">{t("nav.informationSharing")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("addSharing")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((item) => (
          <Card key={item.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">{item.title}</p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(t, "values.sharingType", item.sharingType)} |{" "}
                  {enumLabel(t, "values.tlp", item.classification)}
                </p>
              </div>
              <Badge variant="outline">{label("status", item.status)}</Badge>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("noRecentSharing")}
          </p>
        )}
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function DoraInformationSharingPage() {
  return (
    <ModuleGate moduleKey="erm">
      <DoraInformationSharingPageContent />
    </ModuleGate>
  );
}
