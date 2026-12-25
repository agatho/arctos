"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import {
  Loader2,
  RefreshCcw,
  FileText,
  ExternalLink,
  Filter,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useDateFormat } from "@/lib/format-date";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface RegulatoryItem {
  id: string;
  feedItemId: string;
  relevanceScore: number;
  reasoning: string | null;
  affectedModules: string[] | null;
  isNotified: boolean;
  computedAt: string;
  source: string;
  title: string;
  summary: string | null;
  url: string | null;
  publishedAt: string;
  category: string | null;
  jurisdictions: string[] | null;
  frameworks: string[] | null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function relevanceBadge(score: number) {
  if (score >= 70) return "bg-red-100 text-red-800 border-red-300";
  if (score >= 40) return "bg-yellow-100 text-yellow-800 border-yellow-300";
  return "bg-green-100 text-green-800 border-green-300";
}

function relevanceLevel(score: number) {
  if (score >= 70) return "high";
  if (score >= 40) return "medium";
  return "low";
}

function sourceBadge(source: string) {
  const colors: Record<string, string> = {
    BSI: "bg-blue-100 text-blue-800",
    "EUR-Lex": "bg-indigo-100 text-indigo-800",
    BaFin: "bg-purple-100 text-purple-800",
  };
  return colors[source] ?? "bg-gray-100 text-gray-800";
}

const SOURCES = ["all", "BSI", "EUR-Lex", "BaFin"];

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function RegulatoryFeedPage() {
  const t = useTranslations("intelligence");
  const tModules = useTranslations("admin.roles.module");
  const label = useEnumLabel();
  const { formatDate } = useDateFormat();

  const [page, setPage] = useState(1);
  const [source, setSource] = useState("all");
  const [minRelevance, setMinRelevance] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). Page and minimum relevance are
  // part of the key; hits and page count come from the same response.
  const {
    data,
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<{ items: RegulatoryItem[]; totalPages: number }>({
    queryKey: ["regulatory", "relevant", page, minRelevance],
    queryFn: async () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: "20",
      });
      if (minRelevance > 0) params.set("minRelevance", String(minRelevance));

      const res = await fetch(`/api/v1/regulatory/relevant?${params}`);
      if (!res.ok) return { items: [], totalPages: 1 };
      const json = await res.json();
      return {
        items: (json.data ?? []) as RegulatoryItem[],
        totalPages: (json.pagination?.totalPages ?? 1) as number,
      };
    },
  });
  const items = data?.items ?? [];
  const totalPages = data?.totalPages ?? 1;

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const filteredItems =
    source === "all" ? items : items.filter((i) => i.source === source);

  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <FileText className="h-6 w-6" />
              {t("regulatory.title")}
            </h1>
            <p className="text-muted-foreground mt-1">
              {t("regulatory.description")}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            disabled={isFetching}
          >
            <RefreshCcw
              className={`h-4 w-4 mr-2 ${isFetching ? "animate-spin" : ""}`}
            />
            {t("regulatory.refresh")}
          </Button>
        </div>

        {/* Filters */}
        <Card>
          <CardContent className="pt-4">
            <div className="flex gap-4 items-center flex-wrap">
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-medium">
                  {t("regulatory.filters")}:
                </span>
              </div>
              <Select value={source} onValueChange={setSource}>
                <SelectTrigger className="w-36">
                  <SelectValue placeholder={t("regulatory.source")} />
                </SelectTrigger>
                <SelectContent>
                  {SOURCES.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s === "all" ? t("regulatory.allSources") : s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={String(minRelevance)}
                onValueChange={(v) => setMinRelevance(Number(v))}
              >
                <SelectTrigger className="w-44">
                  <SelectValue placeholder={t("regulatory.relevance")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">
                    {t("regulatory.allRelevance")}
                  </SelectItem>
                  <SelectItem value="70">{t("regulatory.highOnly")}</SelectItem>
                  <SelectItem value="40">
                    {t("regulatory.mediumPlus")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </CardContent>
        </Card>

        {/* Content */}
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : filteredItems.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-muted-foreground">
              {t("regulatory.noItems")}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {filteredItems.map((item) => (
              <Card
                key={item.id}
                className="cursor-pointer hover:shadow-md transition-shadow"
                onClick={() =>
                  setExpandedId(expandedId === item.id ? null : item.id)
                }
              >
                <CardContent className="pt-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1 flex-wrap">
                        <Badge className={sourceBadge(item.source)}>
                          {item.source}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={relevanceBadge(item.relevanceScore)}
                        >
                          {label(
                            "riskLevel",
                            relevanceLevel(item.relevanceScore),
                          )}{" "}
                          ({item.relevanceScore})
                        </Badge>
                        {item.frameworks?.map((fw) => (
                          <Badge
                            key={fw}
                            variant="secondary"
                            className="text-xs"
                          >
                            {fw}
                          </Badge>
                        ))}
                      </div>
                      <h3 className="font-medium">{item.title}</h3>
                      <p className="text-sm text-muted-foreground">
                        {formatDate(item.publishedAt)}
                        {item.category && ` | ${item.category}`}
                      </p>
                    </div>
                    {item.url && (
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-muted-foreground hover:text-primary"
                      >
                        <ExternalLink className="h-4 w-4" />
                      </a>
                    )}
                  </div>

                  {/* Expanded details */}
                  {expandedId === item.id && (
                    <div className="mt-4 pt-4 border-t space-y-3">
                      {item.summary && (
                        <div>
                          <h4 className="text-sm font-medium mb-1">
                            {t("regulatory.summary")}
                          </h4>
                          <p className="text-sm text-muted-foreground">
                            {item.summary}
                          </p>
                        </div>
                      )}
                      {item.reasoning && (
                        <div>
                          <h4 className="text-sm font-medium mb-1">
                            {t("regulatory.aiReasoning")}
                          </h4>
                          <p className="text-sm text-muted-foreground">
                            {item.reasoning}
                          </p>
                        </div>
                      )}
                      {item.affectedModules &&
                        item.affectedModules.length > 0 && (
                          <div>
                            <h4 className="text-sm font-medium mb-1">
                              {t("regulatory.affectedModules")}
                            </h4>
                            <div className="flex gap-1 flex-wrap">
                              {item.affectedModules.map((mod) => (
                                <Badge key={mod} variant="secondary">
                                  {enumLabel(tModules, "", mod)}
                                </Badge>
                              ))}
                            </div>
                          </div>
                        )}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex justify-center gap-2 pt-4">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  {t("regulatory.previous")}
                </Button>
                <span className="flex items-center text-sm text-muted-foreground">
                  {page} / {totalPages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t("regulatory.next")}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </ModuleGate>
  );
}
