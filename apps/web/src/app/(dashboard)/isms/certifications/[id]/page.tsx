"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { localizedText } from "@/lib/catalog-entry-text";
import { useEnumLabel } from "@/lib/enum-label";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Loader2,
  RefreshCcw,
  Camera,
  ArrowLeft,
  CheckCircle2,
  XCircle,
  FileDown,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

interface GapItem {
  id: string;
  catalogCode: string;
  catalogTitleDe: string;
  catalogTitleEn: string;
  implementation: string;
  applicability: string;
  controlId: string | null;
}

interface Snapshot {
  id: string;
  framework: string;
  score: number;
  gapCount: number;
  passedCount: number;
  totalChecks: number;
  createdAt: string;
}

export default function CertificationDetailPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <CertDetailInner />
    </ModuleGate>
  );
}

function CertDetailInner() {
  const { formatDate: _formatDate, formatDateTime } = useDateFormat();
  const t = useTranslations("certifications");
  const locale = useLocale();
  const params = useParams();
  const _router = useRouter();
  const frameworkId = params.id as string;

  const [snapshotLoading, setSnapshotLoading] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). Both partial fetches were always loaded
  // together, hence one query with one result object.
  const {
    data,
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<{
    gaps: GapItem[];
    gapStats: Record<string, number>;
    snapshots: Snapshot[];
  }>({
    queryKey: ["isms", "certification", frameworkId, "gaps-and-snapshots"],
    queryFn: async () => {
      const [gapRes, snapRes] = await Promise.all([
        fetch("/api/v1/isms/certification/gaps?limit=50"),
        fetch(`/api/v1/isms/certification/snapshots?framework=${frameworkId}`),
      ]);

      let gaps: GapItem[] = [];
      let gapStats: Record<string, number> = {};
      if (gapRes.ok) {
        const json = await gapRes.json();
        gaps = json.data ?? [];
        gapStats = json.stats ?? {};
      }
      let snapshots: Snapshot[] = [];
      if (snapRes.ok) {
        const json = await snapRes.json();
        snapshots = json.data ?? [];
      }
      return { gaps, gapStats, snapshots };
    },
  });
  const gaps = data?.gaps ?? [];
  const gapStats = data?.gapStats ?? {};
  const snapshots = data?.snapshots ?? [];

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleCreateSnapshot = useCallback(async () => {
    setSnapshotLoading(true);
    try {
      const res = await fetch("/api/v1/isms/certification/snapshots", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ framework: frameworkId }),
      });
      if (res.ok) {
        await fetchData();
      }
    } finally {
      setSnapshotLoading(false);
    }
  }, [frameworkId, fetchData]);

  if (loading && gaps.length === 0) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  const frameworkNames: Record<string, string> = {
    iso27001: "ISO 27001",
    soc2: "SOC 2",
    tisax: "TISAX",
    c5: "BSI C5",
    iso22301: "ISO 22301",
    iso27701: "ISO 27701",
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link href="/isms/certifications">
            <Button variant="ghost" size="sm">
              <ArrowLeft size={14} />
            </Button>
          </Link>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              {frameworkNames[frameworkId] ?? frameworkId}
            </h1>
            <p className="text-sm text-gray-500 mt-1">{t("gapAnalysis")}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleCreateSnapshot}
            disabled={snapshotLoading}
          >
            <Camera size={14} className="mr-1" />
            {snapshotLoading ? t("creating") : t("createSnapshot")}
          </Button>
          <Link href={`/isms/certifications/${frameworkId}/audit-prep`}>
            <Button variant="outline" size="sm">
              <FileDown size={14} className="mr-1" />
              {t("auditPrep")}
            </Button>
          </Link>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            disabled={isFetching}
          >
            <RefreshCcw
              size={14}
              className={isFetching ? "animate-spin" : ""}
            />
          </Button>
        </div>
      </div>

      {/* Gap Stats */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-lg border border-red-200 bg-red-50 p-4">
          <p className="text-xs font-medium text-red-700">
            {t("notImplemented")}
          </p>
          <p className="text-2xl font-bold text-red-800">
            {gapStats.notImplemented ?? 0}
          </p>
        </div>
        <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-4">
          <p className="text-xs font-medium text-yellow-700">{t("planned")}</p>
          <p className="text-2xl font-bold text-yellow-800">
            {gapStats.planned ?? 0}
          </p>
        </div>
        <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
          <p className="text-xs font-medium text-blue-700">
            {t("partiallyImplemented")}
          </p>
          <p className="text-2xl font-bold text-blue-800">
            {gapStats.partiallyImplemented ?? 0}
          </p>
        </div>
      </div>

      {/* Gap Analysis Table */}
      <div className="rounded-lg border border-gray-200 bg-white">
        <div className="p-4 border-b border-gray-100">
          <h2 className="text-base font-semibold text-gray-900">
            {t("openGapsTitle")}
          </h2>
          <p className="text-sm text-gray-500 mt-1">
            {gapStats.total ?? 0} {t("controlsNeedAttention")}
          </p>
        </div>
        {gaps.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-400">
            {t("noGaps")}
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {gaps.map((gap) => (
              <div
                key={gap.id}
                className="px-4 py-3 flex items-center justify-between"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {gap.controlId ? (
                    <CheckCircle2 className="h-4 w-4 text-yellow-500 shrink-0" />
                  ) : (
                    <XCircle className="h-4 w-4 text-red-500 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">
                      <span className="font-mono text-gray-400 mr-2">
                        {gap.catalogCode}
                      </span>
                      {localizedText(
                        locale,
                        gap.catalogTitleDe,
                        gap.catalogTitleEn,
                      )}
                    </p>
                  </div>
                </div>
                <ImplementationBadge implementation={gap.implementation} />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Snapshot History */}
      <div className="rounded-lg border border-gray-200 bg-white">
        <div className="p-4 border-b border-gray-100">
          <h2 className="text-base font-semibold text-gray-900">
            {t("snapshotHistory")}
          </h2>
        </div>
        {snapshots.length === 0 ? (
          <div className="p-8 text-center text-sm text-gray-400">
            {t("noSnapshots")}
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="px-4 py-3 flex items-center justify-between"
              >
                <div>
                  <p className="text-sm font-medium text-gray-900">
                    {formatDateTime(snap.createdAt, {
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {snap.passedCount}/{snap.totalChecks} {t("checksPassed")} |{" "}
                    {snap.gapCount} {t("gaps")}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-16 h-2 bg-gray-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${
                        snap.score >= 75
                          ? "bg-green-500"
                          : snap.score >= 50
                            ? "bg-yellow-500"
                            : "bg-red-500"
                      }`}
                      style={{ width: `${snap.score}%` }}
                    />
                  </div>
                  <span className="text-sm font-bold text-gray-700 w-12 text-right">
                    {snap.score}%
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// [OP-496] Labels from the shared status vocabulary; the badge carried its own
// German-only map.
const IMPLEMENTATION_COLORS: Record<string, string> = {
  not_implemented: "bg-red-100 text-red-900 border-red-200",
  planned: "bg-yellow-100 text-yellow-900 border-yellow-200",
  partially_implemented: "bg-blue-100 text-blue-900 border-blue-200",
  implemented: "bg-green-100 text-green-900 border-green-200",
};

function ImplementationBadge({ implementation }: { implementation: string }) {
  const label = useEnumLabel();
  return (
    <Badge
      variant="outline"
      className={`text-[10px] ${IMPLEMENTATION_COLORS[implementation] ?? ""}`}
    >
      {label("status", implementation)}
    </Badge>
  );
}
