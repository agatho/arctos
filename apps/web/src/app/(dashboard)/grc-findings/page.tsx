"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `grcUx.findingsPage` now.

import { useCallback, useState, useMemo, useId } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  Loader2,
  RefreshCcw,
  AlertTriangle,
  Clock,
  CheckCircle2,
  Filter,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

type Severity = "critical" | "high" | "medium" | "low" | "observation";
type Status =
  "open" | "in_progress" | "resolved" | "verified" | "closed" | "accepted";
type Module =
  | "ics"
  | "audit"
  | "isms_cap"
  | "ai_act_incident"
  | "ai_act_corrective"
  | "dpms_breach"
  | "bcms_exercise";

interface PrioritizedFinding {
  id: string;
  sourceId: string;
  module: Module;
  title: string;
  severity: Severity;
  status: Status;
  identifiedAt: string;
  dueDate: string | null;
  ownerId: string | null;
  linkPath: string;
  priorityScore: number;
  isOverdue: boolean;
  daysOpen: number;
}

interface CrossFindingAggregate {
  total: number;
  byModule: Record<Module, number>;
  bySeverity: Record<Severity, number>;
  byStatus: Record<Status, number>;
  openCount: number;
  overdueCount: number;
  criticalOpenCount: number;
  oldestOpenAgeDays: number | null;
}

interface CrossFindingResponse {
  aggregate: CrossFindingAggregate;
  topPrioritized: PrioritizedFinding[];
  totalFindings: number;
}

const MODULES: Module[] = [
  "ics",
  "audit",
  "isms_cap",
  "ai_act_incident",
  "ai_act_corrective",
  "dpms_breach",
  "bcms_exercise",
];

const SEVERITY_META: Record<Severity, { className: string; weight: number }> = {
  critical: {
    className: "bg-red-100 text-red-800 border-red-300",
    weight: 5,
  },
  high: {
    className: "bg-orange-100 text-orange-800 border-orange-300",
    weight: 4,
  },
  medium: {
    className: "bg-amber-100 text-amber-800 border-amber-300",
    weight: 3,
  },
  low: {
    className: "bg-sky-100 text-sky-800 border-sky-300",
    weight: 2,
  },
  observation: {
    className: "bg-slate-100 text-slate-700 border-slate-300",
    weight: 1,
  },
};

function SeverityPill({ severity }: { severity: Severity }) {
  const t = useTranslations("grcUx.findingsPage");
  const meta = SEVERITY_META[severity];
  return (
    <Badge variant="outline" className={meta.className}>
      {t.has(`severity.${severity}`) ? t(`severity.${severity}`) : severity}
    </Badge>
  );
}

function GrcFindingsPageContent() {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control
  // even when this component is rendered more than once on a page.
  const a11yId = useId();
  const t = useTranslations("grcUx.findingsPage");
  const apiErrorMessage = useApiErrorMessage();
  const moduleLabel = (m: string) =>
    t.has(`modules.${m}`) ? t(`modules.${m}`) : m;
  const statusLabel = (st: string) =>
    t.has(`statuses.${st}`) ? t(`statuses.${st}`) : st;

  const { formatDate } = useDateFormat();
  const [filterModule, setFilterModule] = useState<Module | "all">("all");
  const [filterSeverity, setFilterSeverity] = useState<Severity | "all">("all");
  const [showOnlyOverdue, setShowOnlyOverdue] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading, error and data state (pattern from
  // Wave 7b, `catalogs/objects/page.tsx`). A non-ok response throws as
  // before; the error text comes from the query's error state.
  const {
    data = null,
    isPending: loading,
    error: queryError,
    refetch,
  } = useQuery<CrossFindingResponse | null>({
    queryKey: ["cross", "findings", 100],
    queryFn: async () => {
      const res = await fetch("/api/v1/cross/findings?top=100");
      if (!res.ok) throw await apiErrorFromResponse(res);
      const json = await res.json();
      return (json.data ?? null) as CrossFindingResponse | null;
    },
  });
  const error: string | null = queryError
    ? apiErrorMessage(queryError, t("loadError"))
    : null;

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const filtered = useMemo(() => {
    if (!data) return [];
    return data.topPrioritized.filter((f) => {
      if (filterModule !== "all" && f.module !== filterModule) return false;
      if (filterSeverity !== "all" && f.severity !== filterSeverity)
        return false;
      if (showOnlyOverdue && !f.isOverdue) return false;
      return true;
    });
  }, [data, filterModule, filterSeverity, showOnlyOverdue]);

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

  const agg = data.aggregate;

  return (
    <div className="space-y-6 p-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground mt-1">{t("subtitle")}</p>
        </div>
        <Button onClick={fetchData} variant="outline" size="sm">
          <RefreshCcw className="h-4 w-4 mr-2" />
          {t("refresh")}
        </Button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">{t("kpi.total")}</p>
            <p className="text-2xl font-bold">{agg.total}</p>
          </CardContent>
        </Card>
        <Card className={agg.openCount > 0 ? "border-amber-300" : ""}>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" />
              {t("kpi.open")}
            </p>
            <p className="text-2xl font-bold text-amber-600">{agg.openCount}</p>
          </CardContent>
        </Card>
        <Card className={agg.overdueCount > 0 ? "border-red-300" : ""}>
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground flex items-center gap-1">
              <AlertTriangle className="h-3.5 w-3.5" />
              {t("kpi.overdue")}
            </p>
            <p className="text-2xl font-bold text-red-600">
              {agg.overdueCount}
            </p>
          </CardContent>
        </Card>
        <Card
          className={
            agg.criticalOpenCount > 0 ? "border-red-500 bg-red-50/30" : ""
          }
        >
          <CardContent className="p-4">
            <p className="text-sm text-muted-foreground">
              {t("kpi.criticalOpen")}
            </p>
            <p className="text-2xl font-bold text-red-700">
              {agg.criticalOpenCount}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Breakdown */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">{t("breakdown.byModule")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {Object.entries(agg.byModule)
              .filter(([, c]) => c > 0)
              .sort(([, a], [, b]) => b - a)
              .map(([mod, count]) => (
                <div key={mod} className="flex justify-between">
                  <span className="text-muted-foreground">
                    {moduleLabel(mod)}
                  </span>
                  <span className="font-medium">{count}</span>
                </div>
              ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">
              {t("breakdown.bySeverity")}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {Object.entries(agg.bySeverity)
              .filter(([, c]) => c > 0)
              .sort(
                ([a], [b]) =>
                  SEVERITY_META[b as Severity].weight -
                  SEVERITY_META[a as Severity].weight,
              )
              .map(([sev, count]) => (
                <div key={sev} className="flex justify-between items-center">
                  <SeverityPill severity={sev as Severity} />
                  <span className="font-medium">{count}</span>
                </div>
              ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm">{t("breakdown.byStatus")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            {Object.entries(agg.byStatus)
              .filter(([, c]) => c > 0)
              .map(([s, count]) => (
                <div key={s} className="flex justify-between">
                  <span className="text-muted-foreground">
                    {statusLabel(s)}
                  </span>
                  <span className="font-medium">{count}</span>
                </div>
              ))}
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4" />
            <CardTitle className="text-sm">{t("filters.title")}</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3 items-center">
          <div className="flex items-center gap-2">
            <label
              htmlFor={`${a11yId}-module`}
              className="text-xs text-muted-foreground"
            >
              {t("filters.module")}
            </label>
            <Select
              value={filterModule}
              onValueChange={(v) => setFilterModule(v as Module | "all")}
            >
              <SelectTrigger id={`${a11yId}-module`} className="w-40 h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("filters.all")}</SelectItem>
                {MODULES.map((v) => (
                  <SelectItem key={v} value={v}>
                    {moduleLabel(v)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <label
              htmlFor={`${a11yId}-severity`}
              className="text-xs text-muted-foreground"
            >
              {t("filters.severity")}
            </label>
            <Select
              value={filterSeverity}
              onValueChange={(v) => setFilterSeverity(v as Severity | "all")}
            >
              <SelectTrigger id={`${a11yId}-severity`} className="w-40 h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("filters.all")}</SelectItem>
                {(Object.keys(SEVERITY_META) as Severity[]).map((s) => (
                  <SelectItem key={s} value={s}>
                    {t(`severity.${s}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            variant={showOnlyOverdue ? "default" : "outline"}
            size="sm"
            onClick={() => setShowOnlyOverdue((v) => !v)}
          >
            <AlertTriangle className="h-3.5 w-3.5 mr-1" />
            {t("filters.onlyOverdue")}
          </Button>
          <span className="text-xs text-muted-foreground ml-auto">
            {t("filters.showing", {
              shown: filtered.length,
              total: data.topPrioritized.length,
            })}
          </span>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardHeader>
          <CardTitle>{t("table.title")}</CardTitle>
          <CardDescription>{t("table.description")}</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {filtered.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground">
              <CheckCircle2 className="h-8 w-8 mx-auto mb-2 opacity-50" />
              {t("table.empty")}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/30">
                    <th className="text-left p-3 font-medium text-xs uppercase">
                      {t("table.columns.score")}
                    </th>
                    <th className="text-left p-3 font-medium text-xs uppercase">
                      {t("table.columns.severity")}
                    </th>
                    <th className="text-left p-3 font-medium text-xs uppercase">
                      {t("table.columns.module")}
                    </th>
                    <th className="text-left p-3 font-medium text-xs uppercase">
                      {t("table.columns.title")}
                    </th>
                    <th className="text-left p-3 font-medium text-xs uppercase">
                      {t("table.columns.status")}
                    </th>
                    <th className="text-right p-3 font-medium text-xs uppercase">
                      {t("table.columns.daysOpen")}
                    </th>
                    <th className="text-right p-3 font-medium text-xs uppercase">
                      {t("table.columns.due")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((f) => (
                    <tr
                      key={f.id}
                      className={`border-b hover:bg-muted/30 ${f.isOverdue ? "bg-red-50/30 dark:bg-red-950/10" : ""}`}
                    >
                      <td className="p-3 font-mono font-bold">
                        {f.priorityScore}
                      </td>
                      <td className="p-3">
                        <SeverityPill severity={f.severity} />
                      </td>
                      <td className="p-3 text-xs text-muted-foreground">
                        {moduleLabel(f.module)}
                      </td>
                      <td className="p-3">
                        <Link href={f.linkPath} className="hover:underline">
                          {f.title}
                        </Link>
                      </td>
                      <td className="p-3 text-xs">{statusLabel(f.status)}</td>
                      <td className="p-3 text-right text-xs">
                        {t("table.days", { count: f.daysOpen })}
                      </td>
                      <td className="p-3 text-right text-xs">
                        {f.isOverdue ? (
                          <Badge
                            variant="outline"
                            className="bg-red-100 text-red-800 border-red-300"
                          >
                            {t("table.overdue")}
                          </Badge>
                        ) : f.dueDate ? (
                          formatDate(f.dueDate)
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function GrcFindingsPage() {
  return (
    <>
      <ModuleTabNav />
      <GrcFindingsPageContent />
    </>
  );
}
