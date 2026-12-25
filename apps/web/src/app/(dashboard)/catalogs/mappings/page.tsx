"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { catalogEntryTitle, catalogName } from "@/lib/catalog-entry-text";
import { enumLabel } from "@/lib/enum-label";
import {
  Search,
  Loader2,
  X,
  ArrowRight,
  GitCompareArrows,
  ChevronDown,
  ChevronRight,
  Shield,
  CheckCircle2,
  Info,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { fetchAllPages } from "@/lib/api-client";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

interface Catalog {
  id: string;
  name: string;
  nameDe?: string | null;
  source: string;
  version: string | null;
  catalogType: string;
}

interface CatalogEntry {
  id: string;
  code: string;
  name: string;
  nameDe?: string | null;
  level: number;
}

interface MappingEntry {
  sourceEntry: {
    code: string;
    name: string;
    nameDe?: string | null;
    catalogName: string;
    catalogNameDe?: string | null;
    catalogSource: string;
    catalogId: string;
  };
  targetEntry: {
    code: string;
    name: string;
    nameDe?: string | null;
    catalogName: string;
    catalogNameDe?: string | null;
    catalogSource: string;
    catalogId: string;
  };
  relationship: string;
  confidence: number;
}

interface GroupedMappings {
  catalogName: string;
  catalogSource: string;
  entries: MappingEntry[];
}

const relationshipConfig: Record<string, { color: string; bgColor: string }> = {
  equivalent: {
    color: "text-green-700",
    bgColor: "bg-green-50 border-green-200",
  },
  partial_overlap: {
    color: "text-yellow-700",
    bgColor: "bg-yellow-50 border-yellow-200",
  },
  subset: {
    color: "text-blue-700",
    bgColor: "bg-blue-50 border-blue-200",
  },
  superset: {
    color: "text-purple-700",
    bgColor: "bg-purple-50 border-purple-200",
  },
  related: {
    color: "text-gray-700",
    bgColor: "bg-gray-50 border-gray-200",
  },
};

function getRelationshipStyle(relationship: string) {
  return (
    relationshipConfig[relationship] ?? {
      color: "text-gray-700",
      bgColor: "bg-gray-50 border-gray-200",
    }
  );
}

function ConfidenceBar({ value }: { value: number }) {
  const color =
    value >= 90
      ? "bg-green-500"
      : value >= 75
        ? "bg-yellow-500"
        : "bg-orange-500";

  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-gray-200">
        <div
          className={`h-full rounded-full ${color}`}
          style={{ width: `${value}%` }}
        />
      </div>
      <span className="text-xs tabular-nums text-gray-500">{value}%</span>
    </div>
  );
}

function CrossFrameworkMappingsPageContent() {
  const t = useTranslations("catalogs");
  const locale = useLocale();

  const [catalogs, setCatalogs] = useState<Catalog[]>([]);
  const [selectedCatalog, setSelectedCatalog] = useState<Catalog | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<CatalogEntry | null>(null);
  const [entrySearch, setEntrySearch] = useState("");
  const [loading, setLoading] = useState(true);
  // [OP-245 · Shape E] `expandedGroups` was seeded with all group names
  // when the mappings were loaded ("all expanded") and then toggled by the
  // user — an editing state seeded by the server. Now only the
  // deviation from the default is stored, i.e. the collapsed
  // groups; everything not in it is expanded. Selecting an
  // entry resets the set, as the fetch used to do.
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    new Set(),
  );

  // Fetch all catalogs
  useEffect(() => {
    (async () => {
      try {
        const [controlRes, riskRes] = await Promise.all([
          fetch("/api/v1/catalogs/controls?limit=50"),
          fetch("/api/v1/catalogs/risks?limit=50"),
        ]);
        const controlJson = await controlRes.json();
        const riskJson = await riskRes.json();
        const allCatalogs = [
          ...(controlJson.data ?? []),
          ...(riskJson.data ?? []),
        ];
        setCatalogs(allCatalogs);
        if (allCatalogs.length > 0) {
          setSelectedCatalog(allCatalogs[0]);
        }
      } catch {
        // silent
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // [OP-245 · Shape A] Source entries of the selected catalogue (with
  // search term) — previously an effect that set `loadingEntries` synchronously,
  // reset selection and mappings and then fetched. Catalogue id, catalogue type
  // and search term are part of the key; the OP-050 error handling (console
  // + empty list) stays. Resetting the selection on a catalogue or
  // search change happens in the event handlers that trigger the
  // change; the mappings hang off the selected entry and thus drop away
  // by themselves.
  const selectedCatalogId = selectedCatalog?.id ?? null;
  const selectedCatalogType = selectedCatalog?.catalogType ?? null;
  const { data: entries = [], isPending: entriesPending } = useQuery<
    CatalogEntry[]
  >({
    queryKey: [
      "catalogs",
      "mappings",
      "entries",
      selectedCatalogId,
      selectedCatalogType,
      entrySearch,
    ],
    enabled: selectedCatalogId !== null,
    queryFn: async () => {
      const base =
        selectedCatalogType === "risk"
          ? `/api/v1/catalogs/risks/${selectedCatalogId}/entries`
          : `/api/v1/catalogs/controls/${selectedCatalogId}/entries`;
      try {
        // [ARCTOS-FULL-2026-08-31 · OP-050] `limit=300` ⇒ 422, and
        // `catch { setEntries([]) }` translated the error into exactly the
        // statement it is not. The mapping page was thus
        // permanently without source entries.
        const params: Record<string, string> = {};
        if (entrySearch) params.search = entrySearch;
        return await fetchAllPages<CatalogEntry>(base, { params });
      } catch (err) {
        console.error("catalogs/mappings: entries not loaded", err);
        return [];
      }
    },
  });
  const loadingEntries = selectedCatalogId !== null && entriesPending;

  // [OP-245 · Shape A] Mappings of the selected entry — previously
  // `fetchMappings(selectedEntry.id)` in the effect, which incidentally expanded all
  // groups (see `collapsedGroups`). The response is read without a
  // status check as before; an error yields an empty list as before.
  const selectedEntryId = selectedEntry?.id ?? null;
  const { data: mappings = [], isPending: mappingsPending } = useQuery<
    MappingEntry[]
  >({
    queryKey: ["catalogs", "mappings", "by-entry", selectedEntryId],
    enabled: selectedEntryId !== null,
    queryFn: async () => {
      try {
        const res = await fetch(
          `/api/v1/catalogs/mappings?entryId=${selectedEntryId}`,
        );
        const json = await res.json();
        return (json.data ?? []) as MappingEntry[];
      } catch {
        return [];
      }
    },
  });
  const loadingMappings = selectedEntryId !== null && mappingsPending;

  // Group mappings by target catalog (normalize: if the selected entry is target, swap)
  const groupedMappings: GroupedMappings[] = (() => {
    if (!selectedEntry || mappings.length === 0) return [];

    const groups: Record<string, GroupedMappings> = {};

    for (const m of mappings) {
      // Determine which side is the "other" framework
      const isSource = m.sourceEntry.catalogId === selectedCatalog?.id;
      const otherEntry = isSource ? m.targetEntry : m.sourceEntry;

      const key = otherEntry.catalogName;
      if (!groups[key]) {
        groups[key] = {
          // [OP-527] the framework name in the user's language
          catalogName: catalogName(locale, {
            name: otherEntry.catalogName,
            nameDe: otherEntry.catalogNameDe,
          }),
          catalogSource: otherEntry.catalogSource,
          entries: [],
        };
      }
      groups[key].entries.push(m);
    }

    return Object.values(groups).sort((a, b) =>
      a.catalogName.localeCompare(b.catalogName),
    );
  })();

  const totalFrameworks = groupedMappings.length;
  const totalMappings = mappings.length;

  const toggleGroup = (name: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-gray-900">
            <GitCompareArrows className="h-7 w-7 text-indigo-600" />
            {t("mappings.frameworkCoverage")}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {t("mappings.frameworkCoverageDescription")}
          </p>
        </div>
      </div>

      {/* Value proposition banner */}
      {selectedEntry && totalMappings > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-indigo-200 bg-indigo-50 p-4">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" />
          <div>
            <p className="text-sm font-medium text-indigo-900">
              {t("mappings.implementOnce")}
            </p>
            <p className="mt-0.5 text-sm text-indigo-700">
              {t("mappings.implementOnceDetail", {
                control: `${selectedEntry.code} - ${catalogEntryTitle(locale, selectedEntry)}`,
                requirements: totalMappings,
                frameworks: totalFrameworks,
              })}
            </p>
          </div>
        </div>
      )}

      <div className="flex gap-6">
        {/* Left panel: Catalog + Entry selector */}
        <div className="w-[420px] shrink-0 space-y-3">
          {/* Catalog dropdown */}
          <select
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
            value={selectedCatalog?.id ?? ""}
            onChange={(e) => {
              const cat = catalogs.find((c) => c.id === e.target.value);
              if (cat) {
                setSelectedEntry(null);
                setSelectedCatalog(cat);
              }
            }}
          >
            {catalogs.map((c) => (
              <option key={c.id} value={c.id}>
                {catalogName(locale, c)} ({c.source})
              </option>
            ))}
          </select>

          {/* Entry search */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder={t("mappings.searchEntries")}
              value={entrySearch}
              onChange={(e) => {
                setSelectedEntry(null);
                setEntrySearch(e.target.value);
              }}
              className="w-full rounded-md border border-gray-300 py-2 pl-9 pr-8 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
            {entrySearch && (
              <button
                onClick={() => {
                  setSelectedEntry(null);
                  setEntrySearch("");
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2"
              >
                <X className="h-4 w-4 text-gray-400" />
              </button>
            )}
          </div>

          {/* Entry list */}
          <div className="max-h-[600px] overflow-y-auto rounded-lg border border-gray-200 bg-white">
            <div className="border-b border-gray-200 px-4 py-3">
              <h3 className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <Shield className="h-4 w-4" />
                {selectedCatalog
                  ? catalogName(locale, selectedCatalog)
                  : t("mappings.selectCatalog")}

                <Badge variant="secondary" className="text-xs">
                  {entries.length}
                </Badge>
              </h3>
            </div>
            <div className="p-1">
              {loadingEntries ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
                </div>
              ) : entries.length === 0 ? (
                <p className="py-8 text-center text-sm text-gray-500">
                  {t("mappings.noEntries")}
                </p>
              ) : (
                entries.map((entry) => (
                  <button
                    key={entry.id}
                    onClick={() => {
                      setCollapsedGroups(new Set());
                      setSelectedEntry(entry);
                    }}
                    className={`flex w-full items-center gap-3 rounded px-3 py-2 text-left transition-colors hover:bg-gray-50 ${
                      selectedEntry?.id === entry.id
                        ? "bg-indigo-50 ring-1 ring-indigo-200"
                        : ""
                    }`}
                  >
                    <span className="shrink-0 font-mono text-xs text-gray-500">
                      {entry.code}
                    </span>
                    <span className="truncate text-sm text-gray-900">
                      {catalogEntryTitle(locale, entry)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Right panel: Mapping results */}
        <div className="min-w-0 flex-1">
          {!selectedEntry ? (
            <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-gray-300 bg-gray-50 p-12">
              <div className="text-center">
                <GitCompareArrows className="mx-auto h-12 w-12 text-gray-400" />
                <h3 className="mt-4 text-lg font-medium text-gray-600">
                  {t("mappings.selectEntryToViewMappings")}
                </h3>
                <p className="mt-1 text-sm text-gray-400">
                  {t("mappings.selectEntryToViewMappingsDetail")}
                </p>
              </div>
            </div>
          ) : loadingMappings ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
            </div>
          ) : mappings.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-gray-300 bg-gray-50 p-12">
              <div className="text-center">
                <Info className="mx-auto h-12 w-12 text-gray-400" />
                <h3 className="mt-4 text-lg font-medium text-gray-600">
                  {t("mappings.noMappingsFound")}
                </h3>
                <p className="mt-1 text-sm text-gray-400">
                  {t("mappings.noMappingsFoundDetail")}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Summary header */}
              <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-white px-4 py-3">
                <div>
                  <h3 className="text-sm font-medium text-gray-900">
                    {selectedEntry.code} —{" "}
                    {catalogEntryTitle(locale, selectedEntry)}
                  </h3>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {t("mappings.mappingSummary", {
                      mappings: totalMappings,
                      frameworks: totalFrameworks,
                    })}
                  </p>
                </div>
                <div className="flex gap-4 text-center">
                  <div>
                    <p className="text-2xl font-bold text-indigo-600">
                      {totalMappings}
                    </p>
                    <p className="text-xs text-gray-500">
                      {t("mappings.mappings")}
                    </p>
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-indigo-600">
                      {totalFrameworks}
                    </p>
                    <p className="text-xs text-gray-500">
                      {t("mappings.frameworks")}
                    </p>
                  </div>
                </div>
              </div>

              {/* Grouped mapping results */}
              {groupedMappings.map((group) => {
                const isExpanded = !collapsedGroups.has(group.catalogName);
                return (
                  <div
                    key={group.catalogName}
                    className="overflow-hidden rounded-lg border border-gray-200 bg-white"
                  >
                    {/* Group header */}
                    <button
                      onClick={() => toggleGroup(group.catalogName)}
                      className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-gray-50"
                    >
                      <div className="flex items-center gap-3">
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4 text-gray-400" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-gray-400" />
                        )}
                        <div>
                          <h4 className="text-sm font-semibold text-gray-900">
                            {group.catalogName}
                          </h4>
                          <p className="text-xs text-gray-500">
                            {group.catalogSource}
                          </p>
                        </div>
                      </div>
                      <Badge variant="secondary" className="text-xs">
                        {group.entries.length}{" "}
                        {group.entries.length === 1
                          ? t("mappings.mapping")
                          : t("mappings.mappings")}
                      </Badge>
                    </button>

                    {/* Group entries */}
                    {isExpanded && (
                      <div className="border-t border-gray-100">
                        {group.entries.map((m, idx) => {
                          const isSource =
                            m.sourceEntry.catalogId === selectedCatalog?.id;
                          const otherEntry = isSource
                            ? m.targetEntry
                            : m.sourceEntry;
                          const style = getRelationshipStyle(m.relationship);

                          return (
                            <div
                              key={idx}
                              className="flex items-center gap-4 border-b border-gray-50 px-4 py-3 last:border-b-0"
                            >
                              {/* Source (selected entry) */}
                              <div className="w-36 shrink-0">
                                <span className="font-mono text-xs text-gray-500">
                                  {selectedEntry.code}
                                </span>
                              </div>

                              {/* Arrow + relationship */}
                              <div className="flex shrink-0 flex-col items-center gap-1">
                                <ArrowRight className="h-4 w-4 text-gray-400" />
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${style.bgColor} ${style.color}`}
                                >
                                  {enumLabel(
                                    t,
                                    "mappings.relationships",
                                    m.relationship,
                                  )}
                                </span>
                              </div>

                              {/* Target entry */}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="shrink-0 font-mono text-xs font-medium text-gray-700">
                                    {otherEntry.code}
                                  </span>
                                  <span className="truncate text-sm text-gray-900">
                                    {catalogEntryTitle(locale, otherEntry)}
                                  </span>
                                </div>
                              </div>

                              {/* Confidence */}
                              <div className="shrink-0">
                                <ConfidenceBar value={m.confidence} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function CrossFrameworkMappingsPage() {
  return (
    <>
      <ModuleTabNav />
      <CrossFrameworkMappingsPageContent />
    </>
  );
}
