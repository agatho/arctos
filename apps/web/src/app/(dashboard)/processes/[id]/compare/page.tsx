"use client";

import { useMemo, useState, useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import { toast } from "sonner";
import Link from "next/link";
import {
  ArrowLeft,
  Loader2,
  Plus,
  Minus,
  RefreshCw,
  GitCompare,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";
import type { VersionComparison } from "@grc/shared";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ProcessVersion {
  versionNumber: number;
  changeSummary?: string;
  createdAt: string;
  createdByName?: string;
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function VersionComparePage() {
  return (
    <ModuleGate moduleKey="bpm">
      <CompareContent />
    </ModuleGate>
  );
}

function CompareContent() {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control
  // even when this component is rendered more than once on a page.
  const a11yId = useId();

  const t = useTranslations("processGovernance");
  const tProcess = useTranslations("process");
  const params = useParams();
  const searchParams = useSearchParams();
  const { formatDate } = useDateFormat();
  const processId = params.id as string;

  const initialFrom = searchParams.get("from");
  const initialTo = searchParams.get("to");

  const [versionFromChoice, setVersionFrom] = useState(initialFrom ?? "");
  const [versionToChoice, setVersionTo] = useState(initialTo ?? "");

  // [OP-245 · Shape A] Available versions — previously an effect with
  // `setVersionsLoading(true)` synchronously in its body. Now a query via
  // `@tanstack/react-query` (pattern from Wave 7b, `catalogs/objects/page.tsx`).
  // A non-ok response yields an empty list, as before.
  const { data: versions = [], isPending: versionsLoading } = useQuery<
    ProcessVersion[]
  >({
    queryKey: ["processes", processId, "versions"],
    queryFn: async () => {
      const r = await fetch(`/api/v1/processes/${processId}`);
      if (!r.ok) return [];
      const json = await r.json();
      const versionsList = (json.data?.versions ?? []) as ProcessVersion[];
      return versionsList.sort((a, b) => b.versionNumber - a.versionNumber);
    },
  });

  // [Wave 7a · OP-080] Until Wave 7a the pre-filling of the two version
  // fields was part of the loading effect, and afterwards a separate effect
  // on the loaded versions and `versionFrom`.
  // [OP-245 · Shape E] It is now derived during render: the user's choice
  // (or the URL's) stays in state; as long as a field is empty, the default
  // "second-to-last against last version" applies. Unlike before, each
  // field falls back on its own, not in pairs — a URL with only `?from=` or
  // only `?to=` gets the missing field pre-filled, instead of both being
  // overwritten or neither.
  const defaultPair = useMemo(() => {
    if (versions.length < 2) return null;
    const sorted = [...versions].sort(
      (a, b) => a.versionNumber - b.versionNumber,
    );
    return {
      from: String(sorted[sorted.length - 2].versionNumber),
      to: String(sorted[sorted.length - 1].versionNumber),
    };
  }, [versions]);
  const versionFrom = versionFromChoice || defaultPair?.from || "";
  const versionTo = versionToChoice || defaultPair?.to || "";

  // [OP-245 · Shape A] The comparison — previously `fetchComparison` in the
  // effect. `enabled` carries the old precondition (both fields set and
  // different); a non-ok response yields `null`, as before. With two
  // identical versions the previous comparison no longer stays on screen;
  // instead there is none.
  const compareEnabled = Boolean(
    versionFrom && versionTo && versionFrom !== versionTo,
  );
  const { data: comparison = null, isPending: comparisonPending } =
    useQuery<VersionComparison | null>({
      queryKey: ["processes", processId, "compare", versionFrom, versionTo],
      enabled: compareEnabled,
      queryFn: async () => {
        const res = await fetch(
          `/api/v1/processes/${processId}/versions/compare?from=${versionFrom}&to=${versionTo}`,
        );
        // [ARCTOS-FULL-2026-08-31 · OP-249] A rejected request yielded
        // `null` and thus the same empty area as "nothing selected yet".
        // The comparison stays empty, and the failure is reported.
        if (!res.ok) {
          toast.error(t("compare.loadError"));
          return null;
        }
        const json = await res.json();
        return (json.data ?? null) as VersionComparison | null;
      },
    });
  // `isPending` stays true while the query is disabled, which is why the
  // precondition also appears in the derivation of the loading state.
  const loading = compareEnabled && comparisonPending;

  // [ARCTOS-FULL-2026-08-31 · OP-249] Two identical versions switch the
  // query off; the empty area said nothing about it. Now it says why there
  // is nothing to see.
  const sameVersionSelected = Boolean(
    versionFrom && versionTo && versionFrom === versionTo,
  );

  const stats = comparison?.diff?.stats ?? {
    added: 0,
    removed: 0,
    modified: 0,
  };

  // Version details lookup
  const fromVersion = versions.find(
    (v) => v.versionNumber === Number(versionFrom),
  );
  const toVersion = versions.find((v) => v.versionNumber === Number(versionTo));

  return (
    <div className="space-y-4">
      {/* Back link */}
      <Link
        href={`/processes/${processId}`}
        className="inline-flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700"
      >
        <ArrowLeft size={14} />
        {tProcess("detail.backToList")}
      </Link>

      {/* Header */}
      <div className="flex items-center gap-3">
        <GitCompare className="h-6 w-6 text-indigo-500" />
        <h1 className="text-2xl font-bold text-gray-900">
          {t("compare.title")}
        </h1>
      </div>

      {/* Version selectors */}
      <div className="flex items-center gap-4 flex-wrap">
        <div className="space-y-1">
          <label
            htmlFor={`${a11yId}-from`}
            className="text-xs font-medium text-gray-500 uppercase"
          >
            {t("compare.from")}
          </label>
          <Select value={versionFrom} onValueChange={setVersionFrom}>
            <SelectTrigger id={`${a11yId}-from`} className="w-[180px]">
              <SelectValue placeholder={t("compare.version")} />
            </SelectTrigger>
            <SelectContent>
              {versions.map((v) => (
                <SelectItem
                  key={v.versionNumber}
                  value={String(v.versionNumber)}
                >
                  v{v.versionNumber} &mdash; {formatDate(v.createdAt)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <span className="text-gray-400 mt-5">{t("compare.versus")}</span>

        <div className="space-y-1">
          <label
            htmlFor={`${a11yId}-to`}
            className="text-xs font-medium text-gray-500 uppercase"
          >
            {t("compare.to")}
          </label>
          <Select value={versionTo} onValueChange={setVersionTo}>
            <SelectTrigger id={`${a11yId}-to`} className="w-[180px]">
              <SelectValue placeholder={t("compare.version")} />
            </SelectTrigger>
            <SelectContent>
              {versions.map((v) => (
                <SelectItem
                  key={v.versionNumber}
                  value={String(v.versionNumber)}
                >
                  v{v.versionNumber} &mdash; {formatDate(v.createdAt)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {loading || versionsLoading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
        </div>
      ) : comparison ? (
        <>
          {/* Diff summary cards */}
          <div className="grid grid-cols-3 gap-4">
            <Card className="border-green-200 bg-green-50">
              <CardContent className="p-4 text-center">
                <Plus className="mx-auto h-5 w-5 text-green-600 mb-1" />
                <p className="text-2xl font-bold text-green-700">
                  {stats.added}
                </p>
                <p className="text-xs text-green-600">{t("compare.added")}</p>
              </CardContent>
            </Card>
            <Card className="border-red-200 bg-red-50">
              <CardContent className="p-4 text-center">
                <Minus className="mx-auto h-5 w-5 text-red-600 mb-1" />
                <p className="text-2xl font-bold text-red-700">
                  {stats.removed}
                </p>
                <p className="text-xs text-red-600">{t("compare.removed")}</p>
              </CardContent>
            </Card>
            <Card className="border-yellow-200 bg-yellow-50">
              <CardContent className="p-4 text-center">
                <RefreshCw className="mx-auto h-5 w-5 text-yellow-600 mb-1" />
                <p className="text-2xl font-bold text-yellow-700">
                  {stats.modified}
                </p>
                <p className="text-xs text-yellow-600">
                  {t("compare.modified")}
                </p>
              </CardContent>
            </Card>
          </div>

          {/* Version detail panels */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <VersionPanel
              label={t("compare.from")}
              version={fromVersion}
              t={t}
            />
            <VersionPanel label={t("compare.to")} version={toVersion} t={t} />
          </div>

          {/* Element details table */}
          {comparison.details && comparison.details.length > 0 && (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">
                  {t("compare.attributeDiff")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-gray-200">
                        <th className="pb-2 text-left font-medium text-gray-500">
                          {t("compare.columns.element")}
                        </th>
                        <th className="pb-2 text-left font-medium text-gray-500">
                          {t("compare.columns.attribute")}
                        </th>
                        <th className="pb-2 text-left font-medium text-gray-500">
                          {t("compare.columns.old")}
                        </th>
                        <th className="pb-2 text-left font-medium text-gray-500">
                          {t("compare.columns.new")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.details.map((detail) =>
                        detail.changes.map((change, idx) => (
                          <tr
                            key={`${detail.elementId}-${change.attribute}`}
                            className="border-b border-gray-50"
                          >
                            {idx === 0 && (
                              <td
                                className="py-2 text-gray-900 font-medium align-top"
                                rowSpan={detail.changes.length}
                              >
                                <div>
                                  {detail.elementName ?? detail.elementId}
                                  <span className="block text-[10px] text-gray-400">
                                    {enumLabel(
                                      tProcess,
                                      "stepTypes",
                                      detail.elementType,
                                    )}
                                  </span>
                                </div>
                              </td>
                            )}
                            <td className="py-2 text-gray-600">
                              {change.attribute}
                            </td>
                            <td className="py-2">
                              <span className="text-red-600 bg-red-50 px-1 rounded text-xs">
                                {change.oldValue ?? "-"}
                              </span>
                            </td>
                            <td className="py-2">
                              <span className="text-green-600 bg-green-50 px-1 rounded text-xs">
                                {change.newValue ?? "-"}
                              </span>
                            </td>
                          </tr>
                        )),
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      ) : (
        <div className="text-center py-12">
          <GitCompare className="mx-auto h-8 w-8 text-gray-400" />
          <p className="mt-2 text-sm text-gray-500">
            {sameVersionSelected
              ? t("compare.sameVersion")
              : t("compare.selectTwoVersions")}
          </p>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Version Panel
// ---------------------------------------------------------------------------

function VersionPanel({
  label,
  version,
  t,
}: {
  label: string;
  version?: ProcessVersion;
  t: ReturnType<typeof useTranslations>;
}) {
  const { formatDate } = useDateFormat();
  if (!version) return null;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Badge variant="outline" className="text-xs">
            {label}
          </Badge>
          {t("compare.version")} {version.versionNumber}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <div className="flex justify-between text-gray-600">
          <span>{t("compare.date")}</span>
          <span className="font-medium text-gray-900">
            {formatDate(version.createdAt)}
          </span>
        </div>
        {version.createdByName && (
          <div className="flex justify-between text-gray-600">
            <span>{t("compare.creator")}</span>
            <span className="font-medium text-gray-900">
              {version.createdByName}
            </span>
          </div>
        )}
        {version.changeSummary && (
          <div className="pt-2 border-t border-gray-100">
            <p className="text-xs text-gray-500">
              {t("compare.changeSummary")}
            </p>
            <p className="text-sm text-gray-700 mt-1">
              {version.changeSummary}
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
