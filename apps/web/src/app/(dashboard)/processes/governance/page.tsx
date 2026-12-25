"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useEnumLabel, enumLabel } from "@/lib/enum-label";
import Link from "next/link";
import {
  Loader2,
  BarChart3,
  Clock,
  AlertTriangle,
  CheckCircle2,
  FileText,
  ArrowLeft,
  Calendar,
} from "lucide-react";
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";
import { cn } from "@grc/ui";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface GovernanceKpis {
  totalProcesses: number;
  published: number;
  overdueReviews: number;
  pendingApprovals: number;
}

interface StatusDistribution {
  status: string;
  count: number;
}

interface MonthlyActivity {
  month: string;
  count: number;
}

interface DepartmentDistribution {
  department: string;
  count: number;
}

interface OpenTask {
  id: string;
  processId: string;
  processName: string;
  type: string;
  dueDate?: string;
  assignee?: string;
}

interface GovernanceData {
  kpis: GovernanceKpis;
  statusDistribution: StatusDistribution[];
  monthlyActivity: MonthlyActivity[];
  departmentDistribution: DepartmentDistribution[];
  openTasks: OpenTask[];
}

interface RoadmapItem {
  id: string;
  processId: string;
  processName: string;
  nextReviewDate: string;
  reviewerName?: string;
  urgency: "overdue" | "urgent" | "upcoming" | "future";
}

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

const STATUS_COLORS: Record<string, string> = {
  draft: "#9CA3AF",
  in_review: "#F59E0B",
  approved: "#3B82F6",
  published: "#10B981",
  archived: "#EF4444",
};

const URGENCY_STYLES: Record<
  string,
  { bg: string; text: string; border: string }
> = {
  overdue: { bg: "bg-red-50", text: "text-red-700", border: "border-red-200" },
  urgent: {
    bg: "bg-yellow-50",
    text: "text-yellow-700",
    border: "border-yellow-200",
  },
  upcoming: {
    bg: "bg-blue-50",
    text: "text-blue-700",
    border: "border-blue-200",
  },
  future: {
    bg: "bg-gray-50",
    text: "text-gray-600",
    border: "border-gray-200",
  },
};

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function GovernancePage() {
  return (
    <ModuleGate moduleKey="bpm">
      <ModuleTabNav />
      <GovernanceCockpit />
    </ModuleGate>
  );
}

function GovernanceCockpit() {
  const t = useTranslations("processGovernance");
  const tProcess = useTranslations("process");
  const { formatDate: _formatDate } = useDateFormat();

  const [activeTab, setActiveTab] = useState("dashboard");

  // [OP-245 · Shape A] Cockpit metrics — previously `fetchGovernance` in the
  // effect on mount, with mirrored loading and data state. Now a query via
  // `@tanstack/react-query` (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields `null`, as
  // before.
  const { data = null, isPending: loading } = useQuery<GovernanceData | null>({
    queryKey: ["processes", "governance"],
    queryFn: async () => {
      const res = await fetch("/api/v1/processes/governance");
      if (!res.ok) return null;
      const json = await res.json();
      return (json.data ?? null) as GovernanceData | null;
    },
  });

  // [OP-245 · Shape A] The roadmap was only fetched when its tab was opened
  // (`if (activeTab === "roadmap" && roadmap.length === 0)`), with
  // `setRoadmapLoading(true)` synchronously in the effect. `enabled` says
  // the same; the query cache replaces the `length === 0` marker. A non-ok
  // response yields an empty list, as before.
  const roadmapEnabled = activeTab === "roadmap";
  const { data: roadmap = [], isPending: roadmapPending } = useQuery<
    RoadmapItem[]
  >({
    queryKey: ["processes", "governance", "roadmap"],
    enabled: roadmapEnabled,
    queryFn: async () => {
      const r = await fetch("/api/v1/processes/governance/roadmap");
      if (!r.ok) return [];
      const json = await r.json();
      return (json.data ?? []) as RoadmapItem[];
    },
  });
  // `isPending` stays true while the query is disabled, which is why the
  // tab also appears in the derivation of the loading state.
  const roadmapLoading = roadmapEnabled && roadmapPending;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      </div>
    );
  }

  const kpis = data?.kpis ?? {
    totalProcesses: 0,
    published: 0,
    overdueReviews: 0,
    pendingApprovals: 0,
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <Link
              href="/processes"
              className="text-sm text-gray-500 hover:text-gray-700 flex items-center gap-1"
            >
              <ArrowLeft size={14} />
              {tProcess("title")}
            </Link>
          </div>
          <h1 className="text-2xl font-bold text-gray-900">
            {t("governance.title")}
          </h1>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title={t("governance.totalProcesses")}
          value={kpis.totalProcesses}
          icon={<FileText size={20} className="text-indigo-500" />}
        />
        <KpiCard
          title={t("governance.published")}
          value={kpis.published}
          icon={<CheckCircle2 size={20} className="text-green-500" />}
        />
        <KpiCard
          title={t("governance.overdueReviews")}
          value={kpis.overdueReviews}
          icon={<AlertTriangle size={20} className="text-red-500" />}
          valueClassName={kpis.overdueReviews > 0 ? "text-red-600" : undefined}
        />
        <KpiCard
          title={t("governance.pendingApprovals")}
          value={kpis.pendingApprovals}
          icon={<Clock size={20} className="text-yellow-500" />}
          valueClassName={
            kpis.pendingApprovals > 0 ? "text-yellow-600" : undefined
          }
        />
      </div>

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList>
          <TabsTrigger value="dashboard">
            {t("governance.dashboardTab")}
          </TabsTrigger>
          <TabsTrigger value="roadmap">{t("governance.roadmap")}</TabsTrigger>
          <TabsTrigger value="quality">{t("governance.quality")}</TabsTrigger>
        </TabsList>

        {/* Dashboard Tab */}
        <TabsContent value="dashboard">
          <DashboardTab data={data} t={t} tProcess={tProcess} />
        </TabsContent>

        {/* Roadmap Tab */}
        <TabsContent value="roadmap">
          <RoadmapTab items={roadmap} loading={roadmapLoading} t={t} />
        </TabsContent>

        {/* Quality Tab */}
        <TabsContent value="quality">
          <QualityTab t={t} tProcess={tProcess} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------------------------------------------------------------------------
// KPI Card
// ---------------------------------------------------------------------------

function KpiCard({
  title,
  value,
  icon,
  valueClassName,
}: {
  title: string;
  value: number;
  icon: React.ReactNode;
  valueClassName?: string;
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium text-gray-500 uppercase">
              {title}
            </p>
            <p
              className={cn("text-2xl font-bold text-gray-900", valueClassName)}
            >
              {value}
            </p>
          </div>
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gray-50">
            {icon}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Dashboard Tab
// ---------------------------------------------------------------------------

function DashboardTab({
  data,
  t,
  tProcess,
}: {
  data: GovernanceData | null;
  t: ReturnType<typeof useTranslations>;
  tProcess: ReturnType<typeof useTranslations>;
}) {
  const label = useEnumLabel();
  const { formatDate } = useDateFormat();
  const statusDist = data?.statusDistribution ?? [];
  const monthlyAct = data?.monthlyActivity ?? [];
  const deptDist = data?.departmentDistribution ?? [];
  const openTasks = data?.openTasks ?? [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-4">
      {/* Status Distribution Donut */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">
            {t("governance.statusDistribution")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {statusDist.length > 0 ? (
            <div className="flex items-center gap-4">
              <ResponsiveContainer width={160} height={160}>
                <PieChart>
                  <Pie
                    data={statusDist}
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={70}
                    paddingAngle={2}
                    dataKey="count"
                    nameKey="status"
                  >
                    {statusDist.map((entry) => (
                      <Cell
                        key={entry.status}
                        fill={STATUS_COLORS[entry.status] ?? "#9CA3AF"}
                      />
                    ))}
                  </Pie>
                </PieChart>
              </ResponsiveContainer>
              <div className="space-y-1.5">
                {statusDist.map((entry) => (
                  <div
                    key={entry.status}
                    className="flex items-center gap-2 text-xs"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-full flex-shrink-0"
                      style={{
                        backgroundColor:
                          STATUS_COLORS[entry.status] ?? "#9CA3AF",
                      }}
                    />
                    <span className="text-gray-600">
                      {tProcess(
                        `status.${entry.status}` as Parameters<
                          typeof tProcess
                        >[0],
                      )}
                    </span>
                    <span className="font-medium text-gray-900">
                      {entry.count}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <p className="text-sm text-gray-400 py-8 text-center">
              {t("governance.noData")}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Monthly Activity */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">
            {t("governance.monthlyActivity")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {monthlyAct.length > 0 ? (
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={monthlyAct}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill="#6366F1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p className="text-sm text-gray-400 py-8 text-center">
              {t("governance.noData")}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Department Distribution */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">
            {t("governance.departmentDistribution")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {deptDist.length > 0 ? (
            <div className="space-y-2">
              {deptDist.map((dept) => {
                const max = Math.max(...deptDist.map((d) => d.count));
                const pct = max > 0 ? (dept.count / max) * 100 : 0;
                return (
                  <div key={dept.department} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-gray-700">
                        {dept.department || t("governance.notAvailable")}
                      </span>
                      <span className="font-medium text-gray-900">
                        {dept.count}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-gray-100">
                      <div
                        className="h-2 rounded-full bg-indigo-500"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-gray-400 py-8 text-center">
              {t("governance.noData")}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Open Tasks */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">
            {t("governance.openTasks")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {openTasks.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-100">
                    <th className="pb-2 text-left font-medium text-gray-500">
                      {t("governance.columns.processName")}
                    </th>
                    <th className="pb-2 text-left font-medium text-gray-500">
                      {t("governance.columns.type")}
                    </th>
                    <th className="pb-2 text-left font-medium text-gray-500">
                      {t("governance.columns.due")}
                    </th>
                    <th className="pb-2 text-left font-medium text-gray-500">
                      {t("governance.columns.assignee")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {openTasks.slice(0, 10).map((task) => (
                    <tr key={task.id} className="border-b border-gray-50">
                      <td className="py-2">
                        <Link
                          href={`/processes/${task.processId}`}
                          className="text-indigo-600 hover:underline"
                        >
                          {task.processName}
                        </Link>
                      </td>
                      <td className="py-2 text-gray-600">
                        {label("status", task.type)}
                      </td>
                      <td className="py-2 text-gray-600">
                        {task.dueDate ? formatDate(task.dueDate) : "-"}
                      </td>
                      <td className="py-2 text-gray-600">
                        {task.assignee ?? "-"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-gray-400 py-8 text-center">
              {t("governance.noOpenTasks")}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Roadmap Tab
// ---------------------------------------------------------------------------

function RoadmapTab({
  items,
  loading,
  t,
}: {
  items: RoadmapItem[];
  loading: boolean;
  t: ReturnType<typeof useTranslations>;
}) {
  const { formatDate } = useDateFormat();
  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="text-center py-12">
        <Calendar className="mx-auto h-8 w-8 text-gray-400" />
        <p className="mt-2 text-sm text-gray-500">{t("roadmapTab.empty")}</p>
      </div>
    );
  }

  return (
    <div className="mt-4 space-y-3">
      {items.map((item) => {
        const style = URGENCY_STYLES[item.urgency] ?? URGENCY_STYLES.future;
        return (
          <div
            key={item.id}
            className={cn(
              "flex items-center gap-4 rounded-lg border p-4",
              style.bg,
              style.border,
            )}
          >
            <div className="flex-shrink-0">
              <Calendar size={18} className={style.text} />
            </div>
            <div className="flex-1 min-w-0">
              <Link
                href={`/processes/${item.processId}`}
                className="text-sm font-medium text-gray-900 hover:underline"
              >
                {item.processName}
              </Link>
              <p className="text-xs text-gray-500 mt-0.5">
                {item.reviewerName &&
                  `${t("roadmapTab.reviewer", { name: item.reviewerName })} · `}
                {t("roadmapTab.review", {
                  date: formatDate(item.nextReviewDate),
                })}
              </p>
            </div>
            <Badge
              variant="outline"
              className={cn("text-xs", style.text, style.border)}
            >
              {enumLabel(t, "roadmapTab.urgency", item.urgency)}
            </Badge>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Quality Tab
// ---------------------------------------------------------------------------

// [OP-367] Was a "coming soon" card. The checks are measured by
// GET /api/v1/processes/governance/quality against the process data.
interface QualityData {
  totalProcesses: number;
  completeProcesses: number;
  completeness: number | null;
  checks: Array<{ key: string; passed: number; total: number }>;
  processes: Array<{
    id: string;
    name: string;
    status: string;
    completeness: number;
    missing: string[];
  }>;
}

function QualityTab({
  t,
  tProcess,
}: {
  t: ReturnType<typeof useTranslations>;
  tProcess: ReturnType<typeof useTranslations>;
}) {
  const { data, isPending, isError } = useQuery<QualityData>({
    queryKey: ["processes", "governance", "quality"],
    queryFn: async () => {
      const res = await fetch("/api/v1/processes/governance/quality");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()) as { data: QualityData }).data;
    },
  });

  if (isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      </div>
    );
  }
  if (isError || !data) {
    return (
      <p role="alert" className="mt-4 text-sm text-red-600">
        {t("qualityTab.loadError")}
      </p>
    );
  }
  if (data.totalProcesses === 0) {
    return (
      <Card className="mt-4">
        <CardContent className="py-12 text-center text-sm text-gray-500">
          <BarChart3 className="mx-auto mb-3 h-10 w-10 text-gray-400" />
          {t("qualityTab.empty")}
        </CardContent>
      </Card>
    );
  }

  const incomplete = data.processes.filter((p) => p.missing.length > 0);

  return (
    <div className="mt-4 space-y-6">
      <p className="text-sm text-gray-500">{t("qualityTab.description")}</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <KpiCard
          title={t("qualityTab.completeness")}
          value={data.completeness ?? 0}
          icon={<BarChart3 size={20} className="text-indigo-500" />}
        />
        <KpiCard
          title={t("qualityTab.completeProcesses")}
          value={data.completeProcesses}
          icon={<CheckCircle2 size={20} className="text-green-500" />}
        />
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">
            {t("qualityTab.checksTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {data.checks.map((c) => {
            const pct =
              c.total > 0 ? Math.round((c.passed / c.total) * 100) : 0;
            return (
              <div key={c.key}>
                <div className="flex items-center justify-between text-sm">
                  <span className="text-gray-700">
                    {enumLabel(t, "qualityTab.checks", c.key)}
                  </span>
                  <span className="font-medium text-gray-900">
                    {t("qualityTab.passedOf", {
                      passed: c.passed,
                      total: c.total,
                    })}
                  </span>
                </div>
                <div className="mt-1 h-2 w-full overflow-hidden rounded-full bg-gray-100">
                  <div
                    className={cn(
                      "h-full",
                      pct >= 80
                        ? "bg-green-500"
                        : pct >= 50
                          ? "bg-yellow-500"
                          : "bg-red-500",
                    )}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">
            {t("qualityTab.worklistTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {incomplete.length === 0 ? (
            <p className="text-sm text-gray-500">
              {t("qualityTab.allComplete")}
            </p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {incomplete.map((p) => (
                <li key={p.id} className="py-3">
                  <div className="flex items-center justify-between gap-3">
                    <Link
                      href={`/processes/${p.id}`}
                      className="text-sm font-medium text-gray-900 hover:underline"
                    >
                      {p.name}
                    </Link>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-xs">
                        {enumLabel(tProcess, "status", p.status)}
                      </Badge>
                      <span className="text-sm font-medium text-gray-700">
                        {p.completeness} %
                      </span>
                    </div>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {p.missing.map((m) => (
                      <Badge
                        key={m}
                        variant="outline"
                        className="border-red-200 text-xs text-red-700"
                      >
                        {enumLabel(t, "qualityTab.missing", m)}
                      </Badge>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
