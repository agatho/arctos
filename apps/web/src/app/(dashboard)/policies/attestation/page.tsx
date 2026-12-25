"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `auditAdvanced.policyAttestationPage` now.
// [OP-474] Reads and writes /api/v1/policies/attestation/campaigns. A draft
// campaign is launched to a role (responses + notifications are created by
// the server), closed or cancelled.
// [OP-487] Training, rights recertification and access reviews, each naming
// the controls it concerns; users answer under "My attestations". Policies
// are distributed and acknowledged under /policies/distributions. Results
// export as CSV or PDF.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import {
  CalendarClock,
  CheckCheck,
  Download,
  Loader2,
  Plus,
  ShieldCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  RecordFormDialog,
  useSendJson,
  type FormFieldSpec,
} from "@/components/reporting/record-form-dialog";
import { fetchAllPages, fetchJson } from "@/lib/api-client";
import { useDateFormat } from "@/lib/format-date";
import { ATTESTATION_CAMPAIGN_TYPES, USER_ROLES } from "@grc/shared";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { useEnumLabel } from "@/lib/enum-label";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface AttestationCampaign {
  id: string;
  name: string;
  description: string | null;
  campaignType: string;
  targetGroup: string | null;
  targetUserCount: number;
  controlIds: string[];
  deadline: string;
  confirmed: number;
  total: number;
  status: "draft" | "active" | "completed" | "overdue" | "cancelled";
  storedStatus: "draft" | "active" | "completed" | "cancelled";
}

interface CampaignDetail extends AttestationCampaign {
  controls: Array<{ id: string; title: string }>;
  responses: Array<{
    id: string;
    userName: string | null;
    userEmail: string | null;
    response: "pending" | "acknowledged" | "declined" | "expired";
    comment: string | null;
    attestedAt: string | null;
  }>;
}

const API = "/api/v1/policies/attestation/campaigns";
const CAMPAIGN_TYPES = ATTESTATION_CAMPAIGN_TYPES;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function PolicyAttestationPage() {
  return (
    <ModuleGate moduleKey="dms">
      <ModuleTabNav />
      <PolicyAttestationInner />
    </ModuleGate>
  );
}

function PolicyAttestationInner() {
  const { formatDate } = useDateFormat();
  const t = useTranslations("auditAdvanced.policyAttestationPage");
  const sendJson = useSendJson();
  const ta = useTranslations("actions");
  const tr = useTranslations("roles");
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<
    { kind: "create" } | { kind: "edit"; campaign: AttestationCampaign } | null
  >(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const { data: campaigns = [], isPending: loading } = useQuery<
    AttestationCampaign[]
  >({
    queryKey: ["policies", "attestation", "campaigns"],
    queryFn: () => fetchAllPages<AttestationCampaign>(API),
  });

  // [OP-487] The controls a campaign can concern.
  const { data: controls = [] } = useQuery<
    Array<{ id: string; title: string }>
  >({
    queryKey: ["controls", "options"],
    queryFn: () =>
      fetchAllPages<{ id: string; title: string }>("/api/v1/controls"),
    enabled: dialog !== null,
  });

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: ["policies", "attestation", "campaigns"],
    });

  const setStatus = async (id: string, status: string) => {
    const problem = await sendJson(
      `${API}/${id}/status`,
      "POST",
      { status },
      t("errors.generic"),
    );
    if (problem) toast.error(problem);
    else if (status === "active") toast.success(t("launched"));
    await invalidate();
  };

  const roleLabel = (role: string) => (tr.has(role) ? tr(role) : role);

  const fields: FormFieldSpec[] = [
    { name: "name", label: t("form.name"), type: "text", required: true },
    {
      name: "description",
      label: t("form.statement"),
      type: "textarea",
      required: true,
      hint: t("form.statementHint"),
    },
    {
      name: "campaignType",
      label: t("form.type"),
      type: "select",
      required: true,
      options: CAMPAIGN_TYPES.map((v) => ({ value: v, label: t(`type.${v}`) })),
    },
    {
      name: "targetRole",
      label: t("form.targetRole"),
      type: "select",
      required: true,
      options: USER_ROLES.map((r) => ({ value: r, label: roleLabel(r) })),
    },
    {
      name: "controlIds",
      label: t("form.controls"),
      type: "multiselect",
      hint: t("form.controlsHint"),
      options: controls.map((c) => ({ value: c.id, label: c.title })),
    },
    { name: "dueDate", label: t("form.dueDate"), type: "date", required: true },
  ];

  const body = (v: Record<string, string>) => ({
    name: v.name,
    description: v.description,
    campaignType: v.campaignType,
    targetRole: v.targetRole,
    controlIds: v.controlIds ? v.controlIds.split(",") : [],
    dueDate: v.dueDate,
  });

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-sm text-muted-foreground mt-1">{t("subtitle")}</p>
          <p className="text-sm text-muted-foreground mt-1">
            {t("policiesElsewhere")}{" "}
            <Link
              href="/policies/distributions"
              className="text-primary underline-offset-2 hover:underline"
            >
              {t("policiesLink")}
            </Link>
          </p>
        </div>
        <Button onClick={() => setDialog({ kind: "create" })}>
          <Plus className="mr-2 h-4 w-4" />
          {t("createCampaign")}
        </Button>
      </div>

      {/* Campaign List */}
      {campaigns.length === 0 ? (
        <Card>
          <CardContent className="py-12">
            <div className="text-center space-y-3">
              <CheckCheck className="h-12 w-12 mx-auto text-muted-foreground" />
              <p className="text-muted-foreground">{t("empty")}</p>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {campaigns.map((campaign) => {
            const progress =
              campaign.total > 0
                ? Math.round((campaign.confirmed / campaign.total) * 100)
                : 0;
            const stored = campaign.storedStatus;

            return (
              <Card
                key={campaign.id}
                className="hover:shadow-md transition-shadow"
              >
                <CardContent className="p-6">
                  <div className="flex items-start justify-between mb-4">
                    <div className="space-y-1">
                      <h3 className="font-semibold text-lg">{campaign.name}</h3>
                      <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
                        <Badge variant="outline">
                          {t(`type.${campaign.campaignType}`)}
                        </Badge>
                        <span className="flex items-center gap-1">
                          <Users className="h-3.5 w-3.5" />
                          {campaign.targetGroup
                            ? roleLabel(campaign.targetGroup)
                            : t("targetUsers", {
                                count: campaign.targetUserCount,
                              })}
                        </span>
                        <span className="flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5" />
                          {t("deadline", {
                            date: formatDate(campaign.deadline),
                          })}
                        </span>
                        {campaign.controlIds.length > 0 && (
                          <span className="flex items-center gap-1">
                            <ShieldCheck className="h-3.5 w-3.5" />
                            {t("controlCount", {
                              count: campaign.controlIds.length,
                            })}
                          </span>
                        )}
                      </div>
                    </div>
                    <CampaignStatusBadge status={campaign.status} />
                  </div>

                  {/* Progress */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">
                        {t("progress")}
                      </span>
                      <span className="font-medium">
                        {t("confirmed", {
                          confirmed: campaign.confirmed,
                          total: campaign.total,
                          progress,
                        })}
                      </span>
                    </div>
                    <div className="w-full bg-gray-200 rounded-full h-2.5">
                      <div
                        className={`h-2.5 rounded-full transition-all ${
                          progress === 100
                            ? "bg-green-500"
                            : progress >= 50
                              ? "bg-blue-500"
                              : "bg-yellow-500"
                        }`}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    {stored !== "draft" && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDetailId(campaign.id)}
                        >
                          {t("actions.responses")}
                        </Button>
                        <ExportButton campaignId={campaign.id} format="csv" />
                        <ExportButton campaignId={campaign.id} format="pdf" />
                      </>
                    )}
                    {stored === "draft" && (
                      <>
                        <Button
                          size="sm"
                          onClick={() => setStatus(campaign.id, "active")}
                        >
                          {t("actions.launch")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setDialog({ kind: "edit", campaign })}
                        >
                          {ta("edit")}
                        </Button>
                      </>
                    )}
                    {stored === "active" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setStatus(campaign.id, "completed")}
                      >
                        {t("actions.close")}
                      </Button>
                    )}
                    {(stored === "draft" || stored === "active") && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          if (window.confirm(t("confirmCancel")))
                            void setStatus(campaign.id, "cancelled");
                        }}
                      >
                        {t("actions.cancel")}
                      </Button>
                    )}
                    {stored === "draft" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-600"
                        onClick={async () => {
                          if (!window.confirm(t("confirmDelete"))) return;
                          const problem = await sendJson(
                            `${API}/${campaign.id}`,
                            "DELETE",
                            undefined,
                            t("errors.generic"),
                          );
                          if (problem) toast.error(problem);
                          await invalidate();
                        }}
                      >
                        {ta("delete")}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <RecordFormDialog
        key={dialog?.kind === "edit" ? dialog.campaign.id : "create"}
        open={dialog !== null}
        onOpenChange={(o) => !o && setDialog(null)}
        title={
          dialog?.kind === "edit" ? t("dialogs.editTitle") : t("createCampaign")
        }
        fields={fields}
        initial={
          dialog?.kind === "edit"
            ? {
                name: dialog.campaign.name,
                description: dialog.campaign.description ?? "",
                campaignType: dialog.campaign.campaignType,
                targetRole: dialog.campaign.targetGroup ?? "",
                controlIds: dialog.campaign.controlIds.join(","),
                dueDate: dialog.campaign.deadline,
              }
            : { campaignType: "access_review" }
        }
        submitLabel={dialog?.kind === "edit" ? ta("save") : ta("create")}
        cancelLabel={ta("cancel")}
        onSubmit={async (v) => {
          const problem =
            dialog?.kind === "edit"
              ? await sendJson(
                  `${API}/${dialog.campaign.id}`,
                  "PUT",
                  body(v),
                  t("errors.generic"),
                )
              : await sendJson(API, "POST", body(v), t("errors.generic"));
          if (!problem) await invalidate();
          return problem;
        }}
      />

      {detailId && (
        <ResponsesDialog
          campaignId={detailId}
          onClose={() => setDetailId(null)}
        />
      )}
    </div>
  );
}

function ResponsesDialog({
  campaignId,
  onClose,
}: {
  campaignId: string;
  onClose: () => void;
}) {
  const t = useTranslations("auditAdvanced.policyAttestationPage");
  const { formatDate } = useDateFormat();
  const { data, isPending } = useQuery<CampaignDetail>({
    queryKey: ["policies", "attestation", "campaigns", campaignId],
    queryFn: async () =>
      (await fetchJson<{ data: CampaignDetail }>(`${API}/${campaignId}`)).data,
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{data?.name ?? t("title")}</DialogTitle>
        </DialogHeader>
        {isPending || !data ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <div className="space-y-3">
            {data.description && (
              <p className="text-sm whitespace-pre-line">{data.description}</p>
            )}
            {data.controls.length > 0 && (
              <p className="text-sm text-muted-foreground">
                {t("form.controls")}:{" "}
                {data.controls.map((c) => c.title).join(", ")}
              </p>
            )}
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="py-1">{t("columns.user")}</th>
                  <th className="py-1">{t("columns.response")}</th>
                  <th className="py-1">{t("columns.attestedAt")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {data.responses.map((r) => (
                  <tr key={r.id}>
                    <td className="py-1">{r.userName ?? r.userEmail ?? "-"}</td>
                    <td className="py-1">
                      <Badge variant="outline">
                        {t(`response.${r.response}`)}
                      </Badge>
                      {r.comment ? (
                        <span className="ml-2 text-xs text-muted-foreground">
                          {r.comment}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-1">
                      {r.attestedAt ? formatDate(r.attestedAt) : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** [OP-487] Download of the campaign results for the audit file. */
function ExportButton({
  campaignId,
  format,
}: {
  campaignId: string;
  format: "csv" | "pdf";
}) {
  const t = useTranslations("auditAdvanced.policyAttestationPage");
  const locale = useLocale();
  const lang = locale === "en" ? "en" : "de";
  return (
    <Button size="sm" variant="ghost" asChild>
      <a href={`${API}/${campaignId}/export?format=${format}&lang=${lang}`}>
        <Download className="mr-1 h-3.5 w-3.5" />
        {t(`actions.export.${format}`)}
      </a>
    </Button>
  );
}

function CampaignStatusBadge({ status }: { status: string }) {
  const t = useTranslations("auditAdvanced.policyAttestationPage");
  const label = useEnumLabel();
  switch (status) {
    case "active":
      return <Badge variant="default">{t("status.active")}</Badge>;
    case "completed":
      return (
        <Badge
          variant="default"
          className="bg-green-100 text-green-800 border-green-300"
        >
          {t("status.completed")}
        </Badge>
      );
    case "overdue":
      return <Badge variant="destructive">{t("status.overdue")}</Badge>;
    case "cancelled":
      return <Badge variant="secondary">{t("status.cancelled")}</Badge>;
    case "draft":
      return <Badge variant="outline">{t("status.draft")}</Badge>;
    default:
      return <Badge variant="outline">{label("status", status)}</Badge>;
  }
}
