"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  Loader2,
  FileText,
  User,
  Calendar,
  Activity,
  GitBranch,
  CheckCircle2,
  Send,
  RotateCcw,
  Upload,
  Download,
  File,
  Trash2,
  Search,
  Fingerprint,
  BadgeCheck,
} from "lucide-react";
import { toast } from "sonner";

import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DocumentSignaturesTab,
  type SignatureRequestEntry,
} from "@/components/documents/document-signatures-tab";
import { DocumentEntityLinksTab } from "@/components/documents/document-entity-links-tab";
import {
  DocumentApprovalSteps,
  DocumentWorkflowActions,
} from "@/components/documents/document-workflow";
import { useDateFormat } from "@/lib/format-date";
import type {
  Document,
  DocumentVersion,
  DocumentEntityLink,
  DocumentFile,
  Acknowledgment,
  DocumentStatus,
} from "@grc/shared";
import { useAuditLabels } from "@/lib/audit-labels";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DocumentDetail extends Document {
  ownerName?: string;
  reviewerName?: string;
  approverName?: string;
}

interface AckUser extends Acknowledgment {
  userName?: string;
  userEmail?: string;
}

interface AuditLogEntry {
  id: string;
  userName: string | null;
  action: string;
  changes: Record<string, { old: unknown; new: unknown }> | null;
  createdAt: string;
}

interface DocumentDetailData {
  doc: DocumentDetail | null;
  versions: DocumentVersion[];
  files: DocumentFile[];
  entityLinks: DocumentEntityLink[];
  acknowledgments: AckUser[];
  signatureRequests: SignatureRequestEntry[];
  auditLog: AuditLogEntry[];
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function statusBadgeClass(status: DocumentStatus): string {
  const map: Record<DocumentStatus, string> = {
    draft: "bg-gray-100 text-gray-700 border-gray-200",
    in_review: "bg-blue-100 text-blue-800 border-blue-200",
    approved: "bg-emerald-100 text-emerald-800 border-emerald-200",
    published: "bg-green-100 text-green-800 border-green-200",
    archived: "bg-slate-200 text-slate-600 border-slate-300",
    expired: "bg-red-100 text-red-800 border-red-200",
  };
  return map[status] ?? "bg-gray-100 text-gray-600 border-gray-200";
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------

export default function DocumentDetailPage() {
  return (
    <ModuleGate moduleKey="dms">
      <ModuleTabNav />
      <DocumentDetailInner />
    </ModuleGate>
  );
}

function DocumentDetailInner() {
  const { formatDate } = useDateFormat();
  const t = useTranslations("documents");
  const apiErrorMessage = useApiErrorMessage();
  const tSig = useTranslations("documentSignature");
  const auditLabel = useAuditLabels();
  const params = useParams();
  const router = useRouter();
  const docId = params.id as string;

  // D1: point-in-time lookup ("Which version was effective on …?")
  const [pitDate, setPitDate] = useState("");
  const [pitResult, setPitResult] = useState<DocumentVersion | null>(null);
  const [pitNotFound, setPitNotFound] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The seven requests were always made
  // together, hence one query with an object as its result. Non-ok
  // responses leave the respective part empty, as before.
  const {
    data,
    isPending: loading,
    refetch,
  } = useQuery<DocumentDetailData>({
    queryKey: ["documents", "detail", docId],
    queryFn: async () => {
      const [docRes, versionsRes, filesRes, linksRes, acksRes, sigRes, logRes] =
        await Promise.all([
          fetch(`/api/v1/documents/${docId}`),
          fetch(`/api/v1/documents/${docId}/versions`),
          fetch(`/api/v1/documents/${docId}/files`),
          fetch(`/api/v1/documents/${docId}/entity-links`),
          fetch(`/api/v1/documents/${docId}/acknowledgments`),
          fetch(`/api/v1/documents/${docId}/signature-requests`),
          fetch(
            `/api/v1/audit-log?entityType=document&entityId=${docId}&limit=50`,
          ),
        ]);
      const result: DocumentDetailData = {
        doc: null,
        versions: [],
        files: [],
        entityLinks: [],
        acknowledgments: [],
        signatureRequests: [],
        auditLog: [],
      };
      if (docRes.ok) {
        const json = await docRes.json();
        result.doc = json.data ?? null;
      }
      if (versionsRes.ok) {
        const json = await versionsRes.json();
        result.versions = json.data ?? [];
      }
      if (filesRes.ok) {
        const json = await filesRes.json();
        result.files = json.data ?? [];
      }
      if (linksRes.ok) {
        const json = await linksRes.json();
        result.entityLinks = json.data ?? [];
      }
      if (acksRes.ok) {
        const json = await acksRes.json();
        result.acknowledgments = json.data ?? [];
      }
      if (sigRes.ok) {
        const json = await sigRes.json();
        result.signatureRequests = json.data ?? [];
      }
      if (logRes.ok) {
        const json = await logRes.json();
        result.auditLog = json.data ?? [];
      }
      return result;
    },
  });

  const doc = data?.doc ?? null;
  const versions = data?.versions ?? [];
  const files = data?.files ?? [];
  const entityLinks = data?.entityLinks ?? [];
  const acknowledgments = data?.acknowledgments ?? [];
  const signatureRequests = data?.signatureRequests ?? [];
  const auditLog = data?.auditLog ?? [];

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleSendReminder = async () => {
    try {
      const res = await fetch(`/api/v1/documents/${docId}/send-reminder`, {
        method: "POST",
      });
      if (!res.ok) throw new Error("Failed");
      toast.success(t("acknowledgments.reminderSent"));
    } catch {
      toast.error(t("acknowledgments.reminderError"));
    }
  };

  const handleRestore = async (versionId: string) => {
    try {
      const res = await fetch(
        `/api/v1/documents/${docId}/versions/${versionId}/restore`,
        { method: "POST" },
      );
      if (!res.ok) throw new Error("Failed");
      toast.success(t("versions.restoreSuccess"));
      void fetchData();
    } catch {
      toast.error(t("versions.restoreError"));
    }
  };

  const handlePointInTime = async () => {
    if (!pitDate) return;
    setPitResult(null);
    setPitNotFound(false);
    try {
      const res = await fetch(
        `/api/v1/documents/${docId}/versions/at?date=${encodeURIComponent(pitDate)}`,
      );
      if (res.ok) {
        const json = await res.json();
        setPitResult(json.data ?? null);
        setPitNotFound(!json.data);
      } else {
        setPitNotFound(true);
      }
    } catch {
      setPitNotFound(true);
    }
  };

  const handleDeleteFile = async (fileId: string) => {
    try {
      const res = await fetch(`/api/v1/documents/${docId}/files/${fileId}`, {
        method: "DELETE",
      });
      if (!res.ok) throw new Error("Failed");
      toast.success(t("files.deleteSuccess"));
      void fetchData();
    } catch {
      toast.error(t("files.deleteError"));
    }
  };

  const versionLabelOf = (v: DocumentVersion) =>
    v.versionLabel ?? String(v.versionNumber);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (!doc) {
    return (
      <div className="space-y-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push("/documents")}
        >
          <ArrowLeft size={16} />
          {t("backToList")}
        </Button>
        <div className="flex flex-col items-center justify-center py-12">
          <FileText size={32} className="text-gray-400 mb-3" />
          <p className="text-sm text-gray-500">{t("notFound")}</p>
        </div>
      </div>
    );
  }

  // W21-DMS-MULTISIGN-01: "Signed" header badge when a completed
  // signature request exists for the current version.
  const currentVersionRow = versions.find((v) => v.isCurrent);
  const isSignedCurrentVersion = signatureRequests.some(
    (r) => r.status === "completed" && r.versionId === currentVersionRow?.id,
  );

  const ackPct =
    acknowledgments.length > 0
      ? Math.round(
          (acknowledgments.filter((a) => a.acknowledgedAt).length /
            acknowledgments.length) *
            100,
        )
      : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push("/documents")}
        >
          <ArrowLeft size={16} />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold text-gray-900">{doc.title}</h1>
          <div className="flex items-center gap-2 mt-1">
            <Badge variant="outline" className={statusBadgeClass(doc.status)}>
              {t(`status.${doc.status}`)}
            </Badge>
            <span className="text-xs font-mono text-gray-500">
              v
              {versions.find((v) => v.isCurrent)?.versionLabel ??
                doc.currentVersion}
            </span>
            {isSignedCurrentVersion && (
              <Badge
                variant="outline"
                className="bg-emerald-100 text-emerald-800 border-emerald-200"
              >
                <BadgeCheck size={12} className="mr-1" />
                {tSig("signedBadge")}
              </Badge>
            )}
            {doc.tags.length > 0 &&
              doc.tags.map((tag) => (
                <Badge key={tag} variant="secondary" className="text-[10px]">
                  {tag}
                </Badge>
              ))}
          </div>
        </div>
        {/* [OP-514] Edit and lifecycle actions, gated by the routes' roles. */}
        <DocumentWorkflowActions doc={doc} onChanged={() => void fetchData()} />
      </div>

      {/* Tabs */}
      <Tabs defaultValue="content">
        <TabsList>
          <TabsTrigger value="content">{t("tabs.content")}</TabsTrigger>
          <TabsTrigger value="versions">{t("tabs.versions")}</TabsTrigger>
          <TabsTrigger value="entityLinks">{t("tabs.entityLinks")}</TabsTrigger>
          <TabsTrigger value="signatures">
            {tSig("tabTitle")}
            {signatureRequests.some((r) => r.status === "pending") && (
              <span className="ml-1.5 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                {signatureRequests.filter((r) => r.status === "pending").length}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="acknowledgments">
            {t("tabs.acknowledgments")}
            {doc.requiresAcknowledgment && (
              <span className="ml-1.5 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                {ackPct}%
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="history">{t("tabs.history")}</TabsTrigger>
        </TabsList>

        {/* Content */}
        <TabsContent value="content" className="mt-4">
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
            <Card className="lg:col-span-3">
              <CardContent className="py-6">
                {doc.content ? (
                  <div className="prose prose-sm max-w-none text-gray-700 whitespace-pre-wrap">
                    {doc.content}
                  </div>
                ) : (
                  <p className="text-sm text-gray-400 text-center py-8">
                    {t("content.empty")}
                  </p>
                )}

                {/* D4: Files list (multi-file attachments) */}
                <div className="mt-6 pt-4 border-t">
                  <p className="text-xs font-medium text-gray-500 uppercase mb-2">
                    {t("files.title")}
                  </p>
                  {files.length === 0 ? (
                    <p className="text-xs text-gray-400">{t("files.empty")}</p>
                  ) : (
                    <div className="space-y-2">
                      {files.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between rounded-lg bg-gray-50 p-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <File
                              size={20}
                              className="text-blue-500 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="text-sm font-medium truncate">
                                {f.fileName}
                              </p>
                              <p className="text-xs text-gray-500">
                                {f.mimeType} &middot;{" "}
                                {((f.fileSize ?? 0) / 1024).toFixed(0)} KB
                              </p>
                              {f.sha256 && (
                                <p
                                  className="text-[10px] font-mono text-gray-400 truncate"
                                  title={`${t("files.sha256")}: ${f.sha256}`}
                                >
                                  <Fingerprint
                                    size={10}
                                    className="inline mr-1"
                                  />
                                  {t("files.sha256")}: {f.sha256.slice(0, 16)}…
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <a
                              href={`/api/v1/documents/${docId}/files/${f.id}/download`}
                              className="inline-flex items-center gap-1 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                            >
                              <Download size={14} />
                              {t("download")}
                            </a>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteFile(f.id)}
                              title={t("files.delete")}
                            >
                              <Trash2 size={14} className="text-red-500" />
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mt-3">
                    <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-gray-200 bg-gray-50/50 py-4 hover:border-primary/50 hover:bg-gray-50 transition-colors">
                      <Upload size={20} className="text-gray-400" />
                      <span className="text-xs text-gray-500">
                        {t("dragOrClick")}
                      </span>
                      <input
                        type="file"
                        className="hidden"
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.md,.png,.jpg,.jpeg,.svg,.json,.xml"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const fd = new FormData();
                          fd.append("file", file);
                          const res = await fetch(
                            `/api/v1/documents/${docId}/upload`,
                            {
                              method: "POST",
                              body: fd,
                            },
                          );
                          if (res.ok) {
                            toast.success(t("uploadSuccess"));
                            fetchData();
                          } else {
                            toast.error(
                              apiErrorMessage(
                                await apiErrorFromResponse(res),
                                t("uploadFailed"),
                              ),
                            );
                          }
                          e.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                </div>
              </CardContent>
            </Card>
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-sm">{t("metadata")}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex items-center gap-2">
                    <User size={14} className="text-gray-400" />
                    <span className="text-gray-500">{t("form.owner")}:</span>
                    <span className="font-medium">
                      {doc.ownerName ?? "\u2014"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <User size={14} className="text-gray-400" />
                    <span className="text-gray-500">{t("form.reviewer")}:</span>
                    <span className="font-medium">
                      {doc.reviewerName ?? "\u2014"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <User size={14} className="text-gray-400" />
                    <span className="text-gray-500">{t("form.approver")}:</span>
                    <span className="font-medium">
                      {doc.approverName ?? "\u2014"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Calendar size={14} className="text-gray-400" />
                    <span className="text-gray-500">
                      {t("form.publishedAt")}:
                    </span>
                    <span className="font-medium">
                      {formatDate(doc.publishedAt)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Calendar size={14} className="text-gray-400" />
                    <span className="text-gray-500">
                      {t("form.expiresAt")}:
                    </span>
                    <span className="font-medium">
                      {formatDate(doc.expiresAt)}
                    </span>
                  </div>
                  {/* [OP-514] Review date, editable in the edit dialog. */}
                  <div className="flex items-center gap-2">
                    <Calendar size={14} className="text-gray-400" />
                    <span className="text-gray-500">
                      {t("form.reviewDate")}:
                    </span>
                    <span className="font-medium">
                      {formatDate(doc.reviewDate)}
                    </span>
                  </div>
                </CardContent>
              </Card>
              {/* [OP-514] Review/approval chain of the current version. */}
              <DocumentApprovalSteps
                doc={doc}
                onChanged={() => void fetchData()}
              />
            </div>
          </div>
        </TabsContent>

        {/* Versions */}
        <TabsContent value="versions" className="mt-4 space-y-4">
          {/* D1: Point-in-time lookup */}
          <Card>
            <CardContent className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Search size={14} className="text-gray-400" />
                <span className="text-sm text-gray-700">
                  {t("versions.pointInTime.title")}
                </span>
                <input
                  type="date"
                  value={pitDate}
                  onChange={(e) => setPitDate(e.target.value)}
                  className="rounded-md border border-gray-200 px-2 py-1 text-sm"
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!pitDate}
                  onClick={handlePointInTime}
                >
                  {t("versions.pointInTime.lookup")}
                </Button>
                {pitResult && (
                  <Badge className="bg-blue-600 text-white">
                    v{versionLabelOf(pitResult)}
                  </Badge>
                )}
                {pitNotFound && (
                  <span className="text-xs text-gray-500">
                    {t("versions.pointInTime.none")}
                  </span>
                )}
              </div>
            </CardContent>
          </Card>

          {versions.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 py-12">
              <GitBranch size={28} className="text-gray-400 mb-3" />
              <p className="text-sm text-gray-500">{t("versions.empty")}</p>
            </div>
          ) : (
            <div className="relative">
              <div className="absolute left-4 top-0 bottom-0 w-0.5 bg-gray-200" />
              <div className="space-y-4">
                {versions.map((v) => (
                  <div key={v.id} className="relative pl-10">
                    <div
                      className={`absolute left-2.5 top-3 h-3 w-3 rounded-full border-2 ${
                        v.isCurrent
                          ? "bg-blue-500 border-blue-500"
                          : "bg-white border-gray-300"
                      }`}
                    />
                    <Card
                      className={
                        v.isCurrent
                          ? "border-blue-300"
                          : pitResult?.id === v.id
                            ? "border-amber-300"
                            : ""
                      }
                    >
                      <CardContent className="py-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-medium text-gray-900">
                              v{versionLabelOf(v)}
                            </span>
                            {v.isCurrent && (
                              <Badge className="bg-blue-600 text-white text-[10px]">
                                {t("versions.current")}
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-gray-500">
                              {formatDate(v.createdAt)}
                            </span>
                            {!v.isCurrent && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => handleRestore(v.id)}
                              >
                                <RotateCcw size={12} />
                                {t("versions.restore")}
                              </Button>
                            )}
                          </div>
                        </div>
                        {/* D1: effective-dating window */}
                        <p className="text-xs text-gray-500 mt-1">
                          {t("versions.validity", {
                            from: v.validFrom
                              ? formatDate(v.validFrom)
                              : formatDate(v.createdAt),
                            until: v.validUntil
                              ? formatDate(v.validUntil)
                              : t("versions.openEnded"),
                          })}
                        </p>
                        {v.changeSummary && (
                          <p className="text-xs text-gray-600 mt-1">
                            {v.changeSummary}
                          </p>
                        )}
                      </CardContent>
                    </Card>
                  </div>
                ))}
              </div>
            </div>
          )}
        </TabsContent>

        {/* Entity Links */}
        <TabsContent value="entityLinks" className="mt-4">
          {/* [OP-523] Linking and unlinking for the roles the route admits;
              an auditor is offered audit records only. */}
          <DocumentEntityLinksTab
            docId={docId}
            links={entityLinks}
            emptyText={t("entityLinks.empty")}
            onChanged={() => void fetchData()}
          />
        </TabsContent>

        {/* Signatures (W21-DMS-MULTISIGN-01) */}
        <TabsContent value="signatures" className="mt-4">
          <DocumentSignaturesTab
            docId={docId}
            requests={signatureRequests}
            onChanged={() => void fetchData()}
          />
        </TabsContent>

        {/* Acknowledgments */}
        <TabsContent value="acknowledgments" className="mt-4 space-y-4">
          {doc.requiresAcknowledgment && (
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-32 h-2 rounded-full bg-gray-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${ackPct >= 80 ? "bg-emerald-500" : ackPct >= 50 ? "bg-yellow-500" : "bg-red-500"}`}
                    style={{ width: `${ackPct}%` }}
                  />
                </div>
                <span className="text-sm font-medium text-gray-700">
                  {ackPct}% {t("acknowledgments.complete")}
                </span>
              </div>
              <Button variant="outline" size="sm" onClick={handleSendReminder}>
                <Send size={14} />
                {t("acknowledgments.sendReminder")}
              </Button>
            </div>
          )}

          {acknowledgments.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 py-12">
              <CheckCircle2 size={28} className="text-gray-400 mb-3" />
              <p className="text-sm text-gray-500">
                {t("acknowledgments.empty")}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 text-left text-xs font-medium text-gray-500 uppercase">
                    <th className="pb-2 pr-4">{t("acknowledgments.user")}</th>
                    <th className="pb-2 pr-4">
                      {t("acknowledgments.version")}
                    </th>
                    <th className="pb-2 pr-4">{t("acknowledgments.date")}</th>
                    <th className="pb-2">{t("acknowledgments.statusLabel")}</th>
                  </tr>
                </thead>
                <tbody>
                  {acknowledgments.map((ack) => (
                    <tr
                      key={ack.id}
                      className="border-b border-gray-100 last:border-0"
                    >
                      <td className="py-2 pr-4 text-gray-900">
                        {ack.userName ??
                          ack.userEmail ??
                          ack.userId.slice(0, 8)}
                      </td>
                      <td className="py-2 pr-4 font-mono text-gray-600">
                        v{ack.versionAcknowledged}
                      </td>
                      <td className="py-2 pr-4 text-gray-600">
                        {formatDate(ack.acknowledgedAt)}
                      </td>
                      <td className="py-2">
                        {ack.acknowledgedAt ? (
                          <Badge
                            variant="outline"
                            className="bg-emerald-100 text-emerald-800 border-emerald-200"
                          >
                            {t("acknowledgments.acknowledged")}
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="bg-yellow-100 text-yellow-800 border-yellow-200"
                          >
                            {t("acknowledgments.pending")}
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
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
                        {entry.userName ?? t("systemUser")}
                      </span>{" "}
                      <span className="text-gray-500">
                        {auditLabel.action(entry.action)}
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
