"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useParams, useRouter } from "next/navigation";
import {
  Loader2,
  ArrowLeft,
  CheckCircle,
  Send,
  XCircle,
  Ban,
  RotateCcw,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Dsr, DsrActivity } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";
import { enumLabel } from "@/lib/enum-label";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

// [OP-516] The verify, process, respond and close routes admit these roles.
// [OP-523] So does /transition, which rejects and reopens a request.
const DSR_MANAGE_ROLES = ["admin", "dpo"] as const;

export default function DsrDetailPage() {
  return (
    <ModuleGate moduleKey="dpms">
      <ModuleTabNav />
      <DsrDetailInner />
    </ModuleGate>
  );
}

interface DsrDetailData extends Dsr {
  activities: DsrActivity[];
  handlerName?: string;
}

function DsrDetailInner() {
  const { formatDate } = useDateFormat();
  const t = useTranslations("dpms");
  const tReject = useTranslations("dpmsAdvanced.dsrRejection");
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const apiErrorMessage = useApiErrorMessage();
  const canManage = useHasOrgRole(DSR_MANAGE_ROLES);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const [subjectNotified, setSubjectNotified] = useState(false);
  const [rejectError, setRejectError] = useState<string | null>(null);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields `null` as before
  // (the page then shows "not found").
  const {
    data = null,
    isPending: loading,
    refetch,
  } = useQuery<DsrDetailData | null>({
    queryKey: ["dpms", "dsr", id],
    queryFn: async () => {
      const res = await fetch(`/api/v1/dpms/dsr/${id}`);
      if (!res.ok) return null;
      const json = await res.json();
      return (json.data ?? null) as DsrDetailData | null;
    },
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  // [OP-516] Every step of the request has its own route, which performs
  // the status change: verify (received -> verified), process (verified ->
  // processing), respond (processing -> response_sent), close
  // (response_sent/rejected -> closed). A refusal is shown, not swallowed.
  const performAction = async (
    endpoint: "verify" | "process" | "respond" | "close",
  ) => {
    setActing(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/dpms/dsr/${id}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        await fetchData();
      } else {
        setActionError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("dsr.actionFailed"),
          ),
        );
      }
    } finally {
      setActing(false);
    }
  };

  // [OP-523] Rejecting (Art. 12(4) GDPR: reason plus the recorded notice to
  // the data subject) and reopening go through /transition.
  const transition = async (body: Record<string, unknown>) => {
    const res = await fetch(`/api/v1/dpms/dsr/${id}/transition`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      await fetchData();
      return null;
    }
    return apiErrorMessage(
      await apiErrorFromResponse(res),
      t("dsr.actionFailed"),
    );
  };

  const reject = async () => {
    setActing(true);
    setRejectError(null);
    try {
      const failure = await transition({
        targetStatus: "rejected",
        rejectionReason: rejectionReason.trim(),
        subjectNotified,
      });
      if (failure) {
        setRejectError(failure);
      } else {
        setRejectOpen(false);
      }
    } finally {
      setActing(false);
    }
  };

  const reopen = async () => {
    setActing(true);
    setActionError(null);
    try {
      setActionError(await transition({ targetStatus: "received" }));
    } finally {
      setActing(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (!data) {
    return (
      <p className="text-center text-gray-500 py-8">{t("dsr.notFound")}</p>
    );
  }

  const deadline = new Date(data.deadline);
  const receivedAt = new Date(data.receivedAt);
  const now = new Date();
  const totalDays = 30;
  const elapsedDays = Math.max(
    0,
    Math.floor((now.getTime() - receivedAt.getTime()) / (1000 * 60 * 60 * 24)),
  );
  const daysRemaining = Math.max(
    0,
    Math.ceil((deadline.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)),
  );
  const progress = Math.min(100, Math.round((elapsedDays / totalDays) * 100));

  let slaColor = "bg-green-500";
  let slaTextColor = "text-green-700";
  if (daysRemaining <= 5) {
    slaColor = "bg-red-500";
    slaTextColor = "text-red-700";
  } else if (daysRemaining <= 15) {
    slaColor = "bg-yellow-500";
    slaTextColor = "text-yellow-700";
  }

  const isClosed = data.status === "closed" || data.status === "rejected";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push("/dpms/dsr")}
        >
          <ArrowLeft size={16} />
        </Button>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {enumLabel(t, "dsr.requestType", data.requestType)} -{" "}
            {data.subjectName}
          </h1>
          <div className="flex items-center gap-2 mt-1">
            <Badge variant="outline">
              {enumLabel(t, "dsr.status", data.status)}
            </Badge>
            <span className="text-sm text-gray-500">
              {t("dsr.deadline")}: {formatDate(deadline)}
            </span>
          </div>
        </div>
      </div>

      {/* SLA Timer */}
      {!isClosed && (
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <h2 className="text-sm font-semibold text-gray-700 mb-3">
            {t("dsr.slaTimer")}
          </h2>
          <div className="w-full bg-gray-200 rounded-full h-4 mb-2">
            <div
              className={`h-4 rounded-full transition-all ${slaColor}`}
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-gray-500">
              {t("dsr.day")} {elapsedDays} {t("dsr.of")} {totalDays}
            </span>
            <span className={`font-medium ${slaTextColor}`}>
              {daysRemaining} {t("dsr.daysRemaining")}
            </span>
          </div>
        </div>
      )}

      {/* Detail Fields */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-4">
          <h2 className="font-semibold text-gray-900">{t("dsr.overview")}</h2>
          <FieldRow
            label={t("dsr.type")}
            value={enumLabel(t, "dsr.requestType", data.requestType)}
          />
          <FieldRow label={t("dsr.subject")} value={data.subjectName ?? "-"} />
          <FieldRow label={t("dsr.email")} value={data.subjectEmail ?? "-"} />
          <FieldRow label={t("dsr.received")} value={formatDate(receivedAt)} />
          <FieldRow
            label={t("dsr.verified")}
            value={data.verifiedAt ? formatDate(data.verifiedAt) : "-"}
          />
          <FieldRow
            label={t("dsr.handler")}
            value={(data as DsrDetailData).handlerName ?? "-"}
          />
          {data.notes && <FieldRow label={t("dsr.notes")} value={data.notes} />}
          {data.rejectionReason && (
            <FieldRow
              label={tReject("reasonShown")}
              value={data.rejectionReason}
            />
          )}
          {data.rejectionNotifiedAt && (
            <FieldRow
              label={tReject("notifiedShown")}
              value={formatDate(data.rejectionNotifiedAt)}
            />
          )}
        </div>

        {/* Actions */}
        <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-3">
          <h2 className="font-semibold text-gray-900">{t("dsr.actions")}</h2>
          {actionError && (
            <p role="alert" className="text-sm text-red-700">
              {actionError}
            </p>
          )}
          {canManage && data.status === "received" && (
            <Button
              size="sm"
              onClick={() => performAction("verify")}
              disabled={acting}
              className="w-full"
            >
              <CheckCircle size={14} className="mr-1" />
              {t("dsr.verifyIdentity")}
            </Button>
          )}
          {canManage && data.status === "received" && (
            <Button
              size="sm"
              onClick={() => {
                setRejectionReason("");
                setSubjectNotified(false);
                setRejectError(null);
                setRejectOpen(true);
              }}
              disabled={acting}
              className="w-full"
              variant="outline"
            >
              <Ban size={14} className="mr-1" />
              {tReject("reject")}
            </Button>
          )}
          {canManage && data.status === "rejected" && (
            <Button
              size="sm"
              onClick={() => void reopen()}
              disabled={acting}
              className="w-full"
              variant="outline"
            >
              <RotateCcw size={14} className="mr-1" />
              {tReject("reopen")}
            </Button>
          )}
          {canManage && data.status === "verified" && (
            <Button
              size="sm"
              onClick={() => performAction("process")}
              disabled={acting}
              className="w-full"
            >
              {t("dsr.startProcessing")}
            </Button>
          )}
          {canManage && data.status === "processing" && (
            <Button
              size="sm"
              onClick={() => performAction("respond")}
              disabled={acting}
              className="w-full"
            >
              <Send size={14} className="mr-1" />
              {t("dsr.sendResponse")}
            </Button>
          )}
          {canManage &&
            (data.status === "response_sent" || data.status === "rejected") && (
              <Button
                size="sm"
                onClick={() => performAction("close")}
                disabled={acting}
                className="w-full"
                variant="outline"
              >
                <XCircle size={14} className="mr-1" />
                {t("dsr.close")}
              </Button>
            )}
        </div>
      </div>

      {canManage && rejectOpen && (
        <Dialog open onOpenChange={(o) => !o && setRejectOpen(false)}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>{tReject("title")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              <p className="text-sm text-gray-600">{tReject("legalHint")}</p>
              <label className="block text-sm font-medium text-gray-700">
                {tReject("reasonLabel")}
                <Textarea
                  className="mt-1"
                  rows={4}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                />
              </label>
              <label className="flex items-start gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={subjectNotified}
                  onChange={(e) => setSubjectNotified(e.target.checked)}
                />
                {tReject("noticeLabel")}
              </label>
              {rejectError && (
                <p role="alert" className="text-sm text-red-700">
                  {rejectError}
                </p>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setRejectOpen(false)}>
                {tReject("cancel")}
              </Button>
              <Button
                onClick={() => void reject()}
                disabled={
                  acting || rejectionReason.trim() === "" || !subjectNotified
                }
              >
                {tReject("confirm")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Activity Log */}
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <h2 className="font-semibold text-gray-900 mb-4">
          {t("dsr.activityLog")}
        </h2>
        {data.activities.length === 0 ? (
          <p className="text-sm text-gray-400">{t("dsr.noActivity")}</p>
        ) : (
          <div className="space-y-3">
            {data.activities.map((activity) => (
              <div key={activity.id} className="flex items-start gap-3 text-sm">
                <span className="text-xs text-gray-400 shrink-0 mt-0.5 w-20">
                  {formatDate(activity.timestamp)}
                </span>
                <div>
                  <Badge variant="outline" className="text-[10px] mr-2">
                    {enumLabel(t, "dsr.activityType", activity.activityType)}
                  </Badge>
                  <span className="text-gray-700">{activity.details}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function FieldRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-gray-500">{label}</dt>
      <dd className="text-sm text-gray-900 mt-0.5">{value}</dd>
    </div>
  );
}
