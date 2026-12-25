"use client";

// [OP-371] Was a placeholder: a 100 ms fake load and one card with "--".
// Lists the vendor scorecards and computes them from the vendors' records
// (POST /api/v1/tprm/scorecards). Dimensions without data are shown as not
// measured rather than as a score.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowDown, ArrowUp, Loader2, RefreshCcw } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";

interface Scorecard {
  id: string;
  vendorId: string;
  vendorName: string;
  overallScore: number;
  tier: string;
  dimensionScores: Record<string, number>;
  computedAt: string;
  previousScore: number | null;
}

const DIMENSIONS = [
  "due_diligence",
  "sla_compliance",
  "incident_history",
  "financial_stability",
  "esg_rating",
  "contract_compliance",
  "security_posture",
] as const;

const TIER_STYLE: Record<string, string> = {
  strategic: "bg-green-100 text-green-800 border-green-200",
  preferred: "bg-blue-100 text-blue-800 border-blue-200",
  approved: "bg-gray-100 text-gray-800 border-gray-200",
  under_review: "bg-yellow-100 text-yellow-800 border-yellow-200",
  exit_candidate: "bg-red-100 text-red-800 border-red-200",
};

export default function Page() {
  return (
    <ModuleGate moduleKey="tprm">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("tprmAdvanced");
  const { formatDate } = useDateFormat();
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState<string | null>(null);

  const { data, isPending, isError, refetch } = useQuery<Scorecard[]>({
    queryKey: ["tprm", "scorecards"],
    queryFn: async () => {
      const res = await fetch("/api/v1/tprm/scorecards?limit=100");
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      return (json.data ?? []) as Scorecard[];
    },
  });

  async function compute() {
    setRunning(true);
    setRunError(null);
    try {
      const res = await fetch("/api/v1/tprm/scorecards", { method: "POST" });
      if (!res.ok) {
        setRunError(t("scorecards.computeFailed"));
        return;
      }
      await refetch();
    } finally {
      setRunning(false);
    }
  }

  if (isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const rows = data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold">{t("scorecards.title")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("scorecards.description")}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={compute}
          disabled={running}
        >
          <RefreshCcw size={14} className={running ? "animate-spin" : ""} />
          {t("scorecards.recompute")}
        </Button>
      </div>

      {runError && (
        <p role="alert" className="text-sm text-red-700">
          {runError}
        </p>
      )}
      {isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("scorecards.loadFailed")}
        </p>
      )}

      {rows.length === 0 ? (
        <Card>
          <CardContent className="py-8 text-sm text-muted-foreground">
            {t("scorecards.empty")}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rows.map((sc) => {
            const delta =
              sc.previousScore === null
                ? null
                : sc.overallScore - sc.previousScore;
            return (
              <Card key={sc.id}>
                <CardHeader className="flex flex-row items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{sc.vendorName}</CardTitle>
                    <p className="text-xs text-muted-foreground">
                      {t("scorecards.computedAt", {
                        date: formatDate(sc.computedAt),
                      })}
                    </p>
                  </div>
                  <Badge
                    variant="outline"
                    className={TIER_STYLE[sc.tier] ?? ""}
                  >
                    {t(`scorecards.tier.${sc.tier}`)}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-baseline gap-2">
                    <span className="text-3xl font-bold tabular-nums">
                      {sc.overallScore}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {t("scorecards.overallScore")}
                    </span>
                    {delta !== null && delta !== 0 && (
                      <span
                        className={`flex items-center text-xs ${delta > 0 ? "text-green-700" : "text-red-700"}`}
                      >
                        {delta > 0 ? (
                          <ArrowUp size={12} aria-hidden />
                        ) : (
                          <ArrowDown size={12} aria-hidden />
                        )}
                        {Math.abs(delta)}
                      </span>
                    )}
                  </div>
                  <ul className="space-y-1.5">
                    {DIMENSIONS.map((dim) => {
                      const score = sc.dimensionScores[dim];
                      return (
                        <li
                          key={dim}
                          className="grid grid-cols-[1fr_8rem_2.5rem] items-center gap-2 text-sm"
                        >
                          <span>{t(`scorecards.dimensions.${dim}`)}</span>
                          {score === undefined ? (
                            <span className="col-span-2 text-xs text-muted-foreground">
                              {t("scorecards.notMeasured")}
                            </span>
                          ) : (
                            <>
                              <div className="h-2 rounded bg-muted">
                                <div
                                  className="h-2 rounded bg-primary"
                                  style={{ width: `${score}%` }}
                                />
                              </div>
                              <span className="text-right tabular-nums">
                                {score}
                              </span>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
