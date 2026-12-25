"use client";

import React from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Plus, Target, Loader2, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { ModuleGate } from "@/components/module/module-gate";
import { ErrorRetry } from "@/components/ui/error-retry";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";

interface MaturityModelRecord {
  id: string;
  moduleKey: string;
  currentLevel: string;
  targetLevel: string | null;
  targetDate: string | null;
  lastCalculatedAt: string | null;
}

const levelColors: Record<string, string> = {
  initial: "destructive",
  managed: "secondary",
  defined: "default",
  quantitatively_managed: "default",
  optimizing: "default",
};

/** Roles of `POST /api/v1/maturity/assessments`. */
const ASSESSMENT_CREATE_ROLES = ["admin", "risk_manager", "auditor"] as const;

export default function MaturityOverviewPage() {
  // [OP-520] `/maturity` routes are ISMS routes (module-guard.ts), like the
  // scorecard and assessment pages.
  return (
    <ModuleGate moduleKey="isms">
      <MaturityOverviewInner />
    </ModuleGate>
  );
}

function MaturityOverviewInner() {
  const { formatDate } = useDateFormat();
  const apiErrorMessage = useApiErrorMessage();
  const canCreate = useHasOrgRole(ASSESSMENT_CREATE_ROLES);
  const t = useTranslations("benchmarking");
  const label = useEnumLabel();
  const router = useRouter();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  // [OP-520] A failed load is an error state, not an empty grid.
  const {
    data: models = [],
    isPending: loading,
    error,
    refetch,
  } = useQuery<MaturityModelRecord[]>({
    queryKey: ["maturity", "models"],
    queryFn: async () => {
      const res = await fetch("/api/v1/maturity/models?limit=50");
      if (!res.ok) throw await apiErrorFromResponse(res);
      const json = await res.json();
      return (json.data ?? []) as MaturityModelRecord[];
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{t("maturityOverview")}</h1>
          <p className="text-muted-foreground">{t("maturityDescription")}</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            onClick={() => router.push("/maturity/scorecard")}
          >
            <Target className="mr-2 h-4 w-4" />
            {t("viewScorecard")}
          </Button>
          {/* [OP-520] `?new=1` opens the create dialog on the list page. */}
          {canCreate && (
            <Button onClick={() => router.push("/maturity/assessments?new=1")}>
              <Plus className="mr-2 h-4 w-4" />
              {t("newAssessment")}
            </Button>
          )}
        </div>
      </div>

      {error ? (
        <ErrorRetry
          className=""
          title={t("overview.loadFailed")}
          message={apiErrorMessage(error, t("overview.loadFailed"))}
          onRetry={() => void refetch()}
        />
      ) : loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {models.map((model) => (
            <Card
              key={model.id}
              className="cursor-pointer hover:border-primary transition-colors"
              onClick={() =>
                router.push(
                  `/maturity/assessments?moduleKey=${model.moduleKey}`,
                )
              }
            >
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base">
                    {enumLabel(t, "moduleKeys", model.moduleKey)}
                  </CardTitle>
                  <Badge
                    variant={
                      levelColors[model.currentLevel] as
                        "default" | "secondary" | "destructive" | "outline"
                    }
                  >
                    {label("maturity", model.currentLevel)}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-2">
                {model.targetLevel && (
                  <div className="flex items-center gap-2 text-sm">
                    <TrendingUp className="h-4 w-4 text-muted-foreground" />
                    <span className="text-muted-foreground">
                      {t("target")}:
                    </span>
                    <Badge variant="outline">
                      {label("maturity", model.targetLevel)}
                    </Badge>
                  </div>
                )}
                {model.lastCalculatedAt && (
                  <p className="text-xs text-muted-foreground">
                    {t("lastCalculated")}: {formatDate(model.lastCalculatedAt)}
                  </p>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
