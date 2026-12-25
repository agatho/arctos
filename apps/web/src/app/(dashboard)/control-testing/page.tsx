"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import Link from "next/link";
import { TestTube, ListChecks } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ControlTestingDashboard } from "@grc/shared";
import { ModuleGate } from "@/components/module/module-gate";

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-900",
  running: "bg-blue-100 text-blue-900",
  passed: "bg-green-100 text-green-900",
  failed: "bg-red-100 text-red-900",
  error: "bg-red-100 text-red-900",
};

function ControlTestingDashboardPageContent() {
  const t = useTranslations("controlTesting");
  const label = useEnumLabel();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields `null` as
  // before.
  const { data = null, isPending: loading } =
    useQuery<ControlTestingDashboard | null>({
      queryKey: ["control-testing", "dashboard"],
      queryFn: async () => {
        const res = await fetch("/api/v1/control-testing/dashboard");
        if (!res.ok) return null;
        return ((await res.json()).data ??
          null) as ControlTestingDashboard | null;
      },
    });

  if (loading || !data) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-muted-foreground">{t("description")}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/control-testing/scripts">
            <Button variant="outline">
              <TestTube className="h-4 w-4 mr-2" />
              {t("scripts.title")}
            </Button>
          </Link>
          <Link href="/control-testing/checklists">
            <Button variant="outline">
              <ListChecks className="h-4 w-4 mr-2" />
              {t("checklists.title")}
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("activeScripts")}
            </p>
            <p className="text-2xl font-bold">{data.activeScripts}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">{t("passRate")}</p>
            <p className="text-2xl font-bold text-green-600">
              {data.passRate ?? 0}%
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">{t("failRate")}</p>
            <p className="text-2xl font-bold text-red-600">
              {data.failRate ?? 0}%
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("learningPatterns")}
            </p>
            <p className="text-2xl font-bold">{data.learningPatterns}</p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("recentExecutions")}</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            {data.recentExecutions.map((exec) => (
              <Link
                key={exec.id}
                href={`/control-testing/executions?id=${exec.id}`}
                className="block"
              >
                <div className="flex items-center justify-between p-3 border rounded hover:bg-muted/50">
                  <div className="flex items-center gap-3">
                    <TestTube className="h-4 w-4 text-muted-foreground" />
                    <div>
                      <p className="font-medium text-sm">
                        {t("execution")} {exec.id.substring(0, 8)}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {enumLabel(t, "triggeredBy", exec.triggeredBy)} -{" "}
                        {exec.durationMs
                          ? `${exec.durationMs}ms`
                          : t("inProgress")}
                      </p>
                    </div>
                  </div>
                  <Badge className={STATUS_COLORS[exec.status] ?? ""}>
                    {label("status", exec.status)}
                  </Badge>
                </div>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function ControlTestingDashboardPage() {
  return (
    <ModuleGate moduleKey="ics">
      <ControlTestingDashboardPageContent />
    </ModuleGate>
  );
}
