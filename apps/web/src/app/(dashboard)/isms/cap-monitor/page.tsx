"use client";

// [OP-421] Texts were a German/English mix (the default locale is English);
// they come from `isms.capMonitorPage` now, statuses and severities from
// `isms.capPage`.

import { useLocale, useTranslations } from "next-intl";
import { useCallback } from "react";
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
  FileWarning,
  Wrench,
  Gauge,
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
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";
import { ModuleGate } from "@/components/module/module-gate";

type EscalationLevel = "none" | "approaching" | "overdue" | "critical_overdue";

interface NcItem {
  kind: "nonconformity";
  id: string;
  code: string | null;
  title: string;
  severity: string;
  status: string;
  category: string | null;
  isoClause: string | null;
  identifiedAtIso: string;
  dueDate: string | null;
  assignedTo: string | null;
  frameworks?: string[];
  escalationLevel: EscalationLevel;
  daysUntilDeadline: number | null;
  daysOverdue: number | null;
  linkPath: string;
}

interface CaItem {
  kind: "corrective_action";
  id: string;
  title: string;
  status: string;
  actionType: string;
  dueDate: string | null;
  assignedTo: string | null;
  nonconformityId: string | null;
  frameworks?: string[];
  escalationLevel: EscalationLevel;
  daysUntilDeadline: number | null;
  daysOverdue: number | null;
  linkPath: string;
}

interface EffItem {
  kind: "effectiveness_review";
  id: string;
  title: string;
  reviewDueDate: string | null;
  escalationLevel: EscalationLevel;
  daysUntilDeadline: number | null;
  daysOverdue: number | null;
  linkPath: string;
}

interface MonitorResponse {
  summary: {
    ncTotal: number;
    ncOverdue: number;
    ncCriticalOverdue: number;
    caTotal: number;
    caOverdue: number;
    caCriticalOverdue: number;
    effectivenessReviewsDue: number;
    effectivenessReviewsOverdue: number;
  };
  nonconformities: NcItem[];
  correctiveActions: CaItem[];
  effectivenessReviews: EffItem[];
}

const ESCALATION_META: Record<
  EscalationLevel,
  { label: string; className: string; icon: typeof Clock }
> = {
  critical_overdue: {
    label: "critical_overdue",
    className: "bg-red-200 text-red-900 border-red-500",
    icon: Siren,
  },
  overdue: {
    label: "overdue",
    className: "bg-red-100 text-red-800 border-red-300",
    icon: AlertTriangle,
  },
  approaching: {
    label: "approaching",
    className: "bg-amber-100 text-amber-800 border-amber-300",
    icon: Clock,
  },
  none: {
    label: "none",
    className: "bg-emerald-100 text-emerald-800 border-emerald-300",
    icon: CheckCircle2,
  },
};

function formatDays(d: number | null): string {
  if (d === null) return "—";
  return `${d}d`;
}

function severityPill(sev: string, label: string) {
  const className =
    sev === "major"
      ? "bg-red-100 text-red-800 border-red-300"
      : sev === "minor"
        ? "bg-amber-100 text-amber-800 border-amber-300"
        : "bg-slate-100 text-slate-700 border-slate-300";
  return (
    <Badge variant="outline" className={`text-xs ${className}`}>
      {label}
    </Badge>
  );
}

const NC_STATUSES = [
  "open",
  "analysis",
  "action_planned",
  "in_progress",
  "verification",
  "closed",
  "reopened",
];
const SEVERITIES = ["major", "minor", "observation"];
const ACTION_TYPES = ["corrective", "preventive", "containment"];
const ACTION_STATUSES = [
  "planned",
  "in_progress",
  "completed",
  "verified",
  "ineffective",
];

function IsmsCapMonitorPageContent() {
  const t = useTranslations("isms.capMonitorPage");
  const apiErrorMessage = useApiErrorMessage();
  const tc = useTranslations("isms.capPage");
  const locale = useLocale();
  const label = (group: string, key: string, known: string[]) =>
    known.includes(key) ? tc(`${group}.${key}`) : key;
  const days = (d: number | null) => formatDays(d);
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading, error and data state (pattern from
  // Wave 7b, `catalogs/objects/page.tsx`). A non-ok response throws
  // `API <status>` as before and ends up in the query's error state.
  const {
    data,
    isPending: loading,
    error: queryError,
    refetch,
  } = useQuery<MonitorResponse>({
    queryKey: ["isms", "cap-monitor"],
    queryFn: async () => {
      const res = await fetch("/api/v1/isms/cap-monitor");
      if (!res.ok) throw await apiErrorFromResponse(res);
      const json = (await res.json()) as { data: MonitorResponse };
      return json.data;
    },
  });
  const error = queryError ? apiErrorMessage(queryError, t("error")) : null;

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
      <ErrorRetry title={t("loadFailed")} message={error} onRetry={fetchData} />
    );
  }

  if (!data) return null;

  const s = data.summary;

  const renderNcRow = (n: NcItem) => {
    const meta = ESCALATION_META[n.escalationLevel];
    const Icon = meta.icon;
    return (
      <Link
        key={n.id}
        href={n.linkPath}
        className={`block border rounded-md p-3 hover:bg-muted/30 transition ${
          n.escalationLevel === "critical_overdue"
            ? "border-red-500 bg-red-50/50 dark:bg-red-950/20"
            : n.escalationLevel === "overdue"
              ? "border-red-300 bg-red-50/30 dark:bg-red-950/10"
              : n.escalationLevel === "approaching"
                ? "border-amber-300 bg-amber-50/30 dark:bg-amber-950/10"
                : ""
        }`}
      >
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 mt-0.5">
            <Icon
              className={`h-5 w-5 ${
                n.escalationLevel === "critical_overdue"
                  ? "text-red-700"
                  : n.escalationLevel === "overdue"
                    ? "text-red-600"
                    : n.escalationLevel === "approaching"
                      ? "text-amber-600"
                      : "text-emerald-600"
              }`}
            />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  {n.code && (
                    <span className="font-mono text-xs text-muted-foreground">
                      {n.code}
                    </span>
                  )}
                  <p className="font-medium truncate">{n.title}</p>
                </div>
                <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1 flex-wrap">
                  {severityPill(
                    n.severity,
                    label("severities", n.severity, SEVERITIES),
                  )}
                  <Badge variant="outline" className="text-xs py-0">
                    {label("statuses", n.status, NC_STATUSES)}
                  </Badge>
                  {n.isoClause && (
                    <Badge variant="outline" className="text-xs py-0">
                      ISO {n.isoClause}
                    </Badge>
                  )}
                  {n.dueDate && <span>{t("due", { date: n.dueDate })}</span>}
                  {n.frameworks?.map((fw) => (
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
              <Badge variant="outline" className={meta.className}>
                {t(`escalation.${meta.label}`)}
              </Badge>
            </div>
            <div className="mt-2 text-xs text-muted-foreground">
              {n.escalationLevel === "overdue" ||
              n.escalationLevel === "critical_overdue" ? (
                <span className="text-red-700 font-medium">
                  {t("overdueBy", { days: days(n.daysOverdue) })}
                </span>
              ) : n.escalationLevel === "approaching" ? (
                <span className="text-amber-700">
                  {t("untilDeadline", { days: days(n.daysUntilDeadline) })}
                </span>
              ) : n.dueDate ? (
                <span>
                  {t("untilDeadline", { days: days(n.daysUntilDeadline) })}
                </span>
              ) : (
                <span>{t("noDeadline")}</span>
              )}
            </div>
          </div>
        </div>
      </Link>
    );
  };

  const renderCaRow = (c: CaItem) => {
    const meta = ESCALATION_META[c.escalationLevel];
    const Icon = meta.icon;
    return (
      <Link
        key={c.id}
        href={c.linkPath}
        className={`block border rounded-md p-3 hover:bg-muted/30 transition ${
          c.escalationLevel === "critical_overdue"
            ? "border-red-500 bg-red-50/50 dark:bg-red-950/20"
            : c.escalationLevel === "overdue"
              ? "border-red-300 bg-red-50/30 dark:bg-red-950/10"
              : c.escalationLevel === "approaching"
                ? "border-amber-300 bg-amber-50/30 dark:bg-amber-950/10"
                : ""
        }`}
      >
        <div className="flex items-start gap-3">
          <Icon className="h-5 w-5 mt-0.5 flex-shrink-0 text-muted-foreground" />
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{c.title}</p>
                <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1 flex-wrap">
                  <Badge variant="outline" className="text-xs py-0">
                    {label("actionTypes", c.actionType, ACTION_TYPES)}
                  </Badge>
                  <Badge variant="outline" className="text-xs py-0">
                    {label("actionStatuses", c.status, ACTION_STATUSES)}
                  </Badge>
                  {c.dueDate && <span>{t("due", { date: c.dueDate })}</span>}
                </div>
              </div>
              <Badge variant="outline" className={meta.className}>
                {t(`escalation.${meta.label}`)}
              </Badge>
            </div>
            <div className="mt-2 text-xs text-muted-foreground">
              {c.escalationLevel === "overdue" ||
              c.escalationLevel === "critical_overdue" ? (
                <span className="text-red-700 font-medium">
                  {t("overdueBy", { days: days(c.daysOverdue) })}
                </span>
              ) : c.escalationLevel === "approaching" ? (
                <span className="text-amber-700">
                  {t("untilDeadline", { days: days(c.daysUntilDeadline) })}
                </span>
              ) : c.dueDate ? (
                <span>
                  {t("untilDeadline", { days: days(c.daysUntilDeadline) })}
                </span>
              ) : (
                <span>{t("noDeadline")}</span>
              )}
            </div>
          </div>
        </div>
      </Link>
    );
  };

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-start justify-between">
        <div>
          <Link
            href="/isms"
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary mb-2"
          >
            <ArrowLeft className="h-3 w-3" />
            {t("back")}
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
                `/api/v1/isms/cap-monitor/pdf?lang=${locale}`,
                "_blank",
              )
            }
          >
            PDF
          </Button>
        </div>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card
          className={
            s.ncCriticalOverdue > 0
              ? "border-red-500 bg-red-50/50 dark:bg-red-950/20"
              : ""
          }
        >
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <FileWarning className="h-3.5 w-3.5" />
              {t("openNc")}
            </p>
            <p className="text-3xl font-bold">{s.ncTotal}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {s.ncOverdue > 0 ? (
                <span className="text-red-700">
                  {t("overdueCount", { count: s.ncOverdue })}
                </span>
              ) : (
                t("allWithinDeadline")
              )}
            </p>
          </CardContent>
        </Card>
        <Card
          className={
            s.caCriticalOverdue > 0
              ? "border-red-500 bg-red-50/50 dark:bg-red-950/20"
              : ""
          }
        >
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <Wrench className="h-3.5 w-3.5" />
              {t("openCa")}
            </p>
            <p className="text-3xl font-bold">{s.caTotal}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {s.caOverdue > 0 ? (
                <span className="text-red-700">
                  {t("overdueCount", { count: s.caOverdue })}
                </span>
              ) : (
                t("allWithinDeadline")
              )}
            </p>
          </CardContent>
        </Card>
        <Card
          className={s.effectivenessReviewsOverdue > 0 ? "border-red-300" : ""}
        >
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <Gauge className="h-3.5 w-3.5" />
              {t("effectivenessReviews")}
            </p>
            <p className="text-3xl font-bold">{s.effectivenessReviewsDue}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {s.effectivenessReviewsOverdue > 0 ? (
                <span className="text-red-700">
                  {t("overdueCount", { count: s.effectivenessReviewsOverdue })}
                </span>
              ) : (
                t("allCurrent")
              )}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground flex items-center gap-1">
              <Siren className="h-3.5 w-3.5" />
              {t("criticalOverdueTotal")}
            </p>
            <p className="text-3xl font-bold text-red-700">
              {s.ncCriticalOverdue + s.caCriticalOverdue}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {t("criticalHint")}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Nonconformities */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <FileWarning className="h-5 w-5 text-primary" />
            {t("ncTitle", { count: data.nonconformities.length })}
          </CardTitle>
          <CardDescription>{t("ncDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.nonconformities.length === 0 ? (
            <div className="text-sm text-muted-foreground text-center py-6">
              {t("ncEmpty")}
            </div>
          ) : (
            data.nonconformities.map(renderNcRow)
          )}
        </CardContent>
      </Card>

      {/* Corrective Actions */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Wrench className="h-5 w-5 text-primary" />
            {t("caTitle", { count: data.correctiveActions.length })}
          </CardTitle>
          <CardDescription>{t("caDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          {data.correctiveActions.length === 0 ? (
            <div className="text-sm text-muted-foreground text-center py-6">
              {t("caEmpty")}
            </div>
          ) : (
            data.correctiveActions.map(renderCaRow)
          )}
        </CardContent>
      </Card>

      {/* Effectiveness Reviews */}
      {data.effectivenessReviews.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Gauge className="h-5 w-5 text-primary" />
              {t("erTitle", { count: data.effectivenessReviews.length })}
            </CardTitle>
            <CardDescription>{t("erDescription")}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.effectivenessReviews.map((e) => {
              const meta = ESCALATION_META[e.escalationLevel];
              return (
                <Link
                  key={e.id}
                  href={e.linkPath}
                  className="block border rounded-md p-3 hover:bg-muted/30 transition"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium truncate">{e.title}</p>
                      {e.reviewDueDate && (
                        <p className="text-xs text-muted-foreground mt-1">
                          {t("reviewDue", { date: e.reviewDueDate })}
                        </p>
                      )}
                    </div>
                    <Badge variant="outline" className={meta.className}>
                      {t(`escalation.${meta.label}`)}
                    </Badge>
                  </div>
                </Link>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

export default function IsmsCapMonitorPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <IsmsCapMonitorPageContent />
    </ModuleGate>
  );
}
