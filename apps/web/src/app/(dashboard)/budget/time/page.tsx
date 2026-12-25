"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDateFormat } from "@/lib/format-date";
import { useTranslations } from "next-intl";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Loader2,
  RefreshCcw,
  ArrowLeft,
  Plus,
  CalendarDays,
  List,
  Clock,
  Pencil,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import type { GrcTimeEntry, GrcArea } from "@grc/shared";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

const GRC_AREAS: GrcArea[] = [
  "erm",
  "isms",
  "ics",
  "dpms",
  "audit",
  "tprm",
  "bcms",
  "esg",
  "general",
];

const AREA_COLORS: Record<GrcArea, string> = {
  erm: "bg-red-200",
  isms: "bg-blue-200",
  ics: "bg-green-200",
  dpms: "bg-purple-200",
  audit: "bg-yellow-200",
  tprm: "bg-orange-200",
  bcms: "bg-teal-200",
  esg: "bg-emerald-200",
  general: "bg-gray-200",
};

interface DeptAnalysisRow {
  // [OP-471] null: hours of users without a department.
  department: string | null;
  areas: Record<GrcArea, number>;
  totalHours: number;
  calculatedCost: number;
}

export default function TimeTrackingPage() {
  // [ARCTOS-FULL-2026-08-31 · OP-070] Fixed `de-DE` formatting in a
  // translated page — `lib/format-date.ts` (FE-HIGH-2) exists exactly
  // for that and was not wired up here.
  const {
    locale: numberLocale,
    formatDay: fmtDay,
    formatNumber,
  } = useDateFormat();
  // [OP-477] Hours and days in the reader's locale (2,5 h / 27.10.2026),
  // not as `toFixed` and ISO strings.
  const fmtHours = (n: number) =>
    formatNumber(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const t = useTranslations("budget");
  const apiErrorMessage = useApiErrorMessage();
  const router = useRouter();
  const [view, setView] = useState<"calendar" | "list">("list");
  const [showCreate, setShowCreate] = useState(false);

  // Create form state
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [newHours, setNewHours] = useState("1");
  const [newArea, setNewArea] = useState<GrcArea>("general");
  const [newDescription, setNewDescription] = useState("");
  // [OP-477] The form also corrects an entry: `editingId` set means PATCH.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const { data: session } = useSession();
  const currentOrgId =
    session?.user?.currentOrgId ?? session?.user?.roles?.[0]?.orgId;
  // Same rule as budget/time/[id]: own entries, or every entry for the
  // budget owners. Auditors see all entries but change none.
  const editsAll =
    session?.user?.roles?.some(
      (r) =>
        r.orgId === currentOrgId &&
        (r.role === "admin" || r.role === "risk_manager"),
    ) ?? false;
  const canChange = (entry: GrcTimeEntry) =>
    editsAll || entry.userId === session?.user?.id;
  const [creating, setCreating] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). Time entries and
  // department analysis always ran together and are read together,
  // hence one query with one result object. A non-ok response
  // yields an empty list as before.
  const {
    data: timeData,
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<{ entries: GrcTimeEntry[]; deptAnalysis: DeptAnalysisRow[] }>({
    queryKey: ["budget", "time"],
    queryFn: async () => {
      const [eRes, dRes] = await Promise.all([
        // [OP-471] The list's default page is 20 entries; the totals above
        // are summed over what is listed.
        fetch("/api/v1/budget/time?limit=100"),
        fetch("/api/v1/budget/time/department-analysis"),
      ]);
      let entries: GrcTimeEntry[] = [];
      let deptAnalysis: DeptAnalysisRow[] = [];
      if (eRes.ok) {
        const json = await eRes.json();
        entries = (json.data ?? []) as GrcTimeEntry[];
      }
      if (dRes.ok) {
        const json = await dRes.json();
        deptAnalysis = (json.data ?? []) as DeptAnalysisRow[];
      }
      return { entries, deptAnalysis };
    },
  });
  const entries = timeData?.entries ?? [];
  const deptAnalysis = timeData?.deptAnalysis ?? [];

  const fetchEntries = useCallback(async () => {
    await refetch();
  }, [refetch]);

  /** [OP-506] A failed write in the reader's language, else the page text. */
  const failure = async (res: Response, fallback: string) =>
    apiErrorMessage(await apiErrorFromResponse(res), fallback);

  const resetForm = () => {
    setShowCreate(false);
    setEditingId(null);
    setFormError(null);
    setNewDate(new Date().toISOString().slice(0, 10));
    setNewHours("1");
    setNewArea("general");
    setNewDescription("");
  };

  const startEdit = (entry: GrcTimeEntry) => {
    setEditingId(entry.id);
    setFormError(null);
    setRowError(null);
    setNewDate(entry.date);
    setNewHours(String(Number(entry.hours)));
    setNewArea(entry.grcArea);
    setNewDescription(entry.description ?? "");
    setShowCreate(true);
  };

  const handleSave = async () => {
    setCreating(true);
    setFormError(null);
    try {
      const res = editingId
        ? await fetch(`/api/v1/budget/time/${editingId}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              date: newDate,
              hours: newHours,
              grcArea: newArea,
              description: newDescription || null,
            }),
          })
        : await fetch("/api/v1/budget/time", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              date: newDate,
              hours: newHours,
              grcArea: newArea,
              description: newDescription || undefined,
            }),
          });
      if (!res.ok) {
        setFormError(await failure(res, t("time.saveFailed")));
        return;
      }
      resetForm();
      await fetchEntries();
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (id: string) => {
    setRowError(null);
    const res = await fetch(`/api/v1/budget/time/${id}`, {
      method: "DELETE",
    });
    setConfirmDeleteId(null);
    if (!res.ok) {
      setRowError(await failure(res, t("time.deleteFailed")));
      return;
    }
    if (editingId === id) resetForm();
    await fetchEntries();
  };

  const totalHours = entries.reduce((sum, e) => sum + Number(e.hours || 0), 0);

  // Group entries by date for calendar view
  const entriesByDate: Record<string, GrcTimeEntry[]> = {};
  for (const entry of entries) {
    const d = entry.date;
    if (!entriesByDate[d]) entriesByDate[d] = [];
    entriesByDate[d].push(entry);
  }

  if (loading && entries.length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <ModuleTabNav />
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push("/budget")}
          >
            <ArrowLeft size={14} />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              {t("time.title")}
            </h1>
            <p className="text-sm text-gray-500 mt-1">{t("time.subtitle")}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <div className="flex rounded-md border border-gray-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setView("calendar")}
              className={`px-3 py-1.5 text-xs ${view === "calendar" ? "bg-gray-100 text-gray-900" : "text-gray-500"}`}
            >
              <CalendarDays size={14} className="inline mr-1" />
              {t("time.calendarView")}
            </button>
            <button
              type="button"
              onClick={() => setView("list")}
              className={`px-3 py-1.5 text-xs ${view === "list" ? "bg-gray-100 text-gray-900" : "text-gray-500"}`}
            >
              <List size={14} className="inline mr-1" />
              {t("time.listView")}
            </button>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchEntries}
            disabled={isFetching}
          >
            <RefreshCcw
              size={14}
              className={isFetching ? "animate-spin" : ""}
            />
          </Button>
          <Button
            size="sm"
            onClick={() => (showCreate ? resetForm() : setShowCreate(true))}
          >
            <Plus size={14} className="mr-1" />
            {t("time.recordTime")}
          </Button>
        </div>
      </div>

      {/* KPI Card */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-lg border border-gray-200 bg-white p-4">
          <div className="flex items-center gap-2 mb-2">
            <Clock className="h-5 w-5 text-blue-600" />
            <span className="text-xs font-medium text-gray-600">
              {t("time.totalHours")}
            </span>
          </div>
          <p className="text-2xl font-bold text-gray-900">
            {fmtHours(totalHours)}h
          </p>
        </div>
        {/* [OP-481] One card per area with hours, largest first: the first
            three areas of the list were shown, with 0,0h, while the hours
            of every other area appeared in no card. */}
        {GRC_AREAS.map((area) => ({
          area,
          areaHours: entries
            .filter((e) => e.grcArea === area)
            .reduce((sum, e) => sum + Number(e.hours || 0), 0),
        }))
          .filter((a) => a.areaHours > 0)
          .sort((a, b) => b.areaHours - a.areaHours)
          .map(({ area, areaHours }) => {
            return (
              <div
                key={area}
                className="rounded-lg border border-gray-200 bg-white p-4"
              >
                <div className="flex items-center gap-2 mb-2">
                  <div
                    className={`w-3 h-3 rounded-full ${AREA_COLORS[area]}`}
                  />
                  <span className="text-xs font-medium text-gray-600">
                    {t(`areas.${area}`)}
                  </span>
                </div>
                <p className="text-2xl font-bold text-gray-900">
                  {fmtHours(areaHours)}h
                </p>
              </div>
            );
          })}
      </div>

      {/* Create Form */}
      {showCreate && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-6">
          <h2 className="text-base font-semibold text-gray-900 mb-4">
            {editingId ? t("time.editEntry") : t("time.recordTime")}
          </h2>
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-gray-500">
                {t("time.date")}
              </label>
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-sm"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-gray-500">
                {t("time.hours")}
              </label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                max="24"
                value={newHours}
                onChange={(e) => setNewHours(e.target.value)}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-sm w-24"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs font-medium text-gray-500">
                {t("time.area")}
              </label>
              <select
                value={newArea}
                onChange={(e) => setNewArea(e.target.value as GrcArea)}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-sm"
              >
                {GRC_AREAS.map((a) => (
                  <option key={a} value={a}>
                    {t(`areas.${a}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1 flex-1 min-w-[200px]">
              <label className="text-xs font-medium text-gray-500">
                {t("time.description")}
              </label>
              <input
                type="text"
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                className="rounded-md border border-gray-300 px-3 py-1.5 text-sm"
              />
            </div>
            <Button size="sm" onClick={handleSave} disabled={creating}>
              {creating && <Loader2 size={14} className="animate-spin mr-1" />}
              {t("actions.save")}
            </Button>
            <Button variant="outline" size="sm" onClick={resetForm}>
              {t("actions.cancel")}
            </Button>
          </div>
          {formError && (
            <p role="alert" className="mt-3 text-sm text-red-600">
              {formError}
            </p>
          )}
        </div>
      )}

      {/* Calendar / List View */}
      {view === "calendar" ? (
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <h2 className="text-base font-semibold text-gray-900 mb-4">
            {t("time.calendarView")}
          </h2>
          <div className="space-y-3">
            {Object.entries(entriesByDate)
              .sort(([a], [b]) => b.localeCompare(a))
              .map(([date, dayEntries]) => {
                const dayTotal = dayEntries.reduce(
                  (s, e) => s + Number(e.hours || 0),
                  0,
                );
                return (
                  <div
                    key={date}
                    className="rounded-lg border border-gray-100 bg-gray-50 p-4"
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-sm font-medium text-gray-900">
                        {fmtDay(date)}
                      </span>
                      <span className="text-sm font-bold text-gray-700">
                        {fmtHours(dayTotal)}h
                      </span>
                    </div>
                    <div className="flex gap-1 h-6">
                      {dayEntries.map((entry) => {
                        const widthPct =
                          dayTotal > 0
                            ? (Number(entry.hours) / dayTotal) * 100
                            : 0;
                        return (
                          <div
                            key={entry.id}
                            className={`${AREA_COLORS[entry.grcArea]} rounded flex items-center justify-center text-[10px] text-gray-700`}
                            style={{ width: `${widthPct}%`, minWidth: "24px" }}
                            title={`${t(`areas.${entry.grcArea}`)}: ${fmtHours(Number(entry.hours))}h`}
                          >
                            {fmtHours(Number(entry.hours))}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            {Object.keys(entriesByDate).length === 0 && (
              <p className="text-sm text-gray-400 text-center py-8">
                {t("time.noEntries")}
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
          {rowError && (
            <p role="alert" className="px-4 pt-3 text-sm text-red-600">
              {rowError}
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                    {t("time.date")}
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                    {t("time.area")}
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500">
                    {t("time.hours")}
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                    {t("time.description")}
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500">
                    <span className="sr-only">{t("time.rowActions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3 text-gray-700 whitespace-nowrap">
                      {fmtDay(entry.date)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-2.5 h-2.5 rounded-full ${AREA_COLORS[entry.grcArea]}`}
                        />
                        <span className="text-gray-700">
                          {t(`areas.${entry.grcArea}`)}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-gray-900">
                      {fmtHours(Number(entry.hours))}
                    </td>
                    <td className="px-4 py-3 text-gray-600 max-w-xs truncate">
                      {entry.description ?? "-"}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {canChange(entry) &&
                        (confirmDeleteId === entry.id ? (
                          <span className="inline-flex items-center gap-2">
                            <span className="text-xs text-gray-600">
                              {t("time.confirmDelete")}
                            </span>
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => handleDelete(entry.id)}
                            >
                              {t("actions.delete")}
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              {t("actions.cancel")}
                            </Button>
                          </span>
                        ) : (
                          <span className="inline-flex gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("actions.edit")}
                              title={t("actions.edit")}
                              onClick={() => startEdit(entry)}
                            >
                              <Pencil size={14} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("actions.delete")}
                              title={t("actions.delete")}
                              onClick={() => setConfirmDeleteId(entry.id)}
                            >
                              <Trash2 size={14} />
                            </Button>
                          </span>
                        ))}
                    </td>
                  </tr>
                ))}
                {entries.length === 0 && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-gray-400"
                    >
                      {t("time.noEntries")}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Department Analysis */}
      {deptAnalysis.length > 0 && (
        <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-200">
            <h2 className="text-base font-semibold text-gray-900">
              {t("time.departmentAnalysis")}
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                    {t("time.department")}
                  </th>
                  {GRC_AREAS.map((a) => (
                    <th
                      key={a}
                      className="px-4 py-3 text-right text-xs font-medium text-gray-500"
                    >
                      {t(`areas.${a}`)}
                    </th>
                  ))}
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-700 bg-gray-100">
                    {t("time.totalHours")}
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-700 bg-gray-100">
                    {t("time.calculatedCost")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {deptAnalysis.map((row) => (
                  <tr key={row.department ?? ""} className="hover:bg-gray-50">
                    <td className="px-4 py-3 font-medium text-gray-900">
                      {row.department ?? t("time.noDepartment")}
                    </td>
                    {GRC_AREAS.map((a) => (
                      <td
                        key={a}
                        className="px-4 py-3 text-right text-gray-600"
                      >
                        {(row.areas[a] ?? 0) > 0 ? fmtHours(row.areas[a]) : "-"}
                      </td>
                    ))}
                    <td className="px-4 py-3 text-right font-medium text-gray-900 bg-gray-50">
                      {fmtHours(row.totalHours)}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-gray-900 bg-gray-50">
                      {row.calculatedCost.toLocaleString(numberLocale, {
                        minimumFractionDigits: 2,
                      })}{" "}
                      {t("currency")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
