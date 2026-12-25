"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, RefreshCcw, Shield, Filter } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { WbCaseListItem } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";

export default function WbCasesPage() {
  return (
    <ModuleGate moduleKey="whistleblowing">
      <CaseListInner />
    </ModuleGate>
  );
}

const STATUS_COLORS: Record<string, string> = {
  received: "bg-gray-100 text-gray-700",
  acknowledged: "bg-blue-100 text-blue-900",
  investigating: "bg-yellow-100 text-yellow-900",
  resolved: "bg-green-100 text-green-900",
  closed: "bg-gray-200 text-gray-600",
};

const PRIORITY_COLORS: Record<string, string> = {
  critical: "bg-red-100 text-red-900",
  high: "bg-orange-100 text-orange-900",
  medium: "bg-yellow-100 text-yellow-900",
  low: "bg-gray-100 text-gray-600",
};

const CATEGORY_COLORS: Record<string, string> = {
  fraud: "bg-red-100 text-red-900",
  corruption: "bg-orange-100 text-orange-900",
  discrimination: "bg-purple-100 text-purple-900",
  privacy: "bg-violet-100 text-violet-900",
  environmental: "bg-green-100 text-green-900",
  health_safety: "bg-amber-100 text-amber-900",
  other: "bg-gray-100 text-gray-600",
};

function deadlineBadge(
  overdueLabel: string,
  deadline: string,
  completedAt?: string | null,
): React.ReactNode {
  if (completedAt) {
    return <Badge className="bg-green-100 text-green-900 text-xs">OK</Badge>;
  }
  const days = Math.ceil(
    (new Date(deadline).getTime() - Date.now()) / (1000 * 60 * 60 * 24),
  );
  if (days < 0) {
    return (
      <Badge className="bg-red-100 text-red-900 text-xs">{overdueLabel}</Badge>
    );
  }
  if (days <= 3) {
    return (
      <Badge className="bg-yellow-100 text-yellow-900 text-xs">{days}d</Badge>
    );
  }
  return <Badge className="bg-green-100 text-green-900 text-xs">{days}d</Badge>;
}

function CaseListInner() {
  const t = useTranslations("whistleblowing");
  const router = useRouter();
  const { formatDate } = useDateFormat();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [priorityFilter, setPriorityFilter] = useState<string>("");

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). Page and filters are part of the key; a
  // non-ok response yields an empty list, as before.
  const {
    data: bundle,
    isPending: loading,
    refetch,
  } = useQuery<{ cases: WbCaseListItem[]; total: number }>({
    queryKey: ["whistleblowing", "cases", page, statusFilter, priorityFilter],
    queryFn: async () => {
      const params = new URLSearchParams({ page: String(page), limit: "20" });
      if (statusFilter) params.set("status", statusFilter);
      if (priorityFilter) params.set("priority", priorityFilter);

      const res = await fetch(`/api/v1/whistleblowing/cases?${params}`);
      if (!res.ok) return { cases: [], total: 0 };
      const json = await res.json();
      return {
        cases: (json.data ?? []) as WbCaseListItem[],
        total: (json.pagination?.total ?? 0) as number,
      };
    },
  });
  const cases = bundle?.cases ?? [];
  const total = bundle?.total ?? 0;

  const fetchCases = useCallback(async () => {
    await refetch();
  }, [refetch]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">{t("title")}</h1>
          <p className="text-sm text-gray-500 mt-1">{t("subtitle")}</p>
        </div>
        <Button variant="outline" size="sm" onClick={fetchCases}>
          <RefreshCcw className="h-4 w-4 mr-2" />
          {t("refresh")}
        </Button>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-3">
        <Filter className="h-4 w-4 text-gray-400" />
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="text-sm border border-gray-300 rounded-md px-3 py-1.5"
        >
          <option value="">{t("allStatuses")}</option>
          <option value="received">{t("status.received")}</option>
          <option value="acknowledged">{t("status.acknowledged")}</option>
          <option value="investigating">{t("status.investigating")}</option>
          <option value="resolved">{t("status.resolved")}</option>
          <option value="closed">{t("status.closed")}</option>
        </select>
        <select
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value);
            setPage(1);
          }}
          className="text-sm border border-gray-300 rounded-md px-3 py-1.5"
        >
          <option value="">{t("allPriorities")}</option>
          <option value="critical">{t("priority.critical")}</option>
          <option value="high">{t("priority.high")}</option>
          <option value="medium">{t("priority.medium")}</option>
          <option value="low">{t("priority.low")}</option>
        </select>
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
        </div>
      ) : cases.length === 0 ? (
        <div className="text-center py-16">
          <Shield className="h-12 w-12 text-gray-400 mx-auto mb-4" />
          <p className="text-gray-500">{t("noCases")}</p>
        </div>
      ) : (
        <div className="bg-white border border-gray-200 rounded-xl overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                <th className="text-left text-xs font-medium text-gray-500 px-4 py-3">
                  {t("caseNumber")}
                </th>
                <th className="text-left text-xs font-medium text-gray-500 px-4 py-3">
                  {t("category")}
                </th>
                <th className="text-left text-xs font-medium text-gray-500 px-4 py-3">
                  {t("statusLabel")}
                </th>
                <th className="text-left text-xs font-medium text-gray-500 px-4 py-3">
                  {t("priorityLabel")}
                </th>
                <th className="text-left text-xs font-medium text-gray-500 px-4 py-3">
                  {t("submitted")}
                </th>
                <th className="text-left text-xs font-medium text-gray-500 px-4 py-3">
                  {t("sla7d")}
                </th>
                <th className="text-left text-xs font-medium text-gray-500 px-4 py-3">
                  {t("sla3m")}
                </th>
                <th className="text-left text-xs font-medium text-gray-500 px-4 py-3">
                  {t("assignee")}
                </th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c) => (
                <tr
                  key={c.id}
                  className="border-b border-gray-100 hover:bg-gray-50 cursor-pointer transition"
                  onClick={() => router.push(`/whistleblowing/cases/${c.id}`)}
                >
                  <td className="px-4 py-3">
                    <Link
                      href={`/whistleblowing/cases/${c.id}`}
                      className="text-sm font-medium text-blue-600 hover:underline"
                    >
                      {c.caseNumber}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      className={`text-xs ${CATEGORY_COLORS[c.category] ?? ""}`}
                    >
                      {t(`cat.${c.category}`)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      className={`text-xs ${STATUS_COLORS[c.status] ?? ""}`}
                    >
                      {t(`status.${c.status}`)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      className={`text-xs ${PRIORITY_COLORS[c.priority] ?? ""}`}
                    >
                      {t(`priority.${c.priority}`)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-600">
                    {formatDate(c.submittedAt)}
                  </td>
                  <td className="px-4 py-3">
                    {deadlineBadge(
                      t("overdue"),
                      c.acknowledgeDeadline,
                      c.acknowledgedAt,
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {deadlineBadge(t("overdue"), c.responseDeadline)}
                  </td>
                  <td className="px-4 py-3 text-sm text-gray-600">
                    {c.assignedToName ?? "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {total > 20 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-gray-500">
            {t("showing")} {(page - 1) * 20 + 1}-{Math.min(page * 20, total)}{" "}
            {t("of")} {total}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              {t("prev")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page * 20 >= total}
              onClick={() => setPage(page + 1)}
            >
              {t("next")}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
