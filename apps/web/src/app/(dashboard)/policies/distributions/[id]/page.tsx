"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useRouter, useParams } from "next/navigation";
import {
  ArrowLeft,
  Loader2,
  Play,
  Square,
  Send,
  Download,
  RefreshCcw,
  Users,
  CheckCircle,
  AlertTriangle,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useDateFormat } from "@/lib/format-date";
import type {
  PolicyDistributionWithStats,
  PolicyAcknowledgmentWithUser,
} from "@grc/shared";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

// [OP-523] activate, close and the reminder POST admit these roles. The
// auditor reads the distribution and exports it, but changes nothing.
const MANAGE_ROLES = ["admin", "risk_manager", "dpo"] as const;

export default function DistributionDetailPage() {
  const { formatDateTime } = useDateFormat();
  const t = useTranslations("policies");
  const apiErrorMessage = useApiErrorMessage();
  const router = useRouter();
  const { formatDate } = useDateFormat();
  const params = useParams();
  const id = params.id as string;

  const [actionLoading, setActionLoading] = useState(false);
  const canManage = useHasOrgRole(MANAGE_ROLES);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The two fetches always ran together and
  // are read together — hence one query. Non-ok responses yield `null` or
  // an empty list respectively, as before.
  const {
    data: bundle,
    isPending: loading,
    refetch,
  } = useQuery<{
    dist: PolicyDistributionWithStats | null;
    acknowledgments: PolicyAcknowledgmentWithUser[];
  }>({
    queryKey: ["policies", "distributions", id, "detail"],
    queryFn: async () => {
      const [distRes, complianceRes] = await Promise.all([
        fetch(`/api/v1/policies/distributions/${id}`),
        fetch(`/api/v1/policies/distributions/${id}/compliance?limit=50`),
      ]);

      let dist: PolicyDistributionWithStats | null = null;
      let acknowledgments: PolicyAcknowledgmentWithUser[] = [];
      if (distRes.ok) {
        const json = await distRes.json();
        dist = (json.data ?? null) as PolicyDistributionWithStats | null;
      }
      if (complianceRes.ok) {
        const json = await complianceRes.json();
        acknowledgments = (json.data ?? []) as PolicyAcknowledgmentWithUser[];
      }
      return { dist, acknowledgments };
    },
  });
  const dist = bundle?.dist ?? null;
  const acknowledgments = bundle?.acknowledgments ?? [];

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleActivate = async () => {
    setActionLoading(true);
    try {
      const res = await fetch(`/api/v1/policies/distributions/${id}/activate`, {
        method: "POST",
      });
      if (res.ok) {
        fetchData();
      } else {
        alert(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("errors.activateFailed"),
          ),
        );
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleClose = async () => {
    setActionLoading(true);
    try {
      const res = await fetch(`/api/v1/policies/distributions/${id}/close`, {
        method: "POST",
      });
      if (res.ok) {
        fetchData();
      } else {
        alert(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("errors.closeFailed"),
          ),
        );
      }
    } finally {
      setActionLoading(false);
    }
  };

  const handleSendReminder = async (userIds: string[]) => {
    const res = await fetch(`/api/v1/policies/distributions/${id}/overdue`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userIds }),
    });
    if (res.ok) {
      fetchData();
    }
  };

  const handleExportPdf = async () => {
    const res = await fetch(`/api/v1/policies/distributions/${id}/export-pdf`);
    if (res.ok) {
      const json = await res.json();
      // Create downloadable JSON (to be replaced with actual PDF generation)
      const blob = new Blob([JSON.stringify(json.data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = window.document.createElement("a");
      a.href = url;
      a.download = `policy-audit-report-${id}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!dist) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">{t("notFound")}</p>
      </div>
    );
  }

  const statusColors: Record<string, string> = {
    draft: "bg-gray-100 text-gray-800",
    active: "bg-green-100 text-green-800",
    closed: "bg-blue-100 text-blue-800",
  };

  const ackStatusColors: Record<string, string> = {
    acknowledged: "bg-green-100 text-green-800",
    pending: "bg-yellow-100 text-yellow-800",
    overdue: "bg-red-100 text-red-800",
    failed_quiz: "bg-orange-100 text-orange-800",
  };

  return (
    <ModuleGate moduleKey="dms">
      <ModuleTabNav />
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => router.push("/policies/distributions")}
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                {dist.title}
              </h1>
              <p className="text-muted-foreground">
                {dist.documentTitle} v{dist.documentVersion}
              </p>
            </div>
            <Badge className={statusColors[dist.status]}>
              {t(`status.${dist.status}`)}
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" onClick={fetchData}>
              <RefreshCcw className="h-4 w-4" />
            </Button>
            {canManage && dist.status === "draft" && (
              <Button onClick={handleActivate} disabled={actionLoading}>
                {actionLoading ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Play className="mr-2 h-4 w-4" />
                )}
                {t("distribution.activate")}
              </Button>
            )}
            {canManage && dist.status === "active" && (
              <Button
                variant="outline"
                onClick={handleClose}
                disabled={actionLoading}
              >
                {actionLoading ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Square className="mr-2 h-4 w-4" />
                )}
                {t("distribution.close")}
              </Button>
            )}
            <Button variant="outline" onClick={handleExportPdf}>
              <Download className="mr-2 h-4 w-4" />
              {t("distribution.exportPdf")}
            </Button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid gap-4 md:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>{t("kpi.totalRecipients")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-muted-foreground" />
                <span className="text-2xl font-bold">
                  {dist.totalRecipients}
                </span>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>{t("kpi.acknowledged")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-2">
                <CheckCircle className="h-5 w-5 text-green-600" />
                <span className="text-2xl font-bold">{dist.acknowledged}</span>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>{t("kpi.overdue")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-red-600" />
                <span className="text-2xl font-bold">{dist.overdue}</span>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>{t("kpi.complianceRate")}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-2">
                <span className="text-2xl font-bold">
                  {dist.complianceRate}%
                </span>
                <Progress value={Number(dist.complianceRate)} className="h-2" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Distribution Details */}
        <Card>
          <CardHeader>
            <CardTitle>{t("distribution.details")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">
              <div>
                <p className="font-medium text-muted-foreground">
                  {t("distribution.deadline")}
                </p>
                <p>{formatDate(dist.deadline)}</p>
              </div>
              <div>
                <p className="font-medium text-muted-foreground">
                  {t("distribution.mandatory")}
                </p>
                <Badge variant={dist.isMandatory ? "destructive" : "secondary"}>
                  {dist.isMandatory ? t("mandatory") : t("optional")}
                </Badge>
              </div>
              <div>
                <p className="font-medium text-muted-foreground">
                  {t("create.enableQuiz")}
                </p>
                <p>
                  {dist.requiresQuiz
                    ? `${t("yes")} (${dist.quizPassThreshold}%)`
                    : t("no")}
                </p>
              </div>
              {dist.distributedAt && (
                <div>
                  <p className="font-medium text-muted-foreground">
                    {t("distribution.distributedAt")}
                  </p>
                  <p>{formatDateTime(dist.distributedAt)}</p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Acknowledgment List */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>{t("distribution.acknowledgments")}</CardTitle>
              {canManage && dist.overdue > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const overdueIds = acknowledgments
                      .filter(
                        (a) => a.status === "overdue" || a.status === "pending",
                      )
                      .map((a) => a.userId);
                    handleSendReminder(overdueIds);
                  }}
                >
                  <Send className="mr-2 h-3 w-3" />
                  {t("distribution.sendReminders")}
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {acknowledgments.map((ack) => (
                <div
                  key={ack.id}
                  className="flex items-center justify-between rounded-lg border p-3"
                >
                  <div className="flex items-center gap-3">
                    <div>
                      <p className="font-medium text-sm">
                        {ack.userName ?? ack.userEmail}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {ack.department ?? "-"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {ack.quizScore !== undefined && ack.quizScore !== null && (
                      <span className="text-xs text-muted-foreground">
                        {t("quiz.score")}: {ack.quizScore}%
                      </span>
                    )}
                    {ack.acknowledgedAt && (
                      <span className="text-xs text-muted-foreground">
                        {formatDateTime(ack.acknowledgedAt)}
                      </span>
                    )}
                    <Badge className={ackStatusColors[ack.status]}>
                      {t(`ackStatus.${ack.status}`)}
                    </Badge>
                    {canManage &&
                      (ack.status === "pending" ||
                        ack.status === "overdue") && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleSendReminder([ack.userId])}
                        >
                          <Send className="h-3 w-3" />
                        </Button>
                      )}
                  </div>
                </div>
              ))}
              {acknowledgments.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-4">
                  {t("distribution.noAcknowledgments")}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </ModuleGate>
  );
}
