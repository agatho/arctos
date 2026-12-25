"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { TestTube } from "lucide-react";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { ControlTestExecution } from "@grc/shared";
import { ModuleGate } from "@/components/module/module-gate";

const STATUS_COLORS: Record<string, string> = {
  pending: "bg-yellow-100 text-yellow-900",
  running: "bg-blue-100 text-blue-900",
  passed: "bg-green-100 text-green-900",
  failed: "bg-red-100 text-red-900",
  error: "bg-red-100 text-red-900",
  cancelled: "bg-gray-100 text-gray-500",
};

function ControlTestExecutionsPageContent() {
  const t = useTranslations("controlTesting");
  const label = useEnumLabel();
  // [OP-245 · Gestalt A] Fetch on mount via `@tanstack/react-query`.
  // [OP-529] A failed load is an error state, not an empty list.
  const {
    data: executions = [],
    isPending: loading,
    isError,
  } = useQuery<ControlTestExecution[]>({
    queryKey: ["control-testing", "executions"],
    queryFn: async () => {
      const res = await fetch("/api/v1/control-testing/executions?limit=50");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as ControlTestExecution[];
    },
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">{t("executions.title")}</h1>
      {isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("executions.loadFailed")}
        </p>
      )}
      {!isError && executions.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <TestTube className="h-12 w-12 text-muted-foreground/40 mb-4" />
            <h2 className="text-lg font-semibold mb-1">
              {t("executions.emptyTitle")}
            </h2>
            <p className="text-sm text-muted-foreground max-w-md mb-6">
              {t("executions.emptyDescription")}
            </p>
            <Button variant="outline" asChild>
              <Link href="/control-testing/scripts">
                {t("executions.toScripts")}
              </Link>
            </Button>
          </CardContent>
        </Card>
      )}
      {executions.length > 0 && (
        <Card>
          <CardContent className="p-0">
            <div className="divide-y">
              {executions.map((exec) => (
                <div key={exec.id} className="p-4 hover:bg-muted/50">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <TestTube className="h-4 w-4 text-muted-foreground" />
                      <div>
                        <p className="font-medium text-sm">
                          {exec.id.substring(0, 8)}
                        </p>
                        <div className="text-xs text-muted-foreground mt-1">
                          {enumLabel(t, "triggeredBy", exec.triggeredBy)}{" "}
                          {exec.durationMs ? `- ${exec.durationMs}ms` : ""} -{" "}
                          {exec.findingsGenerated} {t("executions.findings")}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {exec.result && (
                        <Badge variant="outline">
                          {label("result", exec.result)}
                        </Badge>
                      )}
                      <Badge className={STATUS_COLORS[exec.status] ?? ""}>
                        {label("status", exec.status)}
                      </Badge>
                    </div>
                  </div>
                  {exec.summary && (
                    <p className="text-sm text-muted-foreground mt-2 ml-7">
                      {exec.summary}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function ControlTestExecutionsPage() {
  return (
    <ModuleGate moduleKey="ics">
      <ControlTestExecutionsPageContent />
    </ModuleGate>
  );
}
