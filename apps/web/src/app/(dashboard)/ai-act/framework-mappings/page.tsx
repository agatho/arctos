"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { AiFrameworkMappingEntry } from "@grc/shared";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";

const STATUS_COLORS: Record<string, string> = {
  implemented: "bg-green-100 text-green-900",
  in_progress: "bg-yellow-100 text-yellow-900",
  not_started: "bg-gray-100 text-gray-700",
  not_applicable: "bg-blue-100 text-blue-900",
};

function AiFrameworkMappingsPageContent() {
  const t = useTranslations("aiAct");
  const label = useEnumLabel();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list as
  // before.
  const { data: rows = [], isPending: loading } = useQuery<
    AiFrameworkMappingEntry[]
  >({
    queryKey: ["ai-act", "framework-mappings"],
    queryFn: async () => {
      const res = await fetch("/api/v1/ai-act/framework-mappings?limit=100");
      if (!res.ok) return [];
      return (await res.json()).data as AiFrameworkMappingEntry[];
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
        <h1 className="text-2xl font-bold">{t("nav.frameworkMappings")}</h1>
        <Button>
          <Plus className="h-4 w-4 mr-2" />
          {t("mappingList.create")}
        </Button>
      </div>
      <div className="space-y-2">
        {rows.map((m) => (
          <Card key={m.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium">
                  {m.controlRef} - {m.controlTitle}
                </p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(t, "values.framework", m.framework)}{" "}
                  {m.aiActArticle
                    ? `| ${t("mappingList.articleRef", { article: m.aiActArticle })}`
                    : ""}
                </p>
              </div>
              <Badge className={STATUS_COLORS[m.implementationStatus] ?? ""}>
                {label("status", m.implementationStatus)}
              </Badge>
            </CardContent>
          </Card>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("mappingList.empty")}
          </p>
        )}
      </div>
    </div>
  );
}

export default function AiFrameworkMappingsPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <AiFrameworkMappingsPageContent />
    </ModuleGate>
  );
}
