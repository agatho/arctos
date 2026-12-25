"use client";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Brain, Eye, FileWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { AiActDashboard } from "@grc/shared";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { ModuleGate } from "@/components/module/module-gate";

function AiActDashboardPageContent() {
  const t = useTranslations("aiAct");
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response leaves the spinner
  // in place as before (`data` stays null).
  const { data = null, isPending: loading } = useQuery<AiActDashboard | null>({
    queryKey: ["ai-act", "dashboard"],
    queryFn: async () => {
      const res = await fetch("/api/v1/ai-act/dashboard");
      if (!res.ok) return null;
      return (await res.json()).data as AiActDashboard;
    },
  });
  if (loading || !data)
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );

  return (
    <div className="space-y-6">
      <ModuleTabNav />
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-muted-foreground">{t("description")}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/ai-act/systems">
            <Button variant="outline">
              <Brain className="h-4 w-4 mr-2" />
              {t("systems")}
            </Button>
          </Link>
          <Link href="/ai-act/oversight-logs">
            <Button variant="outline">
              <Eye className="h-4 w-4 mr-2" />
              {t("oversight")}
            </Button>
          </Link>
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">{t("totalSystems")}</p>
            <p className="text-2xl font-bold">{data.totalSystems}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("highRiskSystems")}
            </p>
            <p className="text-2xl font-bold text-orange-600">
              {data.highRiskSystems}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("unacceptableSystems")}
            </p>
            <p className="text-2xl font-bold text-red-600">
              {data.unacceptableSystems}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("pendingAssessments")}
            </p>
            <p className="text-2xl font-bold text-yellow-600">
              {data.pendingAssessments}
            </p>
          </CardContent>
        </Card>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("oversightLogs30d")}
            </p>
            <p className="text-2xl font-bold">{data.oversightLogs30d}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("transparencyEntries")}
            </p>
            <p className="text-2xl font-bold">{data.transparencyEntries}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">{t("friasPending")}</p>
            <p className="text-2xl font-bold text-yellow-600">
              {data.friasPending}
            </p>
          </CardContent>
        </Card>
        {/* Art. 18-19: documentation due */}
        <Card
          className={
            data.documentationDue > 0
              ? "border-orange-400 bg-orange-50 dark:bg-orange-950/20"
              : ""
          }
        >
          <CardContent className="p-4">
            <div className="flex items-center gap-2">
              {data.documentationDue > 0 && (
                <FileWarning className="h-4 w-4 text-orange-600" />
              )}
              <p className="text-sm text-muted-foreground">
                {t("documentationDue")}
              </p>
            </div>
            <p
              className={`text-2xl font-bold ${data.documentationDue > 0 ? "text-orange-600" : ""}`}
            >
              {data.documentationDue}
            </p>
            {data.documentationDue > 0 && (
              <p className="text-xs text-orange-600 mt-1">
                {t("documentationDueDesc")}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function AiActDashboardPage() {
  return (
    <ModuleGate moduleKey="isms">
      <AiActDashboardPageContent />
    </ModuleGate>
  );
}
