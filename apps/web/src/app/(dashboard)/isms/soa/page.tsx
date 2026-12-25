"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import {
  Loader2,
  Download,
  RefreshCcw,
  FileCheck,
  ShieldCheck,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { AiExplainGapDialog } from "@/components/isms/ai-explain-gap-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { SoaApplicability, SoaImplementation } from "@grc/shared";
import { toast } from "sonner";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

interface SoaRow {
  id: string;
  catalogEntryId: string;
  controlId?: string;
  applicability: SoaApplicability;
  applicabilityJustification?: string;
  implementation: SoaImplementation;
  implementationNotes?: string;
  responsibleId?: string;
  catalogCode?: string;
  catalogTitleDe?: string;
  catalogTitleEn?: string;
}

interface SoaStats {
  total: number;
  applicable: number;
  notApplicable: number;
  partiallyApplicable: number;
  implemented: number;
  partiallyImplemented: number;
  planned: number;
  notImplemented: number;
  implementationPercentage: number;
}

const APPLICABILITY_COLORS: Record<SoaApplicability, string> = {
  applicable: "bg-green-100 text-green-900",
  not_applicable: "bg-gray-100 text-gray-500",
  partially_applicable: "bg-yellow-100 text-yellow-900",
};

/** Roles of the SoA writes (`/isms` in MUTATING_ROLE_REGISTRY). */
const SOA_WRITE_ROLES = [
  "admin",
  "ciso",
  "risk_manager",
  "control_owner",
  "security_analyst",
  "compliance_officer",
] as const;

/** Roles of `POST /api/v1/isms/soa/populate` (ciso through its ISMS matrix). */
const SOA_POPULATE_ROLES = ["admin", "risk_manager", "ciso"] as const;

const IMPLEMENTATION_COLORS: Record<SoaImplementation, string> = {
  implemented: "bg-green-100 text-green-900",
  partially_implemented: "bg-yellow-100 text-yellow-900",
  planned: "bg-blue-100 text-blue-900",
  not_implemented: "bg-red-100 text-red-900",
};

export default function SoaPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <SoaInner />
    </ModuleGate>
  );
}

function SoaInner() {
  const t = useTranslations("ismsAssessment");
  const apiErrorMessage = useApiErrorMessage();
  const locale = useLocale();
  // [OP-519] The writes were offered to every role, and their responses were
  // not read: a refused or failed save closed the panel as if it had worked.
  const canWrite = useHasOrgRole(SOA_WRITE_ROLES);
  const canPopulate = useHasOrgRole(SOA_POPULATE_ROLES);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [populating, setPopulating] = useState(false);
  const [populateResult, setPopulateResult] = useState<{
    created: number;
    skipped: number;
  } | null>(null);
  const [editForm, setEditForm] = useState<{
    applicability: SoaApplicability;
    implementation: SoaImplementation;
    applicabilityJustification: string;
    implementationNotes: string;
  }>({
    applicability: "applicable",
    implementation: "not_implemented",
    applicabilityJustification: "",
    implementationNotes: "",
  });

  /**
   * [E2E-TRIAGE-3 · 2026-09-02] Two defects in six lines, measured against the
   * running instance.
   *
   * 1. `limit: "200"`. `paginate()` caps `limit` at MAX_PAGE_SIZE = 100 and —
   *    deliberately, #NIGHT-059 — rejects anything larger with 422 instead of
   *    silently capping. `GET /api/v1/isms/soa?limit=200` therefore answered
   *    422 for every tenant, always.
   * 2. `if (res.ok)`. The 422 was then discarded without a trace: `rows` kept
   *    its initial `[]`, `loading` went false, and the page rendered its empty
   *    state — "No SoA entries found. Generate from ISO 27002 catalogue."
   *    generieren." — over a tenant whose SoA the API returns without
   *    complaint. Measured: `/isms/soa` shows the empty state while
   *    `GET /api/v1/isms/soa` (no params) answers 200 with entries, and the
   *    offered remedy ("generate from the catalogue") would have created
   *    duplicates of rows that already exist.
   *
   * The Statement of Applicability is the central ISO-27001 document of this
   * module; showing it as empty is the worst possible failure mode, and a
   * swallowed status is what made it invisible for so long. Page through at
   * the size the API allows, and let a failed load say so.
   *
   * [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
   * an effect plus mirrored loading, error and data state (pattern from
   * Wave 7b, `catalogs/objects/page.tsx`); filter and search term are part
   * of the key. A thrown `HTTP <status>` ends up in the query's error state
   * and is shown below as `loadError`, as before — NOT as an empty SoA.
   */
  const {
    data,
    isPending: loading,
    error: queryError,
    refetch,
  } = useQuery<{ rows: SoaRow[]; stats: SoaStats | null }>({
    queryKey: ["isms", "soa", filter, search],
    queryFn: async () => {
      const collected: SoaRow[] = [];
      let stats: SoaStats | null = null;
      // MAX_PAGE_SIZE in apps/web/src/lib/api.ts. Bounded so a broken
      // `totalPages` cannot spin here.
      for (let pageNo = 1; pageNo <= 50; pageNo++) {
        const params = new URLSearchParams({
          limit: "100",
          page: String(pageNo),
        });
        if (search) params.set("search", search);
        if (filter === "applicable") params.set("applicability", "applicable");
        if (filter === "not_applicable")
          params.set("applicability", "not_applicable");
        if (filter === "not_implemented")
          params.set("implementation", "not_implemented");

        const res = await fetch(`/api/v1/isms/soa?${params.toString()}`);
        if (!res.ok) throw await apiErrorFromResponse(res);
        const json = (await res.json()) as {
          data?: SoaRow[];
          stats?: SoaStats;
          pagination?: { totalPages?: number };
        };
        collected.push(...(json.data ?? []));
        stats = json.stats ?? stats;
        if (pageNo >= (json.pagination?.totalPages ?? 1)) break;
      }
      return { rows: collected, stats };
    },
  });
  // [E2E-TRIAGE-3] A failed load must not look like an empty SoA — see the
  // `loadError` branch in the table below.
  const loadError: string | null = queryError
    ? apiErrorMessage(queryError, t("soa.unknownLoadError"))
    : null;
  const rows = loadError ? [] : (data?.rows ?? []);
  const stats = loadError ? null : (data?.stats ?? null);

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleGenerate = async () => {
    const res = await fetch("/api/v1/isms/soa", { method: "POST" });
    if (!res.ok) {
      toast.error(
        apiErrorMessage(
          await apiErrorFromResponse(res),
          t("soa.generateFailed"),
        ),
      );
      return;
    }
    void fetchData();
  };

  const handlePopulateFromAnnexA = async () => {
    setPopulating(true);
    setPopulateResult(null);
    try {
      const res = await fetch("/api/v1/isms/soa/populate", { method: "POST" });
      if (res.ok) {
        const json = await res.json();
        setPopulateResult({
          created: json.created ?? 0,
          skipped: json.skipped ?? 0,
        });
        void fetchData();
      } else {
        toast.error(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("soa.populateFailed"),
          ),
        );
      }
    } finally {
      setPopulating(false);
    }
  };

  const handleExport = () => {
    // [OP-497] The export is written in the interface language.
    window.open(
      `/api/v1/isms/soa/export?lang=${encodeURIComponent(locale)}`,
      "_blank",
    );
  };

  const startEdit = (row: SoaRow) => {
    setEditingId(row.id);
    setEditForm({
      applicability: row.applicability,
      implementation: row.implementation,
      applicabilityJustification: row.applicabilityJustification ?? "",
      implementationNotes: row.implementationNotes ?? "",
    });
  };

  const justificationMissing =
    editForm.applicability === "not_applicable" &&
    !editForm.applicabilityJustification.trim();

  const saveEdit = async () => {
    if (!editingId || justificationMissing) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/isms/soa/${editingId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editForm),
      });
      if (!res.ok) {
        // The panel stays open with the input, so nothing typed is lost.
        toast.error(
          apiErrorMessage(await apiErrorFromResponse(res), t("soa.saveFailed")),
        );
        return;
      }
      toast.success(t("soa.saved"));
      setEditingId(null);
      void fetchData();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-gray-900">{t("soa.title")}</h1>
        <div className="flex gap-2">
          {canPopulate && (
            <Button
              variant="outline"
              size="sm"
              onClick={handlePopulateFromAnnexA}
              disabled={populating}
            >
              {populating ? (
                <Loader2 size={14} className="mr-1 animate-spin" />
              ) : (
                <ShieldCheck size={14} className="mr-1" />
              )}
              {t("soa.populateAnnexA")}
            </Button>
          )}
          {canWrite && (
            <Button variant="outline" size="sm" onClick={handleGenerate}>
              <RefreshCcw size={14} className="mr-1" /> {t("soa.generate")}
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download size={14} className="mr-1" /> {t("soa.export")}
          </Button>
          {/* [OP-396] */}
          <Button variant="outline" size="sm" asChild>
            <a href="/isms/soa/compare">{t("soa.compareRuns")}</a>
          </Button>
        </div>
      </div>

      {/* Populate Result */}
      {populateResult && (
        <div className="rounded-lg border border-green-200 bg-green-50 p-3 flex items-center justify-between">
          <p className="text-sm text-green-800">
            {t("soa.populateResult", {
              created: populateResult.created,
              skipped: populateResult.skipped,
            })}
          </p>
          <button
            onClick={() => setPopulateResult(null)}
            className="text-green-600 hover:text-green-800 text-sm font-medium"
          >
            {t("actions.dismiss")}
          </button>
        </div>
      )}

      {/* Stats Bar */}
      {stats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-gray-200 bg-white p-3 text-center">
            <p className="text-2xl font-bold text-gray-900">{stats.total}</p>
            <p className="text-xs text-gray-500">{t("soa.controls")}</p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white p-3 text-center">
            <p className="text-2xl font-bold text-green-600">
              {stats.applicable}
            </p>
            <p className="text-xs text-gray-500">{t("soa.applicable")}</p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white p-3 text-center">
            <p className="text-2xl font-bold text-blue-600">
              {stats.implementationPercentage}%
            </p>
            <p className="text-xs text-gray-500">
              {t("soa.implementationPct")}
            </p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white p-3 text-center">
            <p className="text-2xl font-bold text-red-600">
              {stats.notImplemented}
            </p>
            <p className="text-xs text-gray-500">
              {t("soa.notImplementedApplicable")}
            </p>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex items-center gap-3">
        <div className="flex gap-1">
          {["all", "applicable", "not_applicable", "not_implemented"].map(
            (f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                  filter === f
                    ? "bg-blue-500 text-white border-blue-500"
                    : "bg-white text-gray-600 border-gray-300 hover:bg-gray-50"
                }`}
              >
                {t(`soa.filters.${f}`)}
                {stats && f === "applicable" && ` (${stats.applicable})`}
                {stats && f === "not_applicable" && ` (${stats.notApplicable})`}
                {stats &&
                  f === "not_implemented" &&
                  ` (${stats.notImplemented})`}
              </button>
            ),
          )}
        </div>
        <input
          className="flex-1 max-w-xs rounded-md border border-gray-300 px-3 py-1.5 text-sm"
          placeholder={t("soa.searchPlaceholder")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {/* Table */}
      {loading ? (
        <div className="flex items-center justify-center h-40">
          <Loader2 size={24} className="animate-spin text-gray-400" />
        </div>
      ) : loadError ? (
        // [E2E-TRIAGE-3] NOT the empty state: the SoA could not be loaded, and
        // offering "generate from the catalogue" here would create duplicates
        // of entries that may well exist.
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-6 text-center text-sm text-red-800"
        >
          <p className="font-medium">{t("soa.loadFailed")}</p>
          <p className="mt-1 text-red-700">{loadError}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void fetchData()}
          >
            <RefreshCcw size={14} className="mr-1" /> {t("actions.retry")}
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <div className="text-center py-12 text-gray-400">
          <FileCheck className="h-12 w-12 mx-auto mb-3 text-gray-400" />
          <p>{t("soa.empty")}</p>
          {canWrite && (
            <Button
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={handleGenerate}
            >
              {t("soa.generate")}
            </Button>
          )}
        </div>
      ) : (
        <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="text-left px-4 py-3 font-medium text-gray-600">
                  {t("soa.reference")}
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">
                  {t("soa.controlName")}
                </th>
                <th className="text-center px-4 py-3 font-medium text-gray-600">
                  {t("soa.applicable")}
                </th>
                <th className="text-center px-4 py-3 font-medium text-gray-600">
                  {t("soa.implementation")}
                </th>
                <th className="text-left px-4 py-3 font-medium text-gray-600">
                  {t("soa.linkedControl")}
                </th>
                <th className="px-4 py-3" aria-hidden="true"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className={
                    canWrite ? "hover:bg-gray-50 cursor-pointer" : undefined
                  }
                  onClick={() =>
                    !canWrite || editingId === row.id ? null : startEdit(row)
                  }
                >
                  <td className="px-4 py-3 font-mono text-xs text-gray-500">
                    {row.catalogCode ?? "-"}
                  </td>
                  <td className="px-4 py-3 text-gray-900">
                    {/* [OP-449] The title followed the catalogue, not the
                        interface: German first even in English. */}
                    {(locale === "de"
                      ? (row.catalogTitleDe ?? row.catalogTitleEn)
                      : (row.catalogTitleEn ?? row.catalogTitleDe)) ?? "-"}
                    {/* [OP-449] ISO 27001 6.1.3 d: an exclusion needs its
                        reason, and the reason was only in the edit form. */}
                    {row.applicability === "not_applicable" &&
                      row.applicabilityJustification && (
                        <p className="mt-0.5 text-xs text-gray-500">
                          {row.applicabilityJustification}
                        </p>
                      )}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <Badge
                      variant="outline"
                      className={APPLICABILITY_COLORS[row.applicability]}
                    >
                      {t(`soa.applicabilityValues.${row.applicability}`)}
                    </Badge>
                  </td>
                  <td className="px-4 py-3 text-center">
                    {/* [OP-493] An excluded control has no implementation
                        state; "not implemented" read as a gap. */}
                    {row.applicability === "not_applicable" ? (
                      <span className="text-gray-400">—</span>
                    ) : (
                      <Badge
                        variant="outline"
                        className={IMPLEMENTATION_COLORS[row.implementation]}
                      >
                        {t(`soa.implementationValues.${row.implementation}`)}
                      </Badge>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {row.controlId ? (
                      <a
                        href={`/controls/${row.controlId}`}
                        className="text-blue-600 hover:underline"
                      >
                        {t("soa.viewControl")}
                      </a>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {row.applicability === "applicable" &&
                      row.implementation !== "implemented" && (
                        <AiExplainGapDialog soaEntryId={row.id} />
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Inline Edit Panel */}
      {editingId && (
        <div className="fixed inset-x-0 bottom-0 bg-white border-t border-gray-200 shadow-lg p-6 z-50">
          <div className="max-w-4xl mx-auto space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-gray-900">
                {t("soa.editEntry")}
              </h3>
              <button
                onClick={() => setEditingId(null)}
                className="text-gray-400 hover:text-gray-600 text-sm"
              >
                {t("actions.cancel")}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  {t("soa.applicable")}
                </label>
                <select
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  value={editForm.applicability}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      applicability: e.target.value as SoaApplicability,
                    })
                  }
                >
                  <option value="applicable">
                    {t("soa.applicabilityValues.applicable")}
                  </option>
                  <option value="not_applicable">
                    {t("soa.applicabilityValues.not_applicable")}
                  </option>
                  <option value="partially_applicable">
                    {t("soa.applicabilityValues.partially_applicable")}
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  {t("soa.implementation")}
                </label>
                <select
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  value={editForm.implementation}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      implementation: e.target.value as SoaImplementation,
                    })
                  }
                >
                  <option value="implemented">
                    {t("soa.implementationValues.implemented")}
                  </option>
                  <option value="partially_implemented">
                    {t("soa.implementationValues.partially_implemented")}
                  </option>
                  <option value="planned">
                    {t("soa.implementationValues.planned")}
                  </option>
                  <option value="not_implemented">
                    {t("soa.implementationValues.not_implemented")}
                  </option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="soa-edit-justification"
                  className="block text-xs font-medium text-gray-700 mb-1"
                >
                  {t("soa.justification")}
                  {editForm.applicability === "not_applicable" && " *"}
                </label>
                <input
                  id="soa-edit-justification"
                  aria-invalid={justificationMissing}
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  value={editForm.applicabilityJustification}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      applicabilityJustification: e.target.value,
                    })
                  }
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 mb-1">
                  {t("soa.notes")}
                </label>
                <input
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  value={editForm.implementationNotes}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      implementationNotes: e.target.value,
                    })
                  }
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-3">
              {justificationMissing && (
                <p className="text-xs text-red-600">
                  {t("soa.justificationRequired")}
                </p>
              )}
              <Button
                size="sm"
                onClick={saveEdit}
                disabled={saving || justificationMissing}
              >
                {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
                {t("actions.save")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
