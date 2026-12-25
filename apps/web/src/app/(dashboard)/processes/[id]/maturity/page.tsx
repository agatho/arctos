"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `processGrc.maturityPage` now.

// BPM Overhaul Phase 8: Maturity Breakdown page (CMMI-style).

import { useCallback, useState } from "react";
import { useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Loader2, ArrowLeft, RefreshCw, Award } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

interface DimensionScore {
  dimension: string;
  level: number;
  basis: string;
  // [OP-497] The figures behind `basis`; absent on rows written before.
  basisParams?: Record<string, number>;
}

interface MaturityResult {
  id: string;
  overall: number;
  overallLevel?: number;
  assessmentDate: string;
  dimensions: DimensionScore[];
}

// Index = maturity level (0..5); each entry is a key under `levels`.
const LEVEL_KEYS = [
  "none",
  "initial",
  "repeatable",
  "defined",
  "managed",
  "optimizing",
] as const;

function levelColor(level: number): string {
  if (level >= 5) return "bg-emerald-100 text-emerald-800";
  if (level >= 4) return "bg-blue-100 text-blue-800";
  if (level >= 3) return "bg-amber-100 text-amber-800";
  if (level >= 2) return "bg-orange-100 text-orange-800";
  return "bg-red-100 text-red-800";
}

const DIMENSIONS: readonly string[] = [
  "control_coverage",
  "control_effectiveness",
  "kpi_performance",
  "audit_health",
  "documentation_completeness",
];

function latestMaturityQueryKey(processId: string) {
  return ["processes", processId, "maturity-history", "latest"] as const;
}

export default function MaturityPage() {
  const t = useTranslations("processGrc.maturityPage");
  const apiErrorMessage = useApiErrorMessage();
  const params = useParams<{ id: string }>();
  const processId = params?.id ?? "";
  const { formatDate } = useDateFormat();
  const queryClient = useQueryClient();

  const [computing, setComputing] = useState(false);

  const levelLabel = useCallback(
    (level: number): string | undefined => {
      const key = LEVEL_KEYS[level];
      return key ? t(`levels.${key}`) : undefined;
    },
    [t],
  );

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `processes/[id]/ropa/page.tsx`). As before: without an entry (or on a
  // non-ok response) the result stays `null`.
  const { data: result = null, isPending: loading } =
    useQuery<MaturityResult | null>({
      queryKey: latestMaturityQueryKey(processId),
      enabled: processId !== "",
      queryFn: async () => {
        // History is in process_maturity_assessment. [OP-466] The latest
        // entry is served by `bpm/maturity?processId=`, as one object.
        const resp = await fetch(
          `/api/v1/bpm/maturity?processId=${encodeURIComponent(processId)}`,
        );
        if (!resp.ok) return null;
        const j = await resp.json();
        const latest = j.data ?? null;
        if (!latest) return null;
        return {
          id: latest.id,
          overall: latest.overallLevel,
          overallLevel: latest.overallLevel,
          assessmentDate: latest.assessmentDate,
          dimensions: latest.dimensionScores ?? [],
        };
      },
    });

  const compute = useCallback(async () => {
    setComputing(true);
    try {
      const resp = await fetch(
        `/api/v1/processes/${processId}/maturity/auto-compute`,
        { method: "POST" },
      );
      if (resp.ok) {
        const j = await resp.json();
        // The response of the calculation run is shown immediately, as
        // before — as an interim state in the query cache instead of in a separate field.
        queryClient.setQueryData<MaturityResult | null>(
          latestMaturityQueryKey(processId),
          {
            id: j.data.id,
            overall: j.data.overall,
            overallLevel: j.data.overall,
            assessmentDate:
              j.data.assessmentDate ?? new Date().toISOString().slice(0, 10),
            dimensions: j.data.dimensions ?? [],
          },
        );
        toast.success(
          t("computed", {
            level: j.data.overall,
            label: levelLabel(j.data.overall) ?? "",
          }),
        );
      } else {
        toast.error(
          apiErrorMessage(await apiErrorFromResponse(resp), t("computeFailed")),
        );
      }
    } finally {
      setComputing(false);
    }
  }, [processId, queryClient, t, levelLabel, apiErrorMessage]);

  return (
    <ModuleGate moduleKey="bpm">
      <div className="space-y-4 p-4">
        <Link
          href={`/processes/${processId}`}
          className="inline-flex items-center text-sm text-muted-foreground hover:underline"
        >
          <ArrowLeft className="mr-1 h-4 w-4" /> {t("back")}
        </Link>

        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Award className="h-6 w-6" /> {t("title")}
          </h1>
          <Button onClick={compute} disabled={computing}>
            {computing ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            {t("computeNow")}
          </Button>
        </div>

        {loading && <Loader2 className="mx-auto h-6 w-6 animate-spin" />}

        {!loading && !result && (
          <Card>
            <CardContent className="py-10 text-center text-sm text-muted-foreground">
              {t("empty")}
            </CardContent>
          </Card>
        )}

        {result && (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  {t("overallLevel")}
                  <Badge className={levelColor(result.overall)}>
                    {t("levelBadge", {
                      level: result.overall,
                      label: levelLabel(result.overall) ?? "?",
                    })}
                  </Badge>
                </CardTitle>
                <CardDescription>
                  {t("lastComputed", {
                    date: formatDate(result.assessmentDate),
                  })}
                </CardDescription>
              </CardHeader>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>{t("dimensions.title")}</CardTitle>
                <CardDescription>
                  {t("dimensions.description", { count: 5 })}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3">
                  {result.dimensions.map((d) => (
                    <li key={d.dimension} className="rounded border p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-medium">
                          {DIMENSIONS.includes(d.dimension)
                            ? t(`dimensionLabels.${d.dimension}`)
                            : d.dimension}
                        </span>
                        <Badge className={levelColor(d.level)}>
                          {t("levelShort", { level: d.level })}
                        </Badge>
                      </div>
                      <div className="mt-1 text-xs text-muted-foreground">
                        {d.basisParams && DIMENSIONS.includes(d.dimension)
                          ? t(`basis.${d.dimension}`, d.basisParams)
                          : d.basis}
                      </div>
                      <div className="mt-2 h-2 w-full overflow-hidden rounded bg-gray-100">
                        <div
                          className="h-full rounded bg-blue-500"
                          style={{ width: `${(d.level / 5) * 100}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          </>
        )}
      </div>
    </ModuleGate>
  );
}
