"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, Plus, Calendar, List } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { BcExercise } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";

const TYPE_COLORS: Record<string, string> = {
  tabletop: "bg-blue-100 text-blue-900",
  walkthrough: "bg-green-100 text-green-900",
  functional: "bg-yellow-100 text-yellow-900",
  full_simulation: "bg-red-100 text-red-900",
};

const STATUS_COLORS: Record<string, string> = {
  planned: "bg-gray-100 text-gray-700",
  preparation: "bg-blue-100 text-blue-900",
  executing: "bg-orange-100 text-orange-900",
  evaluation: "bg-yellow-100 text-yellow-900",
  completed: "bg-green-100 text-green-900",
  cancelled: "bg-red-100 text-red-900",
};

const RESULT_COLORS: Record<string, string> = {
  successful: "bg-green-100 text-green-900",
  partially_successful: "bg-yellow-100 text-yellow-900",
  failed: "bg-red-100 text-red-900",
};

export default function ExerciseListPage() {
  return (
    <ModuleGate moduleKey="bcms">
      <ModuleTabNav />
      <ExerciseListInner />
    </ModuleGate>
  );
}

function ExerciseListInner() {
  const t = useTranslations("bcms");
  const router = useRouter();
  const { formatDate, formatDay } = useDateFormat();
  const [viewMode, setViewMode] = useState<"list" | "calendar">("list");
  const [showCreate, setShowCreate] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newType, setNewType] = useState("tabletop");
  // [OP-397] Scenario template with timed injects.
  const [newScenario, setNewScenario] = useState("");
  const locale = useLocale();
  const { data: scenarios = [] } = useQuery<
    Array<{ id: string; name: Record<string, string> }>
  >({
    queryKey: ["bcms", "exercise-scenarios"],
    queryFn: async () => {
      const res = await fetch("/api/v1/bcms/exercise-scenarios");
      if (!res.ok) return [];
      return ((await res.json()).data ?? []) as Array<{
        id: string;
        name: Record<string, string>;
      }>;
    },
  });
  const [newDate, setNewDate] = useState("");
  const [creating, setCreating] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const { data: items = [], isPending: loading } = useQuery<BcExercise[]>({
    queryKey: ["bcms", "exercises"],
    queryFn: async () => {
      const res = await fetch("/api/v1/bcms/exercises?limit=100");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as BcExercise[];
    },
  });

  const handleCreate = async () => {
    if (!newTitle.trim() || !newDate) return;
    setCreating(true);
    try {
      const res = await fetch("/api/v1/bcms/exercises", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: newTitle,
          exerciseType: newType,
          plannedDate: newDate,
          scenarioId: newScenario || undefined,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        router.push(`/bcms/exercises/${json.data.id}`);
      }
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  // Calendar view: group by month
  const byMonth: Record<string, BcExercise[]> = {};
  for (const ex of items) {
    const month = ex.plannedDate.substring(0, 7); // YYYY-MM
    if (!byMonth[month]) byMonth[month] = [];
    byMonth[month].push(ex);
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">
          {t("exercise.title")}
        </h1>
        <div className="flex gap-2">
          <div className="flex rounded-md border border-gray-200">
            <button
              onClick={() => setViewMode("calendar")}
              className={`px-3 py-1.5 text-sm ${viewMode === "calendar" ? "bg-blue-50 text-blue-600" : "text-gray-500"}`}
            >
              <Calendar size={14} />
            </button>
            <button
              onClick={() => setViewMode("list")}
              className={`px-3 py-1.5 text-sm ${viewMode === "list" ? "bg-blue-50 text-blue-600" : "text-gray-500"}`}
            >
              <List size={14} />
            </button>
          </div>
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={14} className="mr-1" /> {t("exercise.create")}
          </Button>
        </div>
      </div>

      {showCreate && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t("common.name")}
              className="rounded-md border border-gray-300 px-3 py-2 text-sm"
            />
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value)}
              className="rounded-md border border-gray-300 px-3 py-2 text-sm"
            >
              {["tabletop", "walkthrough", "functional", "full_simulation"].map(
                (et) => (
                  <option key={et} value={et}>
                    {t(`exercise.type.${et}`)}
                  </option>
                ),
              )}
            </select>
            <select
              value={newScenario}
              onChange={(e) => setNewScenario(e.target.value)}
              aria-label={t("exercise.injects.scenario")}
              className="rounded-md border border-gray-300 px-3 py-2 text-sm"
            >
              <option value="">{t("exercise.injects.noScenarioOption")}</option>
              {scenarios.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.name[locale] ?? sc.name.de ?? sc.name.en}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="rounded-md border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <Button onClick={handleCreate} disabled={creating}>
              {creating ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                t("common.create")
              )}
            </Button>
            <Button variant="outline" onClick={() => setShowCreate(false)}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <p className="text-center text-gray-400 py-12">{t("exercise.empty")}</p>
      ) : viewMode === "list" ? (
        <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-gray-600">
                  {t("common.name")}
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">
                  {t("exercise.type.label")}
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">
                  {t("exercise.plannedDate")}
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">
                  {t("common.status")}
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">
                  {t("exercise.result.label")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {items.map((ex) => (
                <tr
                  key={ex.id}
                  className="hover:bg-gray-50 cursor-pointer transition-colors"
                  onClick={() => router.push(`/bcms/exercises/${ex.id}`)}
                >
                  <td className="px-4 py-3 font-medium">
                    <Link
                      href={`/bcms/exercises/${ex.id}`}
                      className="text-blue-700 hover:text-blue-900"
                    >
                      {ex.title}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant="outline"
                      className={TYPE_COLORS[ex.exerciseType]}
                    >
                      {t(`exercise.type.${ex.exerciseType}`)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {formatDay(ex.plannedDate)}
                  </td>
                  <td className="px-4 py-3">
                    <Badge
                      variant="outline"
                      className={STATUS_COLORS[ex.status]}
                    >
                      {t(`exercise.status.${ex.status}`)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3">
                    {ex.overallResult ? (
                      <Badge
                        variant="outline"
                        className={RESULT_COLORS[ex.overallResult]}
                      >
                        {t(`exercise.result.${ex.overallResult}`)}
                      </Badge>
                    ) : (
                      <span className="text-gray-400">-</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        /* Calendar view */
        <div className="space-y-4">
          {Object.entries(byMonth)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([month, exercises]) => (
              <div
                key={month}
                className="rounded-lg border border-gray-200 bg-white p-4"
              >
                <h3 className="text-sm font-semibold text-gray-700 mb-3">
                  {formatDate(month + "-01", {
                    year: "numeric",
                    month: "long",
                  })}
                </h3>
                <div className="space-y-2">
                  {exercises.map((ex) => (
                    <Link
                      key={ex.id}
                      href={`/bcms/exercises/${ex.id}`}
                      className="w-full flex items-center justify-between rounded-lg bg-gray-50 px-4 py-2 hover:bg-blue-50 cursor-pointer transition-colors text-left"
                    >
                      <div className="flex items-center gap-2">
                        <Badge
                          variant="outline"
                          className={
                            TYPE_COLORS[ex.exerciseType] + " text-[10px]"
                          }
                        >
                          {t(`exercise.type.${ex.exerciseType}`)}
                        </Badge>
                        <span className="text-sm font-medium text-blue-700 hover:text-blue-900">
                          {ex.title}
                        </span>
                      </div>
                      <span className="text-xs text-gray-500">
                        {formatDay(ex.plannedDate)}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Legend */}
      <div className="flex gap-4 text-xs text-gray-500">
        {["tabletop", "walkthrough", "functional", "full_simulation"].map(
          (et) => (
            <div key={et} className="flex items-center gap-1">
              <span
                className={`w-3 h-3 rounded-full ${TYPE_COLORS[et].split(" ")[0]}`}
              />
              {t(`exercise.type.${et}`)}
            </div>
          ),
        )}
      </div>
    </div>
  );
}
