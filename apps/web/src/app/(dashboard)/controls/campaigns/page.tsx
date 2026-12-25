"use client";

import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Loader2, RefreshCcw, ClipboardList } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { CreateCampaignButton } from "@/components/control/create-campaign-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { CampaignStatus } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface CampaignRow {
  id: string;
  name: string;
  description?: string;
  status: CampaignStatus;
  periodStart: string;
  periodEnd: string;
  responsibleName?: string;
  totalTests: number;
  completedTests: number;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function statusBadgeClass(status: CampaignStatus): string {
  const map: Record<CampaignStatus, string> = {
    draft: "bg-gray-100 text-gray-700 border-gray-200",
    active: "bg-blue-100 text-blue-800 border-blue-200",
    completed: "bg-emerald-100 text-emerald-800 border-emerald-200",
    cancelled: "bg-red-100 text-red-800 border-red-200",
  };
  return map[status] ?? "bg-gray-100 text-gray-600 border-gray-200";
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function CampaignsPage() {
  return (
    <ModuleGate moduleKey="ics">
      <ModuleTabNav />
      <CampaignsPageInner />
    </ModuleGate>
  );
}

function CampaignsPageInner() {
  const t = useTranslations("controls");
  const { formatDate } = useDateFormat();
  const _router = useRouter();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields an empty list as
  // before.
  const {
    data: campaigns = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<CampaignRow[]>({
    queryKey: ["controls", "campaigns"],
    queryFn: async () => {
      // [OP-466] `/controls/campaigns` resolved to `controls/[id]` and
      // answered 404; the list lives under `control-test-campaigns`, which
      // does not carry test counts, so they default to zero.
      const res = await fetch("/api/v1/control-test-campaigns?limit=100");
      if (!res.ok) return [];
      const json = await res.json();
      return ((json.data ?? []) as Partial<CampaignRow>[]).map(
        (c) =>
          ({
            ...c,
            totalTests: c.totalTests ?? 0,
            completedTests: c.completedTests ?? 0,
          }) as CampaignRow,
      );
    },
  });

  const fetchCampaigns = useCallback(async () => {
    await refetch();
  }, [refetch]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {t("campaigns.title")}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {t("campaigns.subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchCampaigns()}
            disabled={isFetching}
          >
            <RefreshCcw size={14} />
          </Button>
          {/* [OP-517] Opens the create dialog; hidden from roles the route
              refuses. */}
          <CreateCampaignButton onCreated={() => void fetchCampaigns()} />
        </div>
      </div>

      {campaigns.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 py-12">
          <ClipboardList size={28} className="text-gray-400 mb-3" />
          <p className="text-sm font-medium text-gray-500">
            {t("campaigns.empty")}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {campaigns.map((c) => {
            const pct =
              c.totalTests > 0
                ? Math.round((c.completedTests / c.totalTests) * 100)
                : 0;
            return (
              <Link key={c.id} href={`/controls/campaigns/${c.id}`}>
                <Card className="hover:border-blue-300 transition-colors cursor-pointer">
                  <CardContent className="py-4">
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-blue-700 hover:text-blue-900">
                          {c.name}
                        </span>
                        <Badge
                          variant="outline"
                          className={statusBadgeClass(c.status)}
                        >
                          {t(`campaigns.status.${c.status}`)}
                        </Badge>
                      </div>
                      <span className="text-xs text-gray-500">
                        {formatDate(c.periodStart)} - {formatDate(c.periodEnd)}
                      </span>
                    </div>
                    {c.description && (
                      <p className="text-xs text-gray-500 mb-2">
                        {c.description}
                      </p>
                    )}
                    <div className="flex items-center gap-3">
                      <div className="flex-1 h-2 rounded-full bg-gray-200 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-blue-600 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <span className="text-xs font-medium text-gray-600 shrink-0">
                        {c.completedTests}/{c.totalTests} ({pct}%)
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
