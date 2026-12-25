"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `grcUx.compositePage` now.
// [OP-546] Concerns, actions and talking points arrive as codes plus values
// (`*Items`) and are translated here; the English texts are the fallback.

import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  Loader2,
  RefreshCcw,
  Shield,
  HeartPulse,
  Scale,
  Brain,
  AlertTriangle,
  CheckCircle2,
  ListChecks,
  RouteOff,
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
import { Progress } from "@/components/ui/progress";
import { ErrorRetry } from "@/components/ui/error-retry";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

type HealthStatus = "green" | "amber" | "red";

/**
 * [OP-546] A dashboard sentence as a code plus its values; `text` is the
 * API's English rendering, shown only for a code the catalogue lacks.
 */
interface DashboardMessage {
  code: string;
  params: Record<string, string | number>;
  text: string;
}

interface ModuleHealth {
  module: "isms" | "bcms" | "dpms" | "ai_act";
  score: number;
  status: HealthStatus;
  driverMetrics: Record<string, number>;
  topConcerns: string[];
  topConcernItems?: DashboardMessage[];
}

interface ExecutiveDashboardResponse {
  asOfDate: string;
  organizationName: string;
  overallScore: number;
  overallStatus: HealthStatus;
  modules: ModuleHealth[];
  criticalCount: number;
  amberCount: number;
  boardBriefingTalkingPoints: string[];
  boardBriefingTalkingPointItems?: DashboardMessage[];
  topExecutiveActions: string[];
  topExecutiveActionItems?: Array<
    DashboardMessage & { module: ModuleHealth["module"] }
  >;
}

/** Plain texts (an older API) as items without a code. */
function asItems(
  items: DashboardMessage[] | undefined,
  texts: string[],
): DashboardMessage[] {
  return items ?? texts.map((text) => ({ code: "", params: {}, text }));
}

/** The executive actions, as items; plain texts carry no module. */
function actionItems(
  d: ExecutiveDashboardResponse,
): Array<DashboardMessage & { module: ModuleHealth["module"] | null }> {
  return (
    d.topExecutiveActionItems ??
    d.topExecutiveActions.map((text) => ({
      code: "",
      params: {},
      text,
      module: null,
    }))
  );
}

const MODULE_META: Record<
  ModuleHealth["module"],
  { icon: typeof Shield; hrefDashboard: string }
> = {
  isms: { icon: Shield, hrefDashboard: "/isms" },
  bcms: {
    icon: HeartPulse,
    hrefDashboard: "/bcms",
  },
  dpms: {
    icon: Scale,
    hrefDashboard: "/dpms",
  },
  ai_act: { icon: Brain, hrefDashboard: "/ai-act" },
};

function statusBadge(status: HealthStatus, label: string) {
  const variants: Record<HealthStatus, { className: string }> = {
    green: {
      className: "bg-emerald-100 text-emerald-800 border-emerald-300",
    },
    amber: {
      className: "bg-amber-100 text-amber-800 border-amber-300",
    },
    red: { className: "bg-red-100 text-red-800 border-red-300" },
  };
  const v = variants[status];
  return (
    <Badge variant="outline" className={v.className}>
      {label}
    </Badge>
  );
}

function scoreBar(score: number, status: HealthStatus) {
  const color =
    status === "green"
      ? "bg-emerald-500"
      : status === "amber"
        ? "bg-amber-500"
        : "bg-red-500";
  return (
    <div className="w-full bg-muted rounded-full h-2 overflow-hidden">
      <div
        className={`${color} h-full transition-all`}
        style={{ width: `${score}%` }}
      />
    </div>
  );
}

function GrcCompositeDashboardPageContent() {
  const t = useTranslations("grcUx.compositePage");
  const apiErrorMessage = useApiErrorMessage();
  const statusLabel = (st: string) =>
    t.has(`statuses.${st}`) ? t(`statuses.${st}`) : st;
  const moduleLabel = (m: string) =>
    t.has(`modules.${m}`) ? t(`modules.${m}`) : m;
  const concernText = (c: DashboardMessage) =>
    c.code && t.has(`concerns.${c.code}`)
      ? t(`concerns.${c.code}`, c.params)
      : c.text;
  const talkingPointText = (
    p: DashboardMessage,
    d: ExecutiveDashboardResponse,
  ) => {
    if (!p.code || !t.has(`talkingPoints.${p.code}`)) return p.text;
    if (p.code === "module_status") {
      return t("talkingPoints.module_status", {
        modules: d.modules
          .map((m) => `${moduleLabel(m.module)}: ${statusLabel(m.status)}`)
          .join(", "),
      });
    }
    if (p.code === "overall_health") {
      return t("talkingPoints.overall_health", {
        score: p.params.score ?? d.overallScore,
        status: statusLabel(String(p.params.status ?? d.overallStatus)),
      });
    }
    return t(`talkingPoints.${p.code}`, p.params);
  };
  // [OP-245 · Gestalt A] Fetch on mount via `@tanstack/react-query` instead
  // of an effect plus mirrored loading/error/data state (pattern from wave
  // 7b, `catalogs/objects/page.tsx`).
  const {
    data = null,
    isPending: loading,
    error: queryError,
    refetch,
  } = useQuery<ExecutiveDashboardResponse | null>({
    queryKey: ["cross", "executive-dashboard"],
    queryFn: async () => {
      const res = await fetch("/api/v1/cross/executive-dashboard");
      if (!res.ok) throw await apiErrorFromResponse(res);
      const json = await res.json();
      return (json.data ?? null) as ExecutiveDashboardResponse | null;
    },
  });
  const error = queryError ? apiErrorMessage(queryError, t("loadError")) : null;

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
    return (
      <ErrorRetry
        title={t("loadFailedTitle")}
        message={error}
        onRetry={fetchData}
      />
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground mt-1">
            {t("asOf", {
              organization: data.organizationName,
              date: data.asOfDate,
            })}
          </p>
        </div>
        <Button onClick={fetchData} variant="outline" size="sm">
          <RefreshCcw className="h-4 w-4 mr-2" />
          {t("refresh")}
        </Button>
      </div>

      {/* Overall Health */}
      <Card
        className={
          data.overallStatus === "red"
            ? "border-red-300 bg-red-50/30 dark:bg-red-950/10"
            : data.overallStatus === "amber"
              ? "border-amber-300 bg-amber-50/30 dark:bg-amber-950/10"
              : "border-emerald-300 bg-emerald-50/30 dark:bg-emerald-950/10"
        }
      >
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-2xl">{t("overall.title")}</CardTitle>
              <CardDescription>{t("overall.description")}</CardDescription>
            </div>
            {statusBadge(data.overallStatus, statusLabel(data.overallStatus))}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-baseline gap-3">
            <span className="text-5xl font-bold">{data.overallScore}</span>
            <span className="text-muted-foreground">/ 100</span>
          </div>
          <Progress value={data.overallScore} className="h-3" />
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              <span className="font-medium">{data.criticalCount}</span>
              <span className="text-muted-foreground">
                {t("overall.modulesRed", { count: data.criticalCount })}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <span className="font-medium">{data.amberCount}</span>
              <span className="text-muted-foreground">
                {t("overall.modulesAmber", { count: data.amberCount })}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Module Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {data.modules.map((m) => {
          const meta = MODULE_META[m.module];
          const Icon = meta.icon;
          return (
            <Card key={m.module}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Icon className="h-5 w-5 text-primary" />
                    <CardTitle className="text-lg">
                      {moduleLabel(m.module)}
                    </CardTitle>
                  </div>
                  {statusBadge(m.status, statusLabel(m.status))}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-baseline gap-2">
                  <span className="text-3xl font-bold">{m.score}</span>
                  <span className="text-sm text-muted-foreground">/ 100</span>
                </div>
                {scoreBar(m.score, m.status)}

                {/* Drivers */}
                <div className="grid grid-cols-2 gap-2 text-xs pt-2">
                  {Object.entries(m.driverMetrics)
                    .slice(0, 6)
                    .map(([key, value]) => (
                      <div
                        key={key}
                        className="flex justify-between border-b py-1"
                      >
                        <span className="text-muted-foreground">
                          {t.has(`drivers.${key}`)
                            ? t(`drivers.${key}`)
                            : key.replace(/([A-Z])/g, " $1")}
                        </span>
                        <span className="font-medium">{value}</span>
                      </div>
                    ))}
                </div>

                {/* Concerns */}
                {m.topConcerns.length > 0 && (
                  <div className="pt-2 space-y-1">
                    {asItems(m.topConcernItems, m.topConcerns).map((c, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-2 text-xs text-muted-foreground"
                      >
                        <AlertTriangle className="h-3 w-3 mt-0.5 text-amber-600 flex-shrink-0" />
                        <span>{concernText(c)}</span>
                      </div>
                    ))}
                  </div>
                )}

                <Link
                  href={meta.hrefDashboard}
                  className="text-xs text-primary hover:underline inline-block pt-2"
                >
                  {t("viewDetails")} &rarr;
                </Link>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Top Executive Actions */}
      {data.topExecutiveActions.length > 0 && (
        <Card className="border-red-200">
          <CardHeader>
            <div className="flex items-center gap-2">
              <RouteOff className="h-5 w-5 text-red-600" />
              <CardTitle>{t("actions.title")}</CardTitle>
            </div>
            <CardDescription>{t("actions.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <ol className="space-y-2">
              {actionItems(data).map((action, i) => (
                <li key={i} className="flex items-start gap-3">
                  <span className="flex-shrink-0 w-6 h-6 rounded-full bg-red-100 text-red-700 text-xs font-bold flex items-center justify-center mt-0.5">
                    {i + 1}
                  </span>
                  <span className="text-sm">
                    {action.module &&
                    action.code &&
                    t.has(`concerns.${action.code}`)
                      ? `${moduleLabel(action.module)}: ${concernText(action)}`
                      : action.text}
                  </span>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}

      {/* Board Briefing */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ListChecks className="h-5 w-5 text-primary" />
            <CardTitle>{t("briefing.title")}</CardTitle>
          </div>
          <CardDescription>{t("briefing.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2">
            {asItems(
              data.boardBriefingTalkingPointItems,
              data.boardBriefingTalkingPoints,
            ).map((point, i) => (
              <li key={i} className="flex items-start gap-2 text-sm">
                <CheckCircle2 className="h-4 w-4 mt-0.5 text-emerald-600 flex-shrink-0" />
                <span>{talkingPointText(point, data)}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

export default function GrcCompositeDashboardPage() {
  return (
    <>
      <ModuleTabNav />
      <GrcCompositeDashboardPageContent />
    </>
  );
}
