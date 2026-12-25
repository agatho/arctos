"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  Loader2,
  Activity,
  Clock,
  CheckCircle2,
  ShieldAlert,
} from "lucide-react";

import { toast } from "sonner";

import { ModuleGate } from "@/components/module/module-gate";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDateFormat } from "@/lib/format-date";
import type { UnvalidatedJson } from "@/lib/unvalidated-json";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

interface CockpitData {
  stats: {
    draft: number;
    in_review: number;
    approved: number;
    published: number;
    archived: number;
    critical_processes: number;
    total: number;
  };
  quadrants: {
    inReview: UnvalidatedJson[];
    pendingApproval: UnvalidatedJson[];
    overdueReview: UnvalidatedJson[];
    criticalRisks: UnvalidatedJson[];
  };
}

export default function CockpitPage() {
  const t = useTranslations("bpmOverhaul");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate } = useDateFormat();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkPending, setBulkPending] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The spinner used to depend on EVERY fetch
  // (including the one after the bulk approval), hence `isFetching`.
  const {
    data = null,
    isFetching: loading,
    refetch,
  } = useQuery<CockpitData | null>({
    queryKey: ["processes", "cockpit"],
    queryFn: async () => {
      const resp = await fetch(`/api/v1/processes/cockpit`);
      if (!resp.ok) return null;
      const j = await resp.json();
      return (j.data ?? null) as CockpitData | null;
    },
  });

  const reload = async () => {
    await refetch();
  };

  const toggleSelect = (id: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const bulkApprove = async (targetStatus: "approved" | "published") => {
    if (selected.size === 0) {
      toast.error(t("cockpit.selectAtLeastOne"));
      return;
    }
    setBulkPending(true);
    try {
      const resp = await fetch(`/api/v1/processes/bulk-approve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          processIds: Array.from(selected),
          targetStatus,
          signoffType: targetStatus === "published" ? "publish" : "approval",
          signerRole: "quality_manager",
        }),
      });
      if (resp.ok) {
        const j = await resp.json();
        toast.success(
          t("cockpit.bulkResult", {
            successful: j.data.successful,
            total: j.data.total,
            status: targetStatus,
            skipped: j.data.skipped ?? 0,
          }),
        );
        setSelected(new Set());
        await reload();
      } else {
        toast.error(
          apiErrorMessage(
            await apiErrorFromResponse(resp),
            t("cockpit.bulkApproveFailed"),
          ),
        );
      }
    } finally {
      setBulkPending(false);
    }
  };

  return (
    <ModuleGate moduleKey="bpm">
      <div className="space-y-4 p-4">
        <div>
          <h1 className="text-2xl font-bold">{t("cockpit.title")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("cockpit.subtitle")}
          </p>
        </div>

        {loading && (
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" />
        )}

        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <StatCard
                label={t("cockpit.stats.total")}
                value={data.stats.total}
              />
              <StatCard
                label={t("cockpit.stats.draft")}
                value={data.stats.draft}
              />
              <StatCard
                label={t("cockpit.inReview")}
                value={data.stats.in_review}
                tone="info"
              />
              <StatCard
                label={t("cockpit.stats.approved")}
                value={data.stats.approved}
                tone="warn"
              />
              <StatCard
                label={t("cockpit.stats.published")}
                value={data.stats.published}
                tone="ok"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Quadrant
                title={t("cockpit.inReview")}
                icon={<Activity className="h-5 w-5 text-blue-600" />}
                rows={data.quadrants.inReview}
                renderRow={(r) => (
                  <>
                    <strong>{r.name}</strong>
                    <div className="text-xs text-muted-foreground">
                      {t("cockpit.ownerReviewer", {
                        owner: r.owner_name ?? "—",
                        reviewer: r.reviewer_name ?? "—",
                      })}
                    </div>
                  </>
                )}
              />
              <Card>
                <CardHeader className="flex flex-row items-center justify-between">
                  <div>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <CheckCircle2 className="h-5 w-5 text-amber-600" />
                      {t("cockpit.pendingApprovalQm")}
                    </CardTitle>
                    <CardDescription>
                      {t("cockpit.itemCount", {
                        count: data.quadrants.pendingApproval.length,
                      })}
                      {selected.size > 0 &&
                        ` · ${t("cockpit.selectedCount", { count: selected.size })}`}
                    </CardDescription>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={selected.size === 0 || bulkPending}
                      onClick={() => bulkApprove("published")}
                    >
                      {t("cockpit.bulkPublish")}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  {data.quadrants.pendingApproval.length === 0 ? (
                    <p className="text-center text-sm text-muted-foreground">
                      {t("cockpit.nothingPending")}
                    </p>
                  ) : (
                    <ul className="max-h-96 space-y-1 overflow-auto">
                      {data.quadrants.pendingApproval
                        .slice(0, 25)
                        .map((r: UnvalidatedJson) => (
                          <li
                            key={r.id}
                            className="flex items-start gap-2 rounded p-2 hover:bg-muted"
                          >
                            <input
                              type="checkbox"
                              className="mt-1"
                              checked={selected.has(r.id)}
                              onChange={() => toggleSelect(r.id)}
                            />
                            <Link
                              href={`/processes/${r.id}`}
                              className="flex-1 block"
                            >
                              <strong>{r.name}</strong>
                              <div className="text-xs text-muted-foreground">
                                {t("cockpit.owner", {
                                  owner: r.owner_name ?? "—",
                                })}
                              </div>
                            </Link>
                          </li>
                        ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
              <Quadrant
                title={t("cockpit.overdueReview")}
                icon={<Clock className="h-5 w-5 text-red-600" />}
                rows={data.quadrants.overdueReview}
                renderRow={(r) => (
                  <>
                    <strong>{r.name}</strong>
                    <div className="text-xs text-muted-foreground">
                      {t("cockpit.ownerDue", {
                        owner: r.owner_name ?? "—",
                        due: formatDate(r.review_date),
                      })}
                    </div>
                  </>
                )}
              />
              <Quadrant
                title={t("cockpit.criticalRisks")}
                icon={<ShieldAlert className="h-5 w-5 text-red-600" />}
                rows={data.quadrants.criticalRisks}
                renderRow={(r) => (
                  <>
                    <strong>{r.name}</strong>
                    <Badge className="ml-2 bg-red-600 text-white">
                      {t("cockpit.criticalCount", { count: r.critical_count })}
                    </Badge>
                  </>
                )}
              />
            </div>
          </>
        )}
      </div>
    </ModuleGate>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "info" | "warn" | "ok";
}) {
  const color =
    tone === "info"
      ? "text-blue-700"
      : tone === "warn"
        ? "text-amber-700"
        : tone === "ok"
          ? "text-emerald-700"
          : "text-foreground";
  return (
    <Card>
      <CardContent className="p-4">
        <div className="text-xs uppercase text-muted-foreground">{label}</div>
        <div className={`text-3xl font-bold ${color}`}>{value}</div>
      </CardContent>
    </Card>
  );
}

function Quadrant({
  title,
  icon,
  rows,
  renderRow,
}: {
  title: string;
  icon: React.ReactNode;
  rows: UnvalidatedJson[];
  renderRow: (r: UnvalidatedJson) => React.ReactNode;
}) {
  const t = useTranslations("bpmOverhaul");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          {icon}
          {title}
        </CardTitle>
        <CardDescription>
          {t("cockpit.itemCount", { count: rows.length })}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground">
            {t("cockpit.nothingHere")}
          </p>
        ) : (
          <ul className="max-h-96 space-y-1 overflow-auto">
            {rows.slice(0, 25).map((r, i) => (
              <li key={i} className="rounded p-2 hover:bg-muted">
                <Link href={`/processes/${r.id}`} className="block">
                  {renderRow(r)}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
