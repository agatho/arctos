"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import Link from "next/link";
import { findingRoute } from "@/lib/calendar-entity-route";
import {
  ArrowRight,
  Loader2,
  Network,
  ShieldAlert,
  Settings2,
  FileText,
  Layers,
  Building2,
  AlertTriangle,
  Search,
  ExternalLink,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

import type { EntityReference } from "@grc/shared";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

// ── Props ─────────────────────────────────────────────────────

interface WhereUsedTabProps {
  entityType: string;
  entityId: string;
}

// ── Entity type metadata ──────────────────────────────────────

const ENTITY_TYPE_META: Record<
  string,
  {
    icon: typeof ShieldAlert;
    color: string;
    href: (id: string) => string;
  }
> = {
  risk: {
    icon: AlertTriangle,
    color: "text-red-600",
    href: (id) => `/risks/${id}`,
  },
  control: {
    icon: ShieldAlert,
    color: "text-blue-600",
    href: (id) => `/controls/${id}`,
  },
  process: {
    icon: Settings2,
    color: "text-green-600",
    href: (id) => `/processes/${id}`,
  },
  process_step: {
    icon: Layers,
    color: "text-green-500",
    href: (id) => `/processes?step=${id}`,
  },
  asset: {
    icon: Building2,
    color: "text-purple-600",
    href: (id) => `/assets/${id}`,
  },
  document: {
    icon: FileText,
    color: "text-amber-600",
    href: (id) => `/documents/${id}`,
  },
  finding: {
    icon: Search,
    color: "text-orange-600",
    // [OP-515] `/findings/:id` and `/audit/:id` have no page
    href: (id) => findingRoute(id),
  },
  incident: {
    icon: AlertTriangle,
    color: "text-red-500",
    href: (id) => `/isms/incidents/${id}`,
  },
  vendor: {
    icon: Building2,
    color: "text-indigo-600",
    // [OP-515] vendor pages live under /tprm
    href: (id) => `/tprm/vendors/${id}`,
  },
  audit: {
    icon: Search,
    color: "text-teal-600",
    href: (id) => `/audit/executions/${id}`,
  },
  kri: {
    icon: Network,
    color: "text-yellow-600",
    href: (id) => `/risks?kri=${id}`,
  },
};

function getEntityMeta(type: string) {
  return (
    ENTITY_TYPE_META[type] ?? {
      icon: Layers,
      color: "text-gray-600",
      href: () => "#",
    }
  );
}

// ── Relationship badge ────────────────────────────────────────

const RELATIONSHIP_COLORS: Record<string, string> = {
  mitigates: "bg-blue-100 text-blue-700",
  affects: "bg-red-100 text-red-700",
  // [ARCTOS-FULL-2026-08-31 · OP-049] 4.497:1 — the only gap in the
  // -100/-700 family.
  implemented_in: "bg-green-100 text-green-800",
  documented_in: "bg-amber-100 text-amber-700",
  found_in: "bg-orange-100 text-orange-700",
  // [ARCTOS-FULL-2026-08-31 · OP-049] 3.90:1; the sibling `affects`
  // two lines up was already correctly on red-700.
  affected: "bg-red-100 text-red-700",
  tested_by: "bg-teal-100 text-teal-700",
  linked_to: "bg-gray-100 text-gray-700",
  depends_on: "bg-purple-100 text-purple-700",
};

// ── Impact depth colors ───────────────────────────────────────

const DEPTH_COLORS: Record<number, string> = {
  1: "border-red-400 bg-red-50",
  2: "border-orange-400 bg-orange-50",
  3: "border-yellow-400 bg-yellow-50",
};

// ── Component ─────────────────────────────────────────────────

export function WhereUsedTab({ entityType, entityId }: WhereUsedTabProps) {
  const t = useTranslations("platform");
  const apiErrorMessage = useApiErrorMessage();
  const label = useEnumLabel();
  // [OP-496] Group headings were hard-coded English plurals.
  const groupLabel = (type: string) =>
    t.has(`whereUsed.groups.${type}`)
      ? t(`whereUsed.groups.${type}`)
      : label("entityType", type);
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading, data and error state (pattern from
  // Wave 7b, `catalogs/objects/page.tsx`). A non-ok response becomes the
  // error `HTTP <status>` as before; the error text comes from the query's
  // error state.
  const {
    data: references = [],
    isPending: loading,
    error: queryError,
  } = useQuery<EntityReference[]>({
    queryKey: ["references", entityType, entityId],
    queryFn: async () => {
      const res = await fetch(`/api/v1/references/${entityType}/${entityId}`);
      if (!res.ok) throw await apiErrorFromResponse(res);
      const json = await res.json();
      return (json.data ?? []) as EntityReference[];
    },
  });
  const error = queryError
    ? apiErrorMessage(queryError, t("whereUsed.loadFailed"))
    : null;

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {error}
      </div>
    );
  }

  // Group references by the OTHER entity type (not the current entity)
  const grouped: Record<string, EntityReference[]> = {};
  for (const ref of references) {
    const otherType =
      ref.sourceType === entityType && ref.sourceId === entityId
        ? ref.targetType
        : ref.sourceType;
    if (!grouped[otherType]) grouped[otherType] = [];
    grouped[otherType].push(ref);
  }

  const totalCount = references.length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold">
          {t("whereUsed.title")} ({totalCount})
        </h3>
        <ImpactAnalysisDialog entityType={entityType} entityId={entityId} />
      </div>

      {totalCount === 0 ? (
        <div className="rounded-lg border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
          {t("whereUsed.noReferences")}
        </div>
      ) : (
        <div className="space-y-3">
          {Object.entries(grouped).map(([type, refs]) => {
            const meta = getEntityMeta(type);
            const Icon = meta.icon;
            return (
              <Card key={type}>
                <CardHeader className="py-3 px-4">
                  <CardTitle className="flex items-center gap-2 text-sm font-medium">
                    <Icon className={`h-4 w-4 ${meta.color}`} />
                    {groupLabel(type)} ({refs.length})
                  </CardTitle>
                </CardHeader>
                <CardContent className="px-4 pb-3 pt-0">
                  <ul className="space-y-1.5">
                    {refs.map((ref) => {
                      const otherId =
                        ref.sourceType === entityType &&
                        ref.sourceId === entityId
                          ? ref.targetId
                          : ref.sourceId;
                      return (
                        <li
                          key={ref.id}
                          className="flex items-center justify-between rounded-md border px-3 py-2 text-sm hover:bg-muted/50"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-xs text-muted-foreground truncate">
                              {otherId.slice(0, 8)}...
                            </span>
                            <Badge
                              variant="secondary"
                              className={
                                RELATIONSHIP_COLORS[ref.relationship] ??
                                "bg-gray-100 text-gray-600"
                              }
                            >
                              {enumLabel(
                                t,
                                "whereUsed.relationships",
                                ref.relationship,
                              )}
                            </Badge>
                          </div>
                          <Link
                            href={meta.href(otherId)}
                            className="ml-2 flex items-center gap-1 text-xs text-primary hover:underline whitespace-nowrap"
                          >
                            {t("whereUsed.viewDetail")}
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── Impact Analysis Dialog ────────────────────────────────────

interface ImpactData {
  rootEntityType: string;
  rootEntityId: string;
  maxDepth: number;
  totalAffected: number;
  byDepth: Record<
    number,
    Array<{ entityType: string; entityId: string; relationship: string }>
  >;
}

function ImpactAnalysisDialog({
  entityType,
  entityId,
}: {
  entityType: string;
  entityId: string;
}) {
  const t = useTranslations("platform");
  const label = useEnumLabel();
  const [open, setOpen] = useState(false);
  // [OP-245 · Shape A] Conditional fetch (`if (open) fetchImpact()`) as a
  // query with `enabled: open`. `isFetching` replaces the loading flag that
  // previously went from `false` to `true` on every open; an error yields
  // `impact === null` as before and thus the "no impact" display.
  const {
    data,
    isFetching: loading,
    error: impactError,
  } = useQuery<ImpactData | null>({
    queryKey: ["references", entityType, entityId, "impact", { maxDepth: 3 }],
    enabled: open,
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/references/${entityType}/${entityId}/impact?maxDepth=3`,
      );
      if (!res.ok) throw await apiErrorFromResponse(res);
      const json = await res.json();
      return (json.data ?? null) as ImpactData | null;
    },
  });
  const impact = impactError ? null : (data ?? null);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Network className="h-4 w-4" />
          {t("whereUsed.analyzeImpact")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Network className="h-5 w-5" />
            {t("whereUsed.impactAnalysis")}
          </DialogTitle>
        </DialogHeader>
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : impact ? (
          <div className="space-y-4">
            <div className="rounded-lg border bg-muted/30 p-3 text-sm">
              {t("whereUsed.totalAffected")}:{" "}
              <strong>{impact.totalAffected}</strong>
            </div>
            {[1, 2, 3].map((depth) => {
              const items = impact.byDepth[depth];
              if (!items?.length) return null;
              const depthStyle =
                DEPTH_COLORS[depth] ?? "border-gray-300 bg-gray-50";
              return (
                <div
                  key={depth}
                  className={`rounded-lg border-2 p-3 ${depthStyle}`}
                >
                  <h4 className="text-sm font-semibold mb-2">
                    {depth === 1
                      ? t("whereUsed.directlyAffected")
                      : t("whereUsed.indirectlyAffected", { depth })}{" "}
                    ({items.length})
                  </h4>
                  <ul className="space-y-1">
                    {items.map((item, idx) => {
                      const meta = getEntityMeta(item.entityType);
                      const Icon = meta.icon;
                      return (
                        <li
                          key={`${item.entityType}-${item.entityId}-${idx}`}
                          className="flex items-center gap-2 text-sm"
                        >
                          <Icon className={`h-3.5 w-3.5 ${meta.color}`} />
                          <span>{label("entityType", item.entityType)}</span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {item.entityId.slice(0, 8)}...
                          </span>
                          <Badge
                            variant="secondary"
                            className={
                              RELATIONSHIP_COLORS[item.relationship] ??
                              "bg-gray-100 text-gray-600"
                            }
                          >
                            {enumLabel(
                              t,
                              "whereUsed.relationships",
                              item.relationship,
                            )}
                          </Badge>
                          <Link
                            href={meta.href(item.entityId)}
                            className="ml-auto text-xs text-primary hover:underline"
                          >
                            <ArrowRight className="h-3 w-3" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-center py-8 text-sm text-muted-foreground">
            {t("whereUsed.noImpact")}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
