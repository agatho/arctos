"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import type { AiSystem } from "@grc/shared";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";
import { CreateAiSystemButton } from "@/components/ai-act/create-ai-system-dialog";

const RISK_COLORS: Record<string, string> = {
  unacceptable: "bg-red-100 text-red-900",
  high: "bg-orange-100 text-orange-900",
  limited: "bg-yellow-100 text-yellow-900",
  minimal: "bg-green-100 text-green-900",
};

function AiSystemsPageContent() {
  const t = useTranslations("aiAct");
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list as
  // before.
  const {
    data: rows = [],
    isPending: loading,
    refetch,
  } = useQuery<AiSystem[]>({
    queryKey: ["ai-act", "systems"],
    queryFn: async () => {
      const res = await fetch("/api/v1/ai-act/systems?limit=50");
      if (!res.ok) return [];
      return (await res.json()).data as AiSystem[];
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
        <h1 className="text-2xl font-bold">{t("systemInventory")}</h1>
        <CreateAiSystemButton onCreated={() => void refetch()} />
      </div>
      <div className="space-y-2">
        {rows.map((sys) => (
          <Link key={sys.id} href={`/ai-act/systems/${sys.id}`}>
            <Card className="hover:border-primary/50 transition-colors cursor-pointer">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-medium">
                    {sys.systemCode} - {sys.name}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {enumLabel(t, "systemDetail.technique", sys.aiTechnique)} |{" "}
                    {enumLabel(
                      t,
                      "systemDetail.roleOption",
                      sys.providerOrDeployer,
                    )}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Badge className={RISK_COLORS[sys.riskClassification] ?? ""}>
                    {enumLabel(t, "riskClassification", sys.riskClassification)}
                  </Badge>
                  <Badge variant="outline">
                    {enumLabel(t, "systemDetail.systemStatus", sys.status)}
                  </Badge>
                </div>
              </CardContent>
            </Card>
          </Link>
        ))}
        {rows.length === 0 && (
          <p className="text-muted-foreground text-center py-8">
            {t("noSystems")}
          </p>
        )}
      </div>
    </div>
  );
}

export default function AiSystemsPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <AiSystemsPageContent />
    </ModuleGate>
  );
}
