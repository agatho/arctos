"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useParams, useRouter } from "next/navigation";
import { Loader2, ArrowLeft, AlertTriangle, Pencil, Send } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  BREACH_STATUS_TRANSITIONS,
  breachClosureNeedsReason,
  type DataBreach,
  type DataBreachNotification,
} from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";
import { useEnumLabel, enumLabel } from "@/lib/enum-label";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import {
  StatusTransitionActions,
  type TransitionAction,
} from "@/components/dpms/status-transition-actions";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

// [OP-516] PUT /breaches/:id, /transition and /dpa-notify admit these roles.
const BREACH_MANAGE_ROLES = ["admin", "dpo"] as const;

// [OP-516] Statuses in which /dpa-notify may record a DPA notification:
// the move assessing -> notifying_dpa of BREACH_STATUS_TRANSITIONS, or a
// further notification while the breach is already notifying the DPA.
const DPA_NOTIFY_STATUSES = new Set(["assessing", "notifying_dpa"]);

const SEVERITY_COLORS: Record<string, string> = {
  low: "bg-green-100 text-green-900",
  medium: "bg-yellow-100 text-yellow-900",
  high: "bg-orange-100 text-orange-900",
  critical: "bg-red-100 text-red-900",
};

export default function BreachDetailPage() {
  return (
    <ModuleGate moduleKey="dpms">
      <ModuleTabNav />
      <BreachDetailInner />
    </ModuleGate>
  );
}

interface BreachDetailData extends DataBreach {
  notifications: DataBreachNotification[];
  assigneeName?: string;
}

function BreachDetailInner() {
  const { formatDateTime } = useDateFormat();
  const t = useTranslations("dpms");
  const tClosure = useTranslations("dpmsAdvanced.breachClosure");
  const label = useEnumLabel();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const apiErrorMessage = useApiErrorMessage();
  const canManage = useHasOrgRole(BREACH_MANAGE_ROLES);
  const [activeTab, setActiveTab] = useState<
    "overview" | "assessment" | "measures" | "notifications" | "lessons"
  >("overview");

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields `null` as before
  // (the page then shows "not found").
  const {
    data = null,
    isPending: loading,
    refetch,
  } = useQuery<BreachDetailData | null>({
    queryKey: ["dpms", "breaches", id],
    queryFn: async () => {
      const res = await fetch(`/api/v1/dpms/breaches/${id}`);
      if (!res.ok) return null;
      const json = await res.json();
      return (json.data ?? null) as BreachDetailData | null;
    },
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleDpaNotify = async () => {
    setActing(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/dpms/breaches/${id}/dpa-notify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recipientType: "dpa" }),
      });
      if (res.ok) {
        await fetchData();
      } else {
        // [OP-516] A refusal (e.g. the status does not allow the move) is
        // shown in the reader's language instead of being swallowed.
        setActionError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("breaches.actionFailed"),
          ),
        );
      }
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
      <p className="text-center text-gray-500 py-8">{t("breaches.notFound")}</p>
    );
  }

  const detectedAt = new Date(data.detectedAt);
  const deadline72h = new Date(detectedAt.getTime() + 72 * 60 * 60 * 1000);
  const now = new Date();
  const msRemaining = Math.max(0, deadline72h.getTime() - now.getTime());
  const hoursRemaining = Math.floor(msRemaining / (1000 * 60 * 60));
  const minutesRemaining = Math.floor(
    (msRemaining % (1000 * 60 * 60)) / (1000 * 60),
  );
  const progress72h = Math.min(
    100,
    Math.round(
      ((72 * 60 * 60 * 1000 - msRemaining) / (72 * 60 * 60 * 1000)) * 100,
    ),
  );
  const isOverdue = msRemaining === 0;
  const isClosed = data.status === "closed";
  // [OP-516] The next statuses come from BREACH_STATUS_TRANSITIONS and go
  // through POST /breaches/:id/transition, which also checks the gates
  // (G9-G12). Closing used to be the only action, and it needs the status
  // "remediation", which nothing in the page could reach.
  const nextStatuses = BREACH_STATUS_TRANSITIONS[data.status] ?? [];

  const tabs = [
    "overview",
    "assessment",
    "measures",
    "notifications",
    "lessons",
  ] as const;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push("/dpms/breaches")}
          >
            <ArrowLeft size={16} />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{data.title}</h1>
            <div className="flex items-center gap-2 mt-1">
              <Badge
                variant="outline"
                className={SEVERITY_COLORS[data.severity] ?? ""}
              >
                {label("severity", data.severity)}
              </Badge>
              <Badge variant="outline">
                {enumLabel(t, "breaches.status", data.status)}
              </Badge>
            </div>
          </div>
        </div>
      </div>

      {/* 72h Countdown */}
      {!isClosed && !data.dpaNotifiedAt && (
        <div
          className={`rounded-lg border-2 p-6 ${isOverdue ? "border-red-300 bg-red-50" : "border-orange-300 bg-orange-50"}`}
        >
          <div className="flex items-center gap-2 mb-3">
            <AlertTriangle
              className={`h-5 w-5 ${isOverdue ? "text-red-600" : "text-orange-600"}`}
            />
            <span
              className={`font-semibold ${isOverdue ? "text-red-800" : "text-orange-800"}`}
            >
              {t("breaches.countdown")} {t("breaches.countdownLegalRef")}
            </span>
          </div>
          <div className="w-full bg-gray-200 rounded-full h-4 mb-3">
            <div
              className={`h-4 rounded-full transition-all ${isOverdue ? "bg-red-500" : progress72h > 75 ? "bg-orange-500" : "bg-yellow-500"}`}
              style={{ width: `${progress72h}%` }}
            />
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-gray-600">
              {t("breaches.detected")}: {formatDateTime(detectedAt)}
            </span>
            <span
              className={`font-bold ${isOverdue ? "text-red-700" : "text-orange-700"}`}
            >
              {isOverdue
                ? t("breaches.expired")
                : `${hoursRemaining}h ${minutesRemaining}m ${t("breaches.remaining")}`}
            </span>
          </div>
          <div className="flex gap-3 mt-4">
            {canManage && DPA_NOTIFY_STATUSES.has(data.status) && (
              <Button size="sm" onClick={handleDpaNotify} disabled={acting}>
                <Send size={14} className="mr-1" />
                {t("breaches.dpaNotification")}
              </Button>
            )}
          </div>
        </div>
      )}

      {data.dpaNotifiedAt && !isClosed && (
        <div className="rounded-lg border border-green-200 bg-green-50 p-4">
          <span className="text-sm text-green-700 font-medium">
            {t("breaches.dpaNotified")} - {formatDateTime(data.dpaNotifiedAt)}
          </span>
        </div>
      )}

      {canManage && !isClosed && (
        <div className="rounded-lg border border-gray-200 bg-white p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-gray-700">
              {t("breaches.workflow")}
            </h2>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setEditOpen(true)}
            >
              <Pencil size={14} className="mr-1" />
              {t("breaches.edit.button")}
            </Button>
          </div>
          <StatusTransitionActions
            endpoint={`/api/v1/dpms/breaches/${id}/transition`}
            actions={nextStatuses.map((target): TransitionAction => ({
              target,
              label:
                target === "closed"
                  ? t("breaches.closeBreach")
                  : t(`transitions.breach.${target}`),
              variant: target === "closed" ? "default" : "outline",
              // [OP-523] Closing straight from the assessment needs the
              // written reasoning (Art. 33(5) GDPR).
              ...(breachClosureNeedsReason(data.status, target)
                ? {
                    reasonPrompt: {
                      field: "closureReason",
                      label: tClosure("reasonLabel"),
                      confirm: tClosure("confirm"),
                      cancel: tClosure("cancel"),
                    },
                  }
                : {}),
            }))}
            onDone={fetchData}
          />
          {actionError && (
            <p role="alert" className="text-sm text-red-700">
              {actionError}
            </p>
          )}
        </div>
      )}

      {canManage && editOpen && (
        <BreachEditDialog
          breach={data}
          onClose={() => setEditOpen(false)}
          onSaved={async () => {
            setEditOpen(false);
            await fetchData();
          }}
        />
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-gray-200 overflow-x-auto">
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
              activeTab === tab
                ? "border-blue-600 text-blue-600"
                : "border-transparent text-gray-500 hover:text-gray-700"
            }`}
          >
            {t(`breaches.tabs.${tab}`)}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        {activeTab === "overview" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <FieldRow
                label={t("breaches.description")}
                value={data.description ?? "-"}
              />
              <FieldRow
                label={t("breaches.personalDataAffected")}
                value={
                  data.isDpaNotificationRequired ? t("ropa.yes") : t("ropa.no")
                }
              />
              <FieldRow
                label={t("breaches.dataCategoriesAffected")}
                value={data.dataCategoriesAffected?.join(", ") ?? "-"}
              />
              <FieldRow
                label={t("breaches.estimatedRecords")}
                value={data.estimatedRecordsAffected?.toString() ?? "-"}
              />
            </div>
            <div className="space-y-4">
              <FieldRow
                label={t("breaches.affectedCountries")}
                value={data.affectedCountries?.join(", ") ?? "-"}
              />
              <FieldRow
                label={t("breaches.assignee")}
                value={data.assigneeName ?? "-"}
              />
              <FieldRow
                label={t("breaches.detected")}
                value={formatDateTime(detectedAt)}
              />
              {data.closureReason && (
                <FieldRow
                  label={tClosure("reasonShown")}
                  value={data.closureReason}
                />
              )}
            </div>
          </div>
        )}

        {activeTab === "assessment" && (
          <div className="space-y-4">
            <FieldRow
              label={t("breaches.severity")}
              value={label("severity", data.severity)}
            />
            <FieldRow
              label={t("breaches.dpaRequired")}
              value={
                data.isDpaNotificationRequired ? t("ropa.yes") : t("ropa.no")
              }
            />
            <FieldRow
              label={t("breaches.individualsRequired")}
              value={
                data.isIndividualNotificationRequired
                  ? t("ropa.yes")
                  : t("ropa.no")
              }
            />
          </div>
        )}

        {activeTab === "measures" && (
          <div className="space-y-4">
            <FieldRow
              label={t("breaches.containment")}
              value={data.containmentMeasures ?? "-"}
            />
            <FieldRow
              label={t("breaches.remediation")}
              value={data.remediationMeasures ?? "-"}
            />
          </div>
        )}

        {activeTab === "notifications" && (
          <div className="space-y-3">
            {data.notifications.length === 0 ? (
              <p className="text-sm text-gray-400">
                {t("breaches.noNotifications")}
              </p>
            ) : (
              data.notifications.map((notif) => (
                <div
                  key={notif.id}
                  className="flex items-center justify-between border-b border-gray-100 pb-2"
                >
                  <div>
                    <Badge variant="outline" className="text-xs mr-2">
                      {enumLabel(
                        t,
                        "breaches.recipientTypes",
                        notif.recipientType,
                      )}
                    </Badge>
                    <span className="text-sm text-gray-700">
                      {notif.recipientEmail ?? "-"}
                    </span>
                  </div>
                  <span className="text-xs text-gray-500">
                    {notif.sentAt ? formatDateTime(notif.sentAt) : "-"}
                  </span>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === "lessons" && (
          <div className="space-y-4">
            <FieldRow
              label={t("breaches.lessonsLearned")}
              value={data.lessonsLearned ?? "-"}
            />
          </div>
        )}
      </div>
    </div>
  );
}

// [OP-516] The transition gates check fields the page could only show:
// description (G9), data categories, record estimate and containment (G10),
// remediation (G12). Without a way to fill them a breach could not move on.
// Saved through PUT /breaches/:id (updateDataBreachSchema).
function BreachEditDialog({
  breach,
  onClose,
  onSaved,
}: {
  breach: BreachDetailData;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const tEdit = useTranslations("dpms.breaches.edit");
  const apiErrorMessage = useApiErrorMessage();
  const [description, setDescription] = useState(breach.description ?? "");
  const [categories, setCategories] = useState(
    (breach.dataCategoriesAffected ?? []).join(", "),
  );
  const [records, setRecords] = useState(
    breach.estimatedRecordsAffected?.toString() ?? "",
  );
  const [containment, setContainment] = useState(
    breach.containmentMeasures ?? "",
  );
  const [remediation, setRemediation] = useState(
    breach.remediationMeasures ?? "",
  );
  const [lessons, setLessons] = useState(breach.lessonsLearned ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recordsValid =
    records.trim() === "" ||
    (Number.isInteger(Number(records)) && Number(records) >= 0);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/dpms/breaches/${breach.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          description,
          dataCategoriesAffected: categories
            .split(",")
            .map((c) => c.trim())
            .filter((c) => c !== ""),
          estimatedRecordsAffected:
            records.trim() === "" ? null : Number(records),
          containmentMeasures: containment,
          remediationMeasures: remediation,
          lessonsLearned: lessons,
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(await apiErrorFromResponse(res), tEdit("saveFailed")),
        );
        return;
      }
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{tEdit("title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <label className="flex flex-col gap-1 text-sm">
            {tEdit("description")}
            <Textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {tEdit("dataCategories")}
            <Input
              value={categories}
              onChange={(e) => setCategories(e.target.value)}
            />
            <span className="text-xs text-gray-500">
              {tEdit("dataCategoriesHint")}
            </span>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {tEdit("estimatedRecords")}
            <Input
              type="number"
              min={0}
              step={1}
              value={records}
              onChange={(e) => setRecords(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {tEdit("containment")}
            <Textarea
              rows={3}
              value={containment}
              onChange={(e) => setContainment(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {tEdit("remediation")}
            <Textarea
              rows={3}
              value={remediation}
              onChange={(e) => setRemediation(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {tEdit("lessonsLearned")}
            <Textarea
              rows={2}
              value={lessons}
              onChange={(e) => setLessons(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {tEdit("cancel")}
          </Button>
          <Button onClick={save} disabled={saving || !recordsValid}>
            {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
            {tEdit("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
