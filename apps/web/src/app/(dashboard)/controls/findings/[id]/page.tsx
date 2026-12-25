"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import {
  ArrowLeft,
  Loader2,
  AlertTriangle,
  User,
  Calendar,
  Activity,
  FileCheck,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { FindingSeverityBadge } from "@/components/control/finding-severity-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CreateRemediationButton } from "@/components/programme/create-remediation-button";
import { FindingStatusActions } from "@/components/control/finding-status-actions";
import type { Finding, FindingStatus } from "@grc/shared";
import { EntityEvidencePanel } from "@/components/control/evidence/entity-evidence-panel";
import { useDateFormat } from "@/lib/format-date";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface FindingDetail extends Finding {
  ownerName?: string;
  controlTitle?: string;
}

interface StatusHistoryEntry {
  id: string;
  fromStatus: FindingStatus;
  toStatus: FindingStatus;
  // [OP-472] Null when the change was made by a job, not a person.
  changedBy: string | null;
  changedAt: string;
  comment?: string;
}

interface AuditLogEntry {
  id: string;
  userName: string | null;
  action: string;
  changes: Record<string, { old: unknown; new: unknown }> | null;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function statusBadgeClass(status: FindingStatus): string {
  const map: Record<FindingStatus, string> = {
    identified: "bg-gray-100 text-gray-700 border-gray-200",
    in_remediation: "bg-blue-100 text-blue-800 border-blue-200",
    remediated: "bg-cyan-100 text-cyan-800 border-cyan-200",
    verified: "bg-emerald-100 text-emerald-800 border-emerald-200",
    accepted: "bg-yellow-100 text-yellow-800 border-yellow-200",
    closed: "bg-slate-200 text-slate-600 border-slate-300",
  };
  return map[status] ?? "bg-gray-100 text-gray-600 border-gray-200";
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function FindingDetailPage() {
  return (
    <ModuleGate moduleKey="ics">
      <ModuleTabNav />
      <FindingDetailInner />
    </ModuleGate>
  );
}

function FindingDetailInner() {
  const t = useTranslations("findings");
  const tAuditLabels = useTranslations("auditLabels");
  const params = useParams();
  const router = useRouter();
  const findingId = params.id as string;
  const { formatDate } = useDateFormat();

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The four requests were always made
  // together, hence one query with one object as its result.
  const { data, isPending: loading } = useQuery<{
    finding: FindingDetail | null;
    statusHistory: StatusHistoryEntry[];
    auditLog: AuditLogEntry[];
  }>({
    queryKey: ["findings", "detail", findingId],
    queryFn: async () => {
      const [findingRes, historyRes, logRes] = await Promise.all([
        fetch(`/api/v1/findings/${findingId}`),
        fetch(`/api/v1/findings/${findingId}/status-history`),
        fetch(
          `/api/v1/audit-log?entityType=finding&entityId=${findingId}&limit=50`,
        ),
      ]);
      let finding: FindingDetail | null = null;
      let statusHistory: StatusHistoryEntry[] = [];
      let auditLog: AuditLogEntry[] = [];
      if (findingRes.ok) {
        const json = await findingRes.json();
        finding = json.data ?? null;
      }
      if (historyRes.ok) {
        const json = await historyRes.json();
        statusHistory = json.data ?? [];
      }
      if (logRes.ok) {
        const json = await logRes.json();
        auditLog = json.data ?? [];
      }
      return { finding, statusHistory, auditLog };
    },
  });

  const queryClient = useQueryClient();
  // [OP-515] reload the finding, its status history and audit log
  const refreshDetail = () =>
    queryClient.invalidateQueries({
      queryKey: ["findings", "detail", findingId],
    });

  const finding = data?.finding ?? null;
  const statusHistory = data?.statusHistory ?? [];
  const auditLog = data?.auditLog ?? [];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (!finding) {
    return (
      <div className="space-y-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push("/controls/findings")}
        >
          <ArrowLeft size={16} />
          {t("backToList")}
        </Button>
        <div className="flex flex-col items-center justify-center py-12">
          <AlertTriangle size={32} className="text-gray-400 mb-3" />
          <p className="text-sm text-gray-500">{t("notFound")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push("/controls/findings")}
          >
            <ArrowLeft size={16} />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              {finding.title}
            </h1>
            <div className="flex items-center gap-2 mt-1">
              <FindingSeverityBadge severity={finding.severity} />
              <Badge
                variant="outline"
                className={statusBadgeClass(finding.status)}
              >
                {t(`status.${finding.status}`)}
              </Badge>
            </div>
          </div>
        </div>
        <div className="flex items-start gap-2">
          {/* [OP-515] move the finding through remediation */}
          <FindingStatusActions
            findingId={finding.id}
            status={finding.status}
            onChanged={refreshDetail}
          />
          <CreateRemediationButton
            findingId={finding.id}
            findingTitle={finding.title}
            findingSeverity={finding.severity}
          />
        </div>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">{t("tabs.overview")}</TabsTrigger>
          <TabsTrigger value="statusHistory">
            {t("tabs.statusHistory")}
          </TabsTrigger>
          <TabsTrigger value="verification">
            {t("tabs.verification")}
          </TabsTrigger>
          <TabsTrigger value="evidence">{t("tabs.evidence")}</TabsTrigger>
          <TabsTrigger value="history">{t("tabs.history")}</TabsTrigger>
        </TabsList>

        {/* Overview */}
        <TabsContent value="overview" className="mt-4 space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">
                  {t("tabs.overview")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {finding.description && (
                  <div>
                    <p className="text-xs font-medium text-gray-500 mb-1">
                      {t("form.description")}
                    </p>
                    <p className="text-sm text-gray-700 whitespace-pre-wrap">
                      {finding.description}
                    </p>
                  </div>
                )}
                {finding.remediationPlan && (
                  <div>
                    <p className="text-xs font-medium text-gray-500 mb-1">
                      {t("form.remediationPlan")}
                    </p>
                    <p className="text-sm text-gray-700 whitespace-pre-wrap">
                      {finding.remediationPlan}
                    </p>
                  </div>
                )}
                {finding.controlTitle && (
                  <div>
                    <p className="text-xs font-medium text-gray-500 mb-1">
                      {t("form.linkedControl")}
                    </p>
                    <p className="text-sm text-blue-600">
                      {finding.controlTitle}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("metadata")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex items-center gap-2">
                  <User size={14} className="text-gray-400" />
                  <span className="text-gray-500">{t("form.owner")}:</span>
                  <span className="font-medium">
                    {finding.ownerName ?? "\u2014"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <AlertTriangle size={14} className="text-gray-400" />
                  <span className="text-gray-500">{t("form.source")}:</span>
                  <span className="font-medium">
                    {t(`source.${finding.source}`)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Calendar size={14} className="text-gray-400" />
                  <span className="text-gray-500">{t("form.dueDate")}:</span>
                  <span className="font-medium">
                    {formatDate(finding.remediationDueDate)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Activity size={14} className="text-gray-400" />
                  <span className="text-gray-500">{t("form.createdAt")}:</span>
                  <span className="font-medium">
                    {formatDate(finding.createdAt)}
                  </span>
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* Status History */}
        <TabsContent value="statusHistory" className="mt-4">
          {statusHistory.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 py-12">
              <Activity size={28} className="text-gray-400 mb-3" />
              <p className="text-sm text-gray-500">
                {t("statusHistory.empty")}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {statusHistory.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3"
                >
                  <Activity size={14} className="text-gray-400 shrink-0" />
                  <div className="flex-1">
                    <p className="text-sm">
                      <span className="font-medium">
                        {entry.changedBy ?? tAuditLabels("systemActor")}
                      </span>{" "}
                      <Badge
                        variant="outline"
                        className={statusBadgeClass(entry.fromStatus)}
                      >
                        {t(`status.${entry.fromStatus}`)}
                      </Badge>
                      {" -> "}
                      <Badge
                        variant="outline"
                        className={statusBadgeClass(entry.toStatus)}
                      >
                        {t(`status.${entry.toStatus}`)}
                      </Badge>
                    </p>
                    {entry.comment && (
                      <p className="text-xs text-gray-500 mt-1">
                        {entry.comment}
                      </p>
                    )}
                  </div>
                  <span className="text-xs text-gray-400">
                    {formatDate(entry.changedAt)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Verification */}
        <TabsContent value="verification" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                {t("tabs.verification")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center gap-2">
                <FileCheck size={14} className="text-gray-400" />
                <span className="text-gray-500">
                  {t("verification.remediatedAt")}:
                </span>
                <span className="font-medium">
                  {formatDate(finding.remediatedAt)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <FileCheck size={14} className="text-gray-400" />
                <span className="text-gray-500">
                  {t("verification.verifiedAt")}:
                </span>
                <span className="font-medium">
                  {formatDate(finding.verifiedAt)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <User size={14} className="text-gray-400" />
                <span className="text-gray-500">
                  {t("verification.verifiedBy")}:
                </span>
                <span className="font-medium">
                  {finding.verifiedBy ?? "\u2014"}
                </span>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Evidence */}
        {/* [OP-495] upload, download and references through the evidence routes */}
        <TabsContent value="evidence" className="mt-4">
          <EntityEvidencePanel entityType="finding" entityId={findingId} />
        </TabsContent>

        {/* History */}
        <TabsContent value="history" className="mt-4">
          {auditLog.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 py-12">
              <Activity size={28} className="text-gray-400 mb-3" />
              <p className="text-sm text-gray-500">{t("history.empty")}</p>
            </div>
          ) : (
            <div className="space-y-2">
              {auditLog.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-start gap-3 rounded-lg border border-gray-200 bg-white px-4 py-3"
                >
                  <Activity
                    size={14}
                    className="text-gray-400 mt-0.5 shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-700">
                      <span className="font-medium">
                        {entry.userName ?? tAuditLabels("systemActor")}
                      </span>{" "}
                      <span className="text-gray-500">
                        {enumLabel(tAuditLabels, "actions", entry.action)}
                      </span>
                    </p>
                    {entry.changes && (
                      <div className="mt-1 text-xs text-gray-500">
                        {Object.entries(entry.changes).map(([key, val]) => (
                          <p key={key}>
                            <span className="font-mono">{key}</span>:{" "}
                            <span className="line-through text-red-400">
                              {String(val.old ?? "\u2014")}
                            </span>
                            {" -> "}
                            <span className="text-emerald-600">
                              {String(val.new ?? "\u2014")}
                            </span>
                          </p>
                        ))}
                      </div>
                    )}
                    <p className="text-[10px] text-gray-400 mt-1">
                      {formatDate(entry.createdAt)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
