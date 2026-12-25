"use client";

import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayout } from "@/hooks/use-layout-preference";
import { ModernDashboard } from "./modern-dashboard";
import { useDateFormat } from "@/lib/format-date";
import { useAuditLabels } from "@/lib/audit-labels";
import { enumLabel } from "@/lib/enum-label";
import {
  ShieldAlert,
  ShieldCheck,
  ClipboardCheck,
  TrendingUp,
  Calendar,
  History,
  ListTodo,
  Bell,
  Plus,
  Pencil,
  Trash2,
  FileText,
  Inbox,
  CheckCircle2,
  Clock,
  Loader2,
  ArrowRight,
  AlertTriangle,
  Info,
} from "lucide-react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import {
  Tooltip as UiTooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useModuleConfig } from "@/hooks/use-module-config";
// [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] Keyboard equivalent for the
// click-only rows below — see lib/keyboard-activation.ts.
import { activateOnKey } from "@/lib/keyboard-activation";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AuditLogEntry {
  id: string;
  userName: string | null;
  userEmail: string | null;
  action: "create" | "update" | "delete";
  entityType: string;
  entityTitle: string | null;
  createdAt: string;
}

interface NotificationEntry {
  id: string;
  title: string;
  message: string | null;
  type: string;
  isRead: boolean;
  createdAt: string;
}

interface DashboardTask {
  id: string;
  title: string;
  priority: "low" | "medium" | "high" | "critical";
  status: string;
  dueDate: string | null;
}

interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

interface RiskDashboardSummary {
  totalRisks: number;
  byStatus: Record<string, number>;
  byCategory: Record<string, number>;
  appetiteExceededCount: number;
  top10Risks: {
    id: string;
    title: string;
    riskCategory: string;
    status: string;
    riskScoreResidual: number | null;
    riskScoreInherent: number | null;
    riskAppetiteExceeded: boolean;
    ownerId: string | null;
  }[];
  kriSummary: { green: number; yellow: number; red: number };
  heatMapCells: {
    likelihood: number | null;
    impact: number | null;
    count: number;
  }[];
}

// ---------------------------------------------------------------------------
// Relative time helper
// ---------------------------------------------------------------------------

function timeAgo(
  date: string,
  t: (key: string, values?: Record<string, number>) => string,
): string {
  const now = Date.now();
  const then = new Date(date).getTime();
  const diffMs = now - then;
  const diffSec = Math.floor(diffMs / 1000);
  const diffMin = Math.floor(diffSec / 60);
  const diffHr = Math.floor(diffMin / 60);
  const diffDay = Math.floor(diffHr / 24);

  if (diffSec < 60) return t("timeAgo.justNow");
  if (diffMin < 60) return t("timeAgo.minutesAgo", { count: diffMin });
  if (diffHr < 24) return t("timeAgo.hoursAgo", { count: diffHr });
  if (diffDay === 1) return t("timeAgo.yesterday");
  return t("timeAgo.daysAgo", { count: diffDay });
}

// ---------------------------------------------------------------------------
// Action icon mapping
// ---------------------------------------------------------------------------

const actionIcons = {
  create: { icon: Plus, color: "text-green-600 bg-green-50" },
  update: { icon: Pencil, color: "text-blue-600 bg-blue-50" },
  delete: { icon: Trash2, color: "text-red-600 bg-red-50" },
} as const;

// ---------------------------------------------------------------------------
// Stat card definitions
// ---------------------------------------------------------------------------

const statCards = [
  {
    key: "openRisks",
    icon: ShieldAlert,
    color: "text-orange-600 bg-orange-50",
    accent: "border-l-orange-400",
  },
  {
    key: "activeControls",
    icon: ShieldCheck,
    color: "text-green-600 bg-green-50",
    accent: "border-l-green-400",
  },
  {
    key: "pendingFindings",
    icon: ClipboardCheck,
    color: "text-red-600 bg-red-50",
    accent: "border-l-red-400",
  },
  {
    key: "complianceScore",
    icon: TrendingUp,
    color: "text-blue-600 bg-blue-50",
    accent: "border-l-blue-400",
  },
] as const;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Compact Heat Map for Dashboard (240px)
// ---------------------------------------------------------------------------

function DashboardHeatMap({
  cells,
}: {
  cells: { likelihood: number | null; impact: number | null; count: number }[];
}) {
  const router = useRouter();
  const t = useTranslations("dashboard");
  const cellSize = 40;
  const _gap = 3;
  const labelW = 16;

  function cellColor(l: number, i: number): string {
    const score = l * i;
    if (score >= 20) return "bg-red-500";
    if (score >= 15) return "bg-orange-400";
    if (score >= 10) return "bg-yellow-300";
    if (score >= 5) return "bg-blue-200";
    return "bg-green-200";
  }

  function getCellCount(l: number, i: number): number {
    const cell = cells.find((c) => c.likelihood === l && c.impact === i);
    return cell?.count ?? 0;
  }

  return (
    <div style={{ width: 240 }} className="mx-auto">
      {[5, 4, 3, 2, 1].map((l) => (
        <div key={l} className="flex items-center gap-0.5 mb-0.5">
          <span
            className="text-[9px] text-gray-400 font-medium text-right"
            style={{ width: labelW }}
          >
            {l}
          </span>
          {[1, 2, 3, 4, 5].map((i) => {
            const count = getCellCount(l, i);
            return (
              <div
                key={i}
                role={count > 0 ? "button" : undefined}
                tabIndex={count > 0 ? 0 : undefined}
                onClick={
                  count > 0
                    ? () => router.push(`/risks?likelihood=${l}&impact=${i}`)
                    : undefined
                }
                // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] The cell already
                // declared role="button"/tabIndex but had no keyboard
                // activation, so it could be focused and then not used.
                onKeyDown={
                  count > 0
                    ? (e) =>
                        activateOnKey(e, () =>
                          router.push(`/risks?likelihood=${l}&impact=${i}`),
                        )
                    : undefined
                }
                className={`rounded-sm flex items-center justify-center text-[9px] font-bold ${cellColor(l, i)} ${count > 0 ? "text-white cursor-pointer hover:ring-2 hover:ring-white/60 hover:scale-105 transition-transform" : "text-transparent"}`}
                style={{ width: cellSize, height: cellSize }}
                title={t("heatmapCellTitle", {
                  likelihood: l,
                  impact: i,
                  count,
                })}
              >
                {count > 0 ? count : ""}
              </div>
            );
          })}
        </div>
      ))}
      <div className="flex items-center gap-0.5 mt-0.5">
        <span style={{ width: labelW }} />
        {[1, 2, 3, 4, 5].map((i) => (
          <span
            key={i}
            className="text-[9px] text-gray-400 font-medium text-center"
            style={{ width: cellSize }}
          >
            {i}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Status donut chart colors
// ---------------------------------------------------------------------------

const STATUS_COLORS: Record<string, string> = {
  identified: "#3b82f6",
  assessed: "#6366f1",
  treated: "#22c55e",
  accepted: "#f59e0b",
  closed: "#9ca3af",
};

const DASHBOARD_AUDIT_KEY = ["audit-log", "dashboard"] as const;
const DASHBOARD_NOTIFICATIONS_KEY = ["notifications", "dashboard"] as const;
const DASHBOARD_TASKS_KEY = ["tasks", "dashboard", "my"] as const;

function DashboardPageContent() {
  const t = useTranslations("dashboard");
  const rt = useTranslations("risk.dashboard");
  // [OP-496] Risk status and category were shown as stored.
  const riskT = useTranslations("risk");
  // #FE-HIGH-2: locale-aware date formatter (AGENTS.md DE/EN convention)
  const { formatDate } = useDateFormat();
  // [OP-459] Actions, entity types and task priorities were shown as stored.
  const auditLabel = useAuditLabels();
  const taskT = useTranslations("tasks");
  const tCommon = useTranslations("common");
  const { data: session } = useSession();
  const { isEnabled: ermEnabled } = useModuleConfig("erm");

  // [Wave 7b · OP-080, Shape A] Four occurrences of
  // `react-hooks/set-state-in-effect` were here — four fetches on mount,
  // each with three mirrored state fields (data, loading, error) and a
  // hand-rolled `cancelled` sentinel against writing after unmount. This is
  // exactly the shape the old register justification refers to, and for it
  // `@tanstack/react-query` is the resolution: loading state, error state
  // and cancellation come from the library, which this workspace already
  // carries anyway.
  const queryClient = useQueryClient();

  const {
    data: auditEntries = [],
    isPending: auditLoading,
    isError: auditError,
  } = useQuery<AuditLogEntry[]>({
    queryKey: DASHBOARD_AUDIT_KEY,
    queryFn: async () => {
      const r = await fetch("/api/v1/audit-log?limit=10&actor=user");
      if (!r.ok) throw new Error("Failed");
      return ((await r.json()) as PaginatedResponse<AuditLogEntry>).data;
    },
  });

  const {
    data: notifications = [],
    isPending: notifLoading,
    isError: notifError,
  } = useQuery<NotificationEntry[]>({
    queryKey: DASHBOARD_NOTIFICATIONS_KEY,
    queryFn: async () => {
      const r = await fetch("/api/v1/notifications?limit=5");
      if (!r.ok) throw new Error("Failed");
      return ((await r.json()) as PaginatedResponse<NotificationEntry>).data;
    },
  });

  const {
    data: myTasks = [],
    isPending: tasksLoading,
    isError: tasksError,
  } = useQuery<DashboardTask[]>({
    queryKey: DASHBOARD_TASKS_KEY,
    queryFn: async () => {
      const r = await fetch("/api/v1/tasks?view=my&limit=5");
      if (!r.ok) throw new Error("Failed");
      return ((await r.json()) as PaginatedResponse<DashboardTask>).data;
    },
  });

  // Only query when the ERM module is on. Previously this was done by an `if
  // (!ermEnabled) { setRiskSummaryLoading(false); return; }` in the effect
  // body — one of the four occurrences. `enabled` says the same without
  // setting state; `isPending` stays true while the query is disabled, which
  // is why `ermEnabled` also appears in the derivation of the loading state.
  const { data: riskSummary = null, isPending: riskSummaryPending } =
    useQuery<RiskDashboardSummary | null>({
      queryKey: ["risks", "dashboard-summary"],
      enabled: ermEnabled,
      queryFn: async () => {
        const r = await fetch("/api/v1/risks/dashboard-summary");
        if (!r.ok) throw new Error("Failed");
        return ((await r.json()) as { data: RiskDashboardSummary }).data;
      },
    });
  const riskSummaryLoading = ermEnabled && riskSummaryPending;

  // [OP-451] "Active controls" and "open findings" were derived from risk
  // statuses (treated + closed risks; risks over their appetite). They now
  // come from the controls and findings they name. `null` when the module is
  // off or the user may not read it (the card then shows "—").
  const { data: activeControls = null } = useQuery<number | null>({
    queryKey: ["dashboard", "active-controls"],
    queryFn: async () => {
      const r = await fetch(
        "/api/v1/controls?status=implemented,effective&limit=1",
      );
      if (!r.ok) return null;
      const json = (await r.json()) as { pagination?: { total?: number } };
      return json.pagination?.total ?? null;
    },
  });
  const { data: openFindings = null } = useQuery<number | null>({
    queryKey: ["dashboard", "open-findings"],
    queryFn: async () => {
      const r = await fetch("/api/v1/dashboard/audit-quick-stats");
      if (!r.ok) return null;
      const json = (await r.json()) as { data?: { openFindings?: number } };
      return json.data?.openFindings ?? null;
    },
  });

  // Mark notification as read
  const markAsRead = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/v1/notifications/${id}/read`, {
          method: "PUT",
        });
        if (res.ok) {
          // The query cache IS now the place where the notifications live;
          // it is updated directly instead of a second, mirrored state
          // field.
          queryClient.setQueryData<NotificationEntry[]>(
            DASHBOARD_NOTIFICATIONS_KEY,
            (prev) =>
              prev?.map((n) => (n.id === id ? { ...n, isRead: true } : n)),
          );
        }
      } catch {
        // Silently fail — the user can retry
      }
    },
    [queryClient],
  );

  const userName = session?.user?.name ?? "";
  const { layout } = useLayout();

  // Helper to pass to modern dashboard
  const timeAgoFn = (date: string) => timeAgo(date, t);

  if (layout === "modern") {
    return (
      <ModernDashboard
        userName={userName}
        t={(key: string, values?: Record<string, unknown>) =>
          t(key, values as Record<string, string | number | Date> | undefined)
        }
        rt={(key: string, values?: Record<string, unknown>) =>
          rt(key, values as Record<string, string | number | Date> | undefined)
        }
        ermEnabled={ermEnabled}
        auditEntries={auditEntries}
        auditLoading={auditLoading}
        auditError={auditError}
        notifications={notifications}
        notifLoading={notifLoading}
        notifError={notifError}
        myTasks={myTasks}
        tasksLoading={tasksLoading}
        tasksError={tasksError}
        riskSummary={riskSummary}
        riskSummaryLoading={riskSummaryLoading}
        activeControls={activeControls}
        openFindings={openFindings}
        markAsRead={markAsRead}
        timeAgo={timeAgoFn}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Header ──────────────────────────────────────────────── */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">
          {userName ? t("welcomeUser", { name: userName }) : t("title")}
        </h1>
        <p className="text-sm text-gray-500 mt-1">{t("welcome")}</p>
      </div>

      {/* ── Stat cards ──────────────────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {statCards.map(({ key, icon: Icon, color, accent }) => {
          // Show real data when ERM is enabled
          let displayValue: string | null = null;
          let subtitle: string | null = null;
          // [OP-451] Controls and findings no longer depend on ERM.
          if (key === "activeControls" && activeControls !== null) {
            displayValue = String(activeControls);
          } else if (key === "pendingFindings" && openFindings !== null) {
            displayValue = String(openFindings);
          }
          if (ermEnabled && riskSummary) {
            if (key === "openRisks") {
              // Open = not closed and not accepted; totalRisks counts all.
              displayValue = String(
                riskSummary.totalRisks -
                  (riskSummary.byStatus?.closed ?? 0) -
                  (riskSummary.byStatus?.accepted ?? 0),
              );
              subtitle =
                riskSummary.appetiteExceededCount > 0
                  ? t("widgets.appetiteExceeded", {
                      count: riskSummary.appetiteExceededCount,
                    })
                  : null;
            } else if (key === "complianceScore") {
              const total = riskSummary.totalRisks;
              const closed = riskSummary.byStatus?.closed ?? 0;
              const accepted = riskSummary.byStatus?.accepted ?? 0;
              if (total === 0) {
                displayValue = "—";
                subtitle = t("widgets.complianceScoreEmpty");
              } else {
                const score = Math.round(((closed + accepted) / total) * 100);
                displayValue = `${score}%`;
                // Make the formula explicit in a non-error subtitle so a 0 %
                // reading isn't read as "everything is broken" (QA-010).
                subtitle = `${closed + accepted}/${total} ${t("risk.detail.statuses.closed").toLowerCase()}+${t("risk.detail.statuses.accepted").toLowerCase()}`;
              }
            }
          }

          // The compliance-score card explains its formula on hover so a
          // 0 % reading isn't read as a system error (QA-010). Native title=
          // wasn't visible enough in headless QA tests, so the hint is now
          // a discoverable Info icon next to the label that opens a real
          // Radix tooltip on hover/focus.
          const isComplianceScore = key === "complianceScore";

          return (
            <div
              key={key}
              className={`bg-white rounded-lg border border-gray-200 border-l-4 ${accent} p-5 flex items-start gap-4 shadow-sm`}
            >
              <div className={`p-2.5 rounded-lg ${color}`}>
                <Icon size={20} />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-500 truncate flex items-center gap-1.5">
                  {t(`widgets.${key}`)}
                  {isComplianceScore && (
                    <TooltipProvider delayDuration={150}>
                      <UiTooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            aria-label={t("widgets.complianceScoreFormula")}
                            className="text-gray-400 hover:text-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-200 rounded-full"
                          >
                            <Info size={14} />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent
                          side="bottom"
                          className="max-w-xs text-xs"
                        >
                          {t("widgets.complianceScoreFormula")}
                        </TooltipContent>
                      </UiTooltip>
                    </TooltipProvider>
                  )}
                </p>
                {displayValue ? (
                  <>
                    <p className="text-2xl font-bold text-gray-900 mt-1">
                      {displayValue}
                    </p>
                    {subtitle && (
                      <p
                        className={
                          isComplianceScore
                            ? "text-xs text-gray-500 mt-1"
                            : "text-xs text-red-500 mt-1"
                        }
                      >
                        {subtitle}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-2xl font-bold text-gray-400 dark:text-gray-500 mt-1">
                    &mdash;
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Widgets grid ────────────────────────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* ── Recent Changes (real data) ────────────────────────── */}
        <div className="bg-white rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center gap-2 px-5 py-4 border-b border-gray-100">
            <History size={18} className="text-gray-600" />
            <h2 className="text-sm font-semibold text-gray-900">
              {t("widgets.recentChanges")}
            </h2>
          </div>

          <div className="p-5">
            {auditLoading ? (
              <div className="flex items-center justify-center h-48">
                <Loader2 size={20} className="animate-spin text-gray-400" />
              </div>
            ) : auditError ? (
              <div className="flex flex-col items-center justify-center h-48 text-gray-400">
                <FileText size={32} className="mb-2" />
                <p className="text-sm">{t("recentChanges.error")}</p>
              </div>
            ) : auditEntries.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 text-gray-400">
                <Inbox size={32} className="mb-2" />
                <p className="text-sm">{t("recentChanges.empty")}</p>
              </div>
            ) : (
              <ul className="space-y-1">
                {auditEntries.map((entry) => {
                  const actionDef =
                    actionIcons[entry.action] ?? actionIcons.update;
                  const ActionIcon = actionDef.icon;
                  return (
                    <li
                      key={entry.id}
                      className="flex items-start gap-3 rounded-md px-2 py-2.5 hover:bg-gray-50 transition-colors"
                    >
                      <div
                        className={`mt-0.5 p-1.5 rounded-md ${actionDef.color}`}
                      >
                        <ActionIcon size={14} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm text-gray-700 leading-snug">
                          <span className="font-medium text-gray-900">
                            {entry.userName ??
                              entry.userEmail ??
                              tCommon("common.systemActor")}
                          </span>{" "}
                          <span className="text-gray-500">
                            {auditLabel.action(entry.action)}
                          </span>{" "}
                          <span className="text-gray-600">
                            {auditLabel.entity(entry.entityType)}
                          </span>
                          {entry.entityTitle && (
                            <>
                              {" "}
                              <span className="font-medium text-gray-800">
                                &ldquo;{entry.entityTitle}&rdquo;
                              </span>
                            </>
                          )}
                        </p>
                        <p className="text-xs text-gray-400 mt-0.5">
                          <Clock
                            size={11}
                            className="inline-block mr-1 -mt-0.5"
                          />
                          {timeAgo(entry.createdAt, t)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* ── Notifications (real data) ─────────────────────────── */}
        <div className="bg-white rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center gap-2 px-5 py-4 border-b border-gray-100">
            <Bell size={18} className="text-amber-600" />
            <h2 className="text-sm font-semibold text-gray-900">
              {t("widgets.notifications")}
            </h2>
          </div>

          <div className="p-5">
            {notifLoading ? (
              <div className="flex items-center justify-center h-48">
                <Loader2 size={20} className="animate-spin text-gray-400" />
              </div>
            ) : notifError ? (
              <div className="flex flex-col items-center justify-center h-48 text-gray-400">
                <Bell size={32} className="mb-2" />
                <p className="text-sm">{t("notifications.error")}</p>
              </div>
            ) : notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 text-gray-400">
                <Inbox size={32} className="mb-2" />
                <p className="text-sm">{t("notifications.empty")}</p>
              </div>
            ) : (
              <ul className="space-y-1">
                {/* [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] The <li> carried
                    role="button", which strips the list semantics the <ul>
                    exists for — a screen reader stops announcing "list, 5
                    items". The row keeps its <li>, and the action moved into a
                    real <button> inside it. Space also activates it now;
                    before, only Enter did. */}
                {notifications.map((notif) => (
                  <li
                    key={notif.id}
                    className={`rounded-md transition-colors ${
                      notif.isRead
                        ? "opacity-60 hover:bg-gray-50"
                        : "bg-amber-50/50 hover:bg-amber-50"
                    }`}
                  >
                    <button
                      type="button"
                      disabled={notif.isRead}
                      onClick={() => !notif.isRead && markAsRead(notif.id)}
                      className="flex w-full items-start gap-3 px-2 py-2.5 text-left cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
                    >
                      <div className="mt-0.5">
                        {notif.isRead ? (
                          <CheckCircle2
                            size={16}
                            className="text-gray-400 dark:text-gray-500"
                          />
                        ) : (
                          <div className="h-2 w-2 mt-1.5 rounded-full bg-amber-500" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 leading-snug truncate">
                          {notif.title}
                        </p>
                        {notif.message && (
                          <p className="text-xs text-gray-500 mt-0.5 line-clamp-2">
                            {notif.message}
                          </p>
                        )}
                        <p className="text-xs text-gray-400 mt-1">
                          <Clock
                            size={11}
                            className="inline-block mr-1 -mt-0.5"
                          />
                          {timeAgo(notif.createdAt, t)}
                          {!notif.isRead && (
                            <span className="ml-2 text-amber-600 font-medium">
                              {t("notifications.markRead")}
                            </span>
                          )}
                        </p>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* ── My Tasks (real data) ──────────────────────────────── */}
        <div className="bg-white rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
            <div className="flex items-center gap-2">
              <ListTodo size={18} className="text-indigo-600" />
              <h2 className="text-sm font-semibold text-gray-900">
                {t("widgets.myTasks")}
              </h2>
            </div>
            <Link
              href="/tasks"
              className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-medium"
            >
              {t("myTasks.viewAll")}
              <ArrowRight size={12} />
            </Link>
          </div>

          <div className="p-5">
            {tasksLoading ? (
              <div className="flex items-center justify-center h-48">
                <Loader2 size={20} className="animate-spin text-gray-400" />
              </div>
            ) : tasksError ? (
              <div className="flex flex-col items-center justify-center h-48 text-gray-400">
                <ListTodo size={32} className="mb-2" />
                <p className="text-sm">{t("myTasks.error")}</p>
              </div>
            ) : myTasks.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-48 text-gray-400">
                <ListTodo
                  size={32}
                  className="mb-2 text-gray-400 dark:text-gray-500"
                />
                <p className="text-sm font-medium text-gray-500">
                  {t("myTasks.empty")}
                </p>
              </div>
            ) : (
              <ul className="space-y-1">
                {myTasks.map((task) => {
                  const dueDateClass = (() => {
                    if (!task.dueDate) return "text-gray-400";
                    const diffDays =
                      (new Date(task.dueDate).getTime() - Date.now()) /
                      (1000 * 60 * 60 * 24);
                    if (diffDays < 0) return "text-red-600 font-medium";
                    if (diffDays <= 3) return "text-orange-600 font-medium";
                    return "text-gray-500";
                  })();
                  const priorityColor: Record<string, string> = {
                    critical:
                      "bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-300",
                    high: "bg-orange-100 text-orange-900 dark:bg-orange-900/40 dark:text-orange-300",
                    medium:
                      "bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-300",
                    low: "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
                  };
                  return (
                    <li key={task.id}>
                      <Link
                        href={`/tasks/${task.id}`}
                        className="flex items-center gap-3 rounded-md px-2 py-2.5 hover:bg-gray-50 transition-colors"
                      >
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-gray-900 truncate">
                            {task.title}
                          </p>
                          {task.dueDate && (
                            <p className={`text-xs mt-0.5 ${dueDateClass}`}>
                              <Clock
                                size={11}
                                className="inline-block mr-1 -mt-0.5"
                              />
                              {formatDate(task.dueDate)}
                            </p>
                          )}
                        </div>
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${priorityColor[task.priority] ?? ""}`}
                        >
                          {taskT(`priorities.${task.priority}`)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {/* ── Upcoming Audits (placeholder) ─────────────────────── */}
        <div className="bg-white rounded-lg border border-gray-200 shadow-sm">
          <div className="flex items-center gap-2 px-5 py-4 border-b border-gray-100">
            <Calendar size={18} className="text-purple-600" />
            <h2 className="text-sm font-semibold text-gray-900">
              {t("widgets.upcomingAudits")}
            </h2>
          </div>

          <div className="flex flex-col items-center justify-center h-48 px-5 text-gray-400">
            <Calendar
              size={32}
              className="mb-2 text-gray-400 dark:text-gray-500"
            />
            <p className="text-sm font-medium text-gray-500">
              {t("upcomingAudits.empty")}
            </p>
          </div>
        </div>
      </div>

      {/* ── Risk Management Section (ERM module) ──────────────── */}
      {ermEnabled && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldAlert size={20} className="text-orange-600" />
              <h2 className="text-lg font-bold text-gray-900">
                {rt("sectionTitle")}
              </h2>
            </div>
            <Link
              href="/risks"
              className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-medium"
            >
              {rt("riskTitle")} <ArrowRight size={12} />
            </Link>
          </div>

          {riskSummaryLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 size={20} className="animate-spin text-gray-400" />
            </div>
          ) : !riskSummary ? (
            <div className="flex flex-col items-center justify-center py-12 text-gray-400">
              <ShieldAlert
                size={32}
                className="mb-2 text-gray-400 dark:text-gray-500"
              />
              <p className="text-sm">{rt("noRisks")}</p>
            </div>
          ) : (
            <>
              {/* Risk stat cards row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {/* Total Risks */}
                <div className="bg-white rounded-lg border border-gray-200 border-l-4 border-l-blue-400 p-5 shadow-sm">
                  <p className="text-sm font-medium text-gray-500">
                    {rt("totalRisks")}
                  </p>
                  <p className="text-3xl font-bold text-gray-900 mt-1">
                    {riskSummary.totalRisks}
                  </p>
                </div>

                {/* Appetite Exceeded */}
                <div
                  className={`bg-white rounded-lg border border-gray-200 border-l-4 ${riskSummary.appetiteExceededCount > 0 ? "border-l-red-500" : "border-l-green-400"} p-5 shadow-sm`}
                >
                  <p className="text-sm font-medium text-gray-500">
                    {rt("appetiteExceeded")}
                  </p>
                  <p
                    className={`text-3xl font-bold mt-1 ${riskSummary.appetiteExceededCount > 0 ? "text-red-600" : "text-green-600"}`}
                  >
                    {riskSummary.appetiteExceededCount}
                  </p>
                  {riskSummary.appetiteExceededCount > 0 && (
                    <p className="text-xs text-red-500 mt-1 flex items-center gap-1">
                      <AlertTriangle size={11} />
                      {rt("appetiteWarning")}
                    </p>
                  )}
                </div>

                {/* KRI Status */}
                <div className="bg-white rounded-lg border border-gray-200 border-l-4 border-l-amber-400 p-5 shadow-sm">
                  <p className="text-sm font-medium text-gray-500">
                    {rt("kriStatus")}
                  </p>
                  <div className="flex items-center gap-4 mt-2">
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded-full bg-green-500" />
                      <span className="text-lg font-bold text-gray-900">
                        {riskSummary.kriSummary.green}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded-full bg-yellow-400" />
                      <span className="text-lg font-bold text-gray-900">
                        {riskSummary.kriSummary.yellow}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded-full bg-red-500" />
                      <span className="text-lg font-bold text-gray-900">
                        {riskSummary.kriSummary.red}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              {/* Risk widgets row */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Compact Heat Map */}
                <div className="bg-white rounded-lg border border-gray-200 shadow-sm">
                  <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                    <h3 className="text-sm font-semibold text-gray-900">
                      {rt("heatMap")}
                    </h3>
                    <Link
                      href="/risks"
                      className="text-xs text-blue-600 hover:text-blue-800"
                    >
                      {rt("viewFullHeatMap")}
                    </Link>
                  </div>
                  <div className="p-5 flex justify-center">
                    <DashboardHeatMap cells={riskSummary.heatMapCells} />
                  </div>
                </div>

                {/* Status Distribution Donut */}
                <div className="bg-white rounded-lg border border-gray-200 shadow-sm">
                  <div className="px-5 py-4 border-b border-gray-100">
                    <h3 className="text-sm font-semibold text-gray-900">
                      {rt("statusDistribution")}
                    </h3>
                  </div>
                  <div className="p-5">
                    {Object.keys(riskSummary.byStatus).length === 0 ? (
                      <div className="flex items-center justify-center h-[200px] text-sm text-gray-400">
                        {rt("noRisks")}
                      </div>
                    ) : (
                      <div className="flex items-center gap-4">
                        <ResponsiveContainer width={160} height={160}>
                          <PieChart>
                            <Pie
                              data={Object.entries(riskSummary.byStatus).map(
                                ([name, value]) => ({
                                  name: enumLabel(riskT, "status", name),
                                  value,
                                }),
                              )}
                              cx="50%"
                              cy="50%"
                              innerRadius={40}
                              outerRadius={70}
                              dataKey="value"
                              stroke="none"
                            >
                              {Object.entries(riskSummary.byStatus).map(
                                ([status]) => (
                                  <Cell
                                    key={status}
                                    fill={STATUS_COLORS[status] ?? "#d1d5db"}
                                  />
                                ),
                              )}
                            </Pie>
                            <Tooltip
                              contentStyle={{
                                fontSize: "12px",
                                padding: "4px 8px",
                              }}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="space-y-1.5">
                          {Object.entries(riskSummary.byStatus).map(
                            ([status, count]) => (
                              <div
                                key={status}
                                className="flex items-center gap-2 text-xs"
                              >
                                <span
                                  className="w-2.5 h-2.5 rounded-sm"
                                  style={{
                                    backgroundColor:
                                      STATUS_COLORS[status] ?? "#d1d5db",
                                  }}
                                />
                                <span className="text-gray-600">
                                  {enumLabel(riskT, "status", status)}
                                </span>
                                <span className="font-semibold text-gray-900">
                                  {count}
                                </span>
                              </div>
                            ),
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Top 5 Risks by Score */}
                <div className="bg-white rounded-lg border border-gray-200 shadow-sm">
                  <div className="px-5 py-4 border-b border-gray-100">
                    <h3 className="text-sm font-semibold text-gray-900">
                      {rt("topRisks")}
                    </h3>
                  </div>
                  <div className="p-5">
                    {riskSummary.top10Risks.length === 0 ? (
                      <div className="flex items-center justify-center h-[200px] text-sm text-gray-400">
                        {rt("noRisks")}
                      </div>
                    ) : (
                      <ul className="space-y-1">
                        {riskSummary.top10Risks.slice(0, 5).map((risk) => {
                          const score = risk.riskScoreResidual;
                          const scoreColor =
                            score != null && score >= 20
                              ? "bg-red-100 text-red-900"
                              : score != null && score >= 15
                                ? "bg-orange-100 text-orange-900"
                                : score != null && score >= 10
                                  ? "bg-yellow-100 text-yellow-900"
                                  : "bg-blue-100 text-blue-900";

                          return (
                            <li key={risk.id}>
                              <Link
                                href={`/risks/${risk.id}`}
                                className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-gray-50 transition-colors"
                              >
                                <span
                                  className={`inline-flex items-center justify-center w-8 h-8 rounded-lg text-xs font-bold ${scoreColor}`}
                                >
                                  {score ?? "-"}
                                </span>
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm font-medium text-gray-900 truncate">
                                    {risk.title}
                                  </p>
                                  <p className="text-xs text-gray-400">
                                    {enumLabel(
                                      riskT,
                                      "category",
                                      risk.riskCategory,
                                    )}
                                  </p>
                                </div>
                                {risk.riskAppetiteExceeded && (
                                  <AlertTriangle
                                    size={14}
                                    className="text-red-500 flex-shrink-0"
                                  />
                                )}
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function DashboardPage() {
  return (
    <>
      <ModuleTabNav />
      <DashboardPageContent />
    </>
  );
}
