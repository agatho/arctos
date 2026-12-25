"use client";

// [OP-421] Texts were hard-coded German (the default locale is English); they come from `bcmsAdvanced.readinessMonitorPage` now.

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import {
  Loader2,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Siren,
  RefreshCcw,
  ArrowLeft,
  FileText,
  FlaskConical,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ErrorRetry } from "@/components/ui/error-retry";
import { useDateFormat } from "@/lib/format-date";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";
import { ModuleGate } from "@/components/module/module-gate";

interface DoraState {
  earlyWarningAtIso: string;
  intermediateAtIso: string;
  finalAtIso: string;
  earlyWarningOverdue: boolean;
  intermediateOverdue: boolean;
  finalOverdue: boolean;
  nextDeadlineLabel: "early_warning" | "intermediate" | "final" | "none";
  hoursUntilNext: number | null;
}

interface ActiveCrisis {
  id: string;
  name: string;
  severity: string;
  activatedAtIso: string;
  frameworks?: string[];
  dora: DoraState;
}

interface BcpIssue {
  id: string;
  title: string;
  status: string;
  nextReviewDate: string | null;
  lastTestedDate: string | null;
  reviewOverdueDays: number | null;
  testAgeDays: number | null;
  reviewOverdue: boolean;
  untested: boolean;
  testStale: boolean;
}

interface MonitorResponse {
  summary: {
    activeCrisesCount: number;
    crisesWithOverdueDora: number;
    bcpTotal: number;
    bcpWithIssues: number;
    bcpReviewOverdue: number;
    bcpUntested: number;
    bcpTestStale: number;
    exerciseCoverageYtd: number;
    exerciseIsoGap: boolean;
    overallReady: boolean;
  };
  activeCrises: ActiveCrisis[];
  bcpIssues: BcpIssue[];
  exerciseCoverageYtd: number;
}

const KNOWN_DEADLINE_LABELS: string[] = [
  "early_warning",
  "intermediate",
  "final",
];

function DoraBadge({ crisis }: { crisis: ActiveCrisis }) {
  const t = useTranslations("bcmsAdvanced.readinessMonitorPage");
  const { dora } = crisis;
  if (dora.finalOverdue) {
    return (
      <Badge
        variant="outline"
        className="bg-red-200 text-red-900 border-red-500"
      >
        <Siren className="h-3 w-3 mr-1" />
        {t("dora.finalOverdue")}
      </Badge>
    );
  }
  if (dora.intermediateOverdue) {
    return (
      <Badge
        variant="outline"
        className="bg-red-100 text-red-800 border-red-300"
      >
        <AlertTriangle className="h-3 w-3 mr-1" />
        {t("dora.intermediateOverdue")}
      </Badge>
    );
  }
  if (dora.earlyWarningOverdue) {
    return (
      <Badge
        variant="outline"
        className="bg-amber-100 text-amber-800 border-amber-300"
      >
        <Clock className="h-3 w-3 mr-1" />
        {t("dora.earlyWarningPassed")}
      </Badge>
    );
  }
  return (
    <Badge
      variant="outline"
      className="bg-emerald-100 text-emerald-800 border-emerald-300"
    >
      <CheckCircle2 className="h-3 w-3 mr-1" />
      {t("dora.onTrack")}
    </Badge>
  );
}

function BcmsReadinessMonitorPageContent() {
  const t = useTranslations("bcmsAdvanced.readinessMonitorPage");
  const apiErrorMessage = useApiErrorMessage();
  const tBcms = useTranslations("bcms");
  const { formatDateTime, locale } = useDateFormat();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading, error and data state (pattern from
  // Wave 7b, `catalogs/objects/page.tsx`). A non-ok response throws
  // as before; the message comes from the query's error state.
  const {
    data = null,
    isPending,
    isFetching,
    error: queryError,
    refetch,
  } = useQuery<MonitorResponse>({
    queryKey: ["bcms", "readiness-monitor"],
    queryFn: async () => {
      const res = await fetch("/api/v1/bcms/readiness-monitor");
      if (!res.ok) throw await apiErrorFromResponse(res);
      const json = (await res.json()) as { data: MonitorResponse };
      return json.data;
    },
  });
  const error = queryError
    ? apiErrorMessage(queryError, t("errorFallback"))
    : null;
  // On a retry after an error the page previously showed the
  // spinner (the error was cleared before the fetch); `isFetching` covers that.
  const loading = isPending || (queryError !== null && isFetching);

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error) {
    // #WAVE27-FE: reusable ErrorRetry replaces the per-page copy of the
    // AlertTriangle + RefreshCcw pattern. The bcms-specific title is
    // preserved via the `title` prop; common.retry handles i18n.
    return (
      <ErrorRetry title={t("loadError")} message={error} onRetry={fetchData} />
    );
  }

  if (!data) return null;

  const s = data.summary;

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-start justify-between">
        <div>
          <Link
            href="/bcms"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary mb-2"
          >
            <ArrowLeft className="h-3 w-3" />
            {t("backToBcms")}
          </Link>
          <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground mt-1">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={fetchData} variant="outline" size="sm">
            <RefreshCcw className="h-4 w-4 mr-2" />
            {t("refresh")}
          </Button>
          <Button
            size="sm"
            onClick={() =>
              window.open(
                `/api/v1/bcms/readiness-monitor/pdf?lang=${locale}`,
                "_blank",
              )
            }
          >
            {t("pdf")}
          </Button>
        </div>
      </div>

      {/* Overall state */}
      <Card
        className={
          s.overallReady
            ? "border-emerald-300 bg-emerald-50/30 dark:bg-emerald-950/10"
            : "border-amber-300 bg-amber-50/30 dark:bg-amber-950/10"
        }
      >
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              {s.overallReady ? (
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              ) : (
                <AlertTriangle className="h-5 w-5 text-amber-600" />
              )}
              {t("overallTitle")}
            </CardTitle>
            {s.overallReady ? (
              <Badge
                variant="outline"
                className="bg-emerald-100 text-emerald-800 border-emerald-300"
              >
                {t("ready")}
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="bg-amber-100 text-amber-800 border-amber-300"
              >
                {t("gaps")}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">
                {t("kpi.activeCrises")}
              </p>
              <p
                className={`text-2xl font-bold ${s.activeCrisesCount > 0 ? "text-red-700" : ""}`}
              >
                {s.activeCrisesCount}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {t("kpi.bcpsWithGaps")}
              </p>
              <p
                className={`text-2xl font-bold ${s.bcpWithIssues > 0 ? "text-amber-700" : ""}`}
              >
                {s.bcpWithIssues}/{s.bcpTotal}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {t("kpi.exercisesYtd")}
              </p>
              <p
                className={`text-2xl font-bold ${s.exerciseIsoGap ? "text-red-700" : ""}`}
              >
                {s.exerciseCoverageYtd}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                {t("kpi.doraOverdue")}
              </p>
              <p
                className={`text-2xl font-bold ${s.crisesWithOverdueDora > 0 ? "text-red-700" : ""}`}
              >
                {s.crisesWithOverdueDora}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Active Crises */}
      {data.activeCrises.length > 0 ? (
        <Card className="border-red-500">
          <CardHeader>
            <div className="flex items-center gap-2">
              <Siren className="h-5 w-5 text-red-700" />
              <CardTitle className="text-red-800">
                {t("activeCrises.title", { count: data.activeCrises.length })}
              </CardTitle>
            </div>
            <CardDescription>{t("activeCrises.description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.activeCrises.map((c) => (
              <div key={c.id} className="border rounded p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium">{c.name}</p>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1 flex-wrap">
                      <Badge variant="outline" className="text-xs">
                        {enumLabel(tBcms, "crisis.severities", c.severity)}
                      </Badge>
                      <span>
                        {t("activeCrises.activatedAt", {
                          date: formatDateTime(c.activatedAtIso),
                        })}
                      </span>
                      {c.frameworks?.map((fw) => (
                        <Badge
                          key={fw}
                          variant="outline"
                          className="bg-sky-50 text-sky-800 border-sky-200 text-xs py-0"
                        >
                          {fw}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <div className="flex-shrink-0">
                    <DoraBadge crisis={c} />
                  </div>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div
                    className={
                      c.dora.earlyWarningOverdue
                        ? "text-red-700"
                        : "text-amber-700"
                    }
                  >
                    <p className="text-muted-foreground mb-0.5">
                      {t("activeCrises.earlyWarning")}
                    </p>
                    <p className="font-medium">
                      {formatDateTime(c.dora.earlyWarningAtIso)}
                    </p>
                  </div>
                  <div
                    className={c.dora.intermediateOverdue ? "text-red-700" : ""}
                  >
                    <p className="text-muted-foreground mb-0.5">
                      {t("activeCrises.intermediate")}
                    </p>
                    <p className="font-medium">
                      {formatDateTime(c.dora.intermediateAtIso)}
                    </p>
                  </div>
                  <div className={c.dora.finalOverdue ? "text-red-700" : ""}>
                    <p className="text-muted-foreground mb-0.5">
                      {t("activeCrises.final")}
                    </p>
                    <p className="font-medium">
                      {formatDateTime(c.dora.finalAtIso)}
                    </p>
                  </div>
                </div>
                {c.dora.nextDeadlineLabel !== "none" &&
                  c.dora.hoursUntilNext !== null && (
                    <div className="mt-2 text-xs text-muted-foreground">
                      {t("activeCrises.nextDeadline", {
                        label: KNOWN_DEADLINE_LABELS.includes(
                          c.dora.nextDeadlineLabel,
                        )
                          ? t(`deadlineLabel.${c.dora.nextDeadlineLabel}`)
                          : c.dora.nextDeadlineLabel,
                        hours: c.dora.hoursUntilNext,
                      })}
                    </div>
                  )}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2 text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              {t("noActiveCrises.title")}
            </CardTitle>
            <CardDescription>{t("noActiveCrises.description")}</CardDescription>
          </CardHeader>
        </Card>
      )}

      {/* Exercise Coverage */}
      <Card
        className={
          s.exerciseIsoGap
            ? "border-red-300 bg-red-50/30 dark:bg-red-950/10"
            : ""
        }
      >
        <CardHeader>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-5 w-5 text-primary" />
              <div>
                <CardTitle className="text-base">
                  {t("exerciseCoverage.title")}
                </CardTitle>
                <CardDescription>
                  {t("exerciseCoverage.description")}
                </CardDescription>
              </div>
            </div>
            {s.exerciseIsoGap ? (
              <Badge
                variant="outline"
                className="bg-red-100 text-red-800 border-red-300"
              >
                <AlertTriangle className="h-3 w-3 mr-1" />
                {t("exerciseCoverage.gap")}
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="bg-emerald-100 text-emerald-800 border-emerald-300"
              >
                <CheckCircle2 className="h-3 w-3 mr-1" />
                {t("exerciseCoverage.met")}
              </Badge>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm">
            <span className="font-bold text-2xl mr-2">
              {data.exerciseCoverageYtd}
            </span>
            {t("exerciseCoverage.completedSuffix", {
              count: data.exerciseCoverageYtd,
            })}
          </p>
          {s.exerciseIsoGap && (
            <p className="text-xs text-red-700 mt-2">
              {t("exerciseCoverage.violation")}
            </p>
          )}
        </CardContent>
      </Card>

      {/* BCP Issues */}
      {data.bcpIssues.length > 0 ? (
        <Card className="border-amber-300">
          <CardHeader>
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-amber-600" />
              <CardTitle>
                {t("bcpIssues.title", { count: data.bcpIssues.length })}
              </CardTitle>
            </div>
            <CardDescription>{t("bcpIssues.description")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.bcpIssues.map((b) => (
              <Link
                key={b.id}
                href={`/bcms/plans/${b.id}`}
                className="block border rounded p-3 hover:bg-muted/30 transition"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium truncate">{b.title}</p>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground mt-1 flex-wrap">
                      <Badge variant="outline" className="text-xs py-0">
                        {enumLabel(tBcms, "bcp.status", b.status)}
                      </Badge>
                      {b.nextReviewDate && (
                        <span>
                          {t("bcpIssues.nextReview", {
                            date: b.nextReviewDate,
                          })}
                        </span>
                      )}
                      {b.lastTestedDate && (
                        <span>
                          {t("bcpIssues.lastTest", { date: b.lastTestedDate })}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1 items-end flex-shrink-0">
                    {b.reviewOverdue && (
                      <Badge
                        variant="outline"
                        className="bg-red-100 text-red-800 border-red-300 text-xs"
                      >
                        {t("bcpIssues.reviewOverdue", {
                          days: String(b.reviewOverdueDays),
                        })}
                      </Badge>
                    )}
                    {b.untested && (
                      <Badge
                        variant="outline"
                        className="bg-red-100 text-red-800 border-red-300 text-xs"
                      >
                        {t("bcpIssues.neverTested")}
                      </Badge>
                    )}
                    {b.testStale && (
                      <Badge
                        variant="outline"
                        className="bg-amber-100 text-amber-800 border-amber-300 text-xs"
                      >
                        {t("bcpIssues.testAge", {
                          days: String(b.testAgeDays),
                        })}
                      </Badge>
                    )}
                  </div>
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2 text-muted-foreground">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              {t("allBcpsCurrent.title", { count: s.bcpTotal })}
            </CardTitle>
            <CardDescription>{t("allBcpsCurrent.description")}</CardDescription>
          </CardHeader>
        </Card>
      )}
    </div>
  );
}

export default function BcmsReadinessMonitorPage() {
  return (
    <ModuleGate moduleKey="bcms">
      <ModuleTabNav />
      <BcmsReadinessMonitorPageContent />
    </ModuleGate>
  );
}
