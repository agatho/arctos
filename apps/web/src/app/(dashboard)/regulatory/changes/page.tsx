"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useDateFormat } from "@/lib/format-date";

import Link from "next/link";
import { Newspaper } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { RegulatoryChange } from "@grc/shared";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";

const CLASSIFICATION_COLORS: Record<string, string> = {
  critical: "bg-red-100 text-red-900",
  major: "bg-orange-100 text-orange-900",
  minor: "bg-yellow-100 text-yellow-900",
  informational: "bg-blue-100 text-blue-900",
};

const STATUS_COLORS: Record<string, string> = {
  new: "bg-blue-100 text-blue-900",
  under_review: "bg-yellow-100 text-yellow-900",
  assessed: "bg-green-100 text-green-900",
  acknowledged: "bg-gray-100 text-gray-700",
  not_applicable: "bg-gray-100 text-gray-500",
};

export default function RegulatoryChangesPage() {
  const t = useTranslations("regulatory");
  const { formatDay } = useDateFormat();
  const label = useEnumLabel();
  // [OP-245 · Gestalt A] Fetch on mount via `@tanstack/react-query`.
  // [OP-529] A failed load is an error state, not an empty list, and an
  // empty list says so instead of showing only the heading.
  const {
    data: changes = [],
    isPending: loading,
    isError,
  } = useQuery<RegulatoryChange[]>({
    queryKey: ["regulatory", "changes"],
    queryFn: async () => {
      const res = await fetch("/api/v1/regulatory-changes/changes?limit=50");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as RegulatoryChange[];
    },
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("changes.title")}</h1>
      </div>
      {isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("changes.loadFailed")}
        </p>
      )}
      {!isError && changes.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <Newspaper className="h-12 w-12 text-muted-foreground/40 mb-4" />
            <h2 className="text-lg font-semibold mb-1">
              {t("changes.emptyTitle")}
            </h2>
            <p className="text-sm text-muted-foreground max-w-md mb-6">
              {t("changes.emptyDescription")}
            </p>
            <Button variant="outline" asChild>
              <Link href="/regulatory/sources">{t("changes.toSources")}</Link>
            </Button>
          </CardContent>
        </Card>
      )}
      {changes.length > 0 && (
        <Card>
          <CardContent className="p-0">
            <div className="divide-y">
              {changes.map((change) => (
                <div key={change.id} className="p-4 hover:bg-muted/50">
                  <div className="flex items-center justify-between">
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm truncate">
                        {change.title}
                      </p>
                      <p className="text-xs text-muted-foreground mt-1">
                        {change.summary.substring(0, 200)}
                      </p>
                      <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                        <span>{change.jurisdiction}</span>
                        <span>
                          {enumLabel(t, "changeTypes", change.changeType)}
                        </span>
                        {change.effectiveDate && (
                          <span>
                            {t("changes.effective")}:{" "}
                            {formatDay(change.effectiveDate)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 ml-4">
                      <Badge
                        className={
                          CLASSIFICATION_COLORS[change.classification] ?? ""
                        }
                      >
                        {label("severity", change.classification)}
                      </Badge>
                      <Badge
                        className={STATUS_COLORS[change.status] ?? ""}
                        variant="outline"
                      >
                        {label("status", change.status)}
                      </Badge>
                      {change.relevanceScore && (
                        <span className="text-xs">
                          {Number(change.relevanceScore).toFixed(0)}%
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
