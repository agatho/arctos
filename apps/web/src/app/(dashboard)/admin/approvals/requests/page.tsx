"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Loader2,
  ClipboardCheck,
  RefreshCcw,
  ArrowLeft,
  Plus,
  Check,
  X,
  Ban,
} from "lucide-react";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTranslations } from "next-intl";
import { useDateFormat } from "@/lib/format-date";
import { fetchAllPages } from "@/lib/api-client";
import { sendJson } from "@/components/admin-workflows/api";
import {
  EntityPicker,
  Field,
  FormError,
  NativeSelect,
  useEntityTypeLabel,
  type EntityRef,
} from "@/components/admin-workflows/form-controls";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] Wave 6b. Hard-wired German with
 * transliterated umlauts ("Entitaetstyp", "Faellig", "ausgewaehlten").
 * `statusLabel` lived outside the component and returned the finished
 * label; it is now resolved via a template from the catalogue.
 *
 * [OP-470] Requests are now real: they can be raised against a workflow,
 * decided (approve / reject with a comment) by the approvers of the open
 * step, and cancelled by the requester or an admin. The status filter runs
 * on the server.
 */
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useApiErrorMessage } from "@/lib/api-error-message";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ApprovalRequest {
  id: string;
  title: string;
  entityType: string;
  entityName: string | null;
  workflowName: string | null;
  stepsCount: number;
  approvedSteps: number;
  currentStep: string | null;
  requesterName: string | null;
  requesterEmail: string | null;
  dueDate: string | null;
  status: "pending" | "approved" | "rejected" | "cancelled";
  canDecide: boolean;
  canCancel: boolean;
  createdAt: string;
}

interface WorkflowOption {
  id: string;
  name: string;
  entityType: string | null;
}

interface RequestForm {
  workflowId: string;
  entity: EntityRef;
  title: string;
  description: string;
  dueDate: string;
}

const STATUSES = ["pending", "approved", "rejected", "cancelled"] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function statusBadgeClass(status: string): string {
  switch (status) {
    case "pending":
      return "bg-yellow-100 text-yellow-800 border-yellow-200 hover:bg-yellow-100/80";
    case "approved":
      return "bg-green-100 text-green-800 border-green-200 hover:bg-green-100/80";
    case "rejected":
      return "bg-red-100 text-red-800 border-red-200 hover:bg-red-100/80";
    case "cancelled":
      return "bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-100/80";
    default:
      return "";
  }
}

function dueDateClass(dueDate: string | null): string {
  if (!dueDate) return "text-muted-foreground";
  const due = new Date(dueDate);
  const now = new Date();
  const diffMs = due.getTime() - now.getTime();
  const diffDays = diffMs / (1000 * 60 * 60 * 24);
  if (diffDays < 0) return "text-red-600 font-medium";
  if (diffDays <= 3) return "text-orange-600 font-medium";
  return "text-muted-foreground";
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ApprovalRequestsPage() {
  const apiErrorMessage = useApiErrorMessage();
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const { formatDate } = useDateFormat();
  const typeLabel = useEntityTypeLabel();
  const [statusFilter, setStatusFilter] = useState<string>("__all__");
  const [form, setForm] = useState<RequestForm | null>(null);
  const [decision, setDecision] = useState<{
    request: ApprovalRequest;
    decision: "approved" | "rejected";
    comment: string;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query`.
  // [OP-470] The status filter now runs on the server and therefore belongs
  // in the key.
  const {
    data: requests = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<ApprovalRequest[]>({
    queryKey: ["approvals", "requests", statusFilter],
    queryFn: () =>
      fetchAllPages<ApprovalRequest>("/api/v1/approvals/requests", {
        params: statusFilter !== "__all__" ? { status: statusFilter } : {},
      }),
  });

  const { data: workflows = [] } = useQuery<WorkflowOption[]>({
    queryKey: ["approvals", "workflows", "active"],
    queryFn: () =>
      fetchAllPages<WorkflowOption>("/api/v1/approvals", {
        params: { active: "true" },
      }),
  });

  const fetchRequests = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const selectedWorkflow = workflows.find((w) => w.id === form?.workflowId);

  const create = async () => {
    if (!form) return;
    setSaving(true);
    setFormError(null);
    const result = await sendJson("/api/v1/approvals/requests", "POST", {
      workflowId: form.workflowId,
      entityType: form.entity.entityType,
      entityId: form.entity.entityId,
      title: form.title,
      ...(form.description ? { description: form.description } : {}),
      ...(form.dueDate ? { dueDate: form.dueDate } : {}),
    });
    setSaving(false);
    if (!result.ok) {
      setFormError(
        apiErrorMessage(result.error, t("workflowForms.saveFailed")),
      );
      return;
    }
    setForm(null);
    await refetch();
  };

  const decide = async () => {
    if (!decision) return;
    setSaving(true);
    setFormError(null);
    const result = await sendJson(
      `/api/v1/approvals/requests/${decision.request.id}/decide`,
      "POST",
      {
        decision: decision.decision,
        ...(decision.comment ? { comment: decision.comment } : {}),
      },
    );
    setSaving(false);
    if (!result.ok) {
      setFormError(
        apiErrorMessage(result.error, t("workflowForms.saveFailed")),
      );
      return;
    }
    setDecision(null);
    await refetch();
  };

  const cancel = async (request: ApprovalRequest) => {
    if (!confirm(t("approvalRequests.confirmCancel", { title: request.title })))
      return;
    setActionError(null);
    const result = await sendJson(
      `/api/v1/approvals/requests/${request.id}/cancel`,
      "POST",
    );
    if (!result.ok)
      setActionError(
        apiErrorMessage(result.error, t("workflowForms.actionFailed")),
      );
    await refetch();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <ClipboardCheck className="h-6 w-6" />
            {t("approvals.openRequests")}
          </h1>
          <p className="text-muted-foreground mt-1">
            {t("approvalRequests.description")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[180px]">
              <SelectValue placeholder={t("approvalRequests.filterStatus")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">
                {t("approvalRequests.allStatuses")}
              </SelectItem>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {t(`approvalRequests.status.${s}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchRequests}
            disabled={isFetching}
          >
            <RefreshCcw
              className={`h-4 w-4 mr-2 ${isFetching ? "animate-spin" : ""}`}
            />
            {tCommon("actions.refresh")}
          </Button>
          <Link href="/admin/approvals">
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-4 w-4 mr-2" />
              {t("approvalRequests.workflows")}
            </Button>
          </Link>
          <Button
            size="sm"
            onClick={() => {
              setFormError(null);
              setForm({
                workflowId: "",
                entity: { entityType: "", entityId: "" },
                title: "",
                description: "",
                dueDate: "",
              });
            }}
          >
            <Plus className="h-4 w-4 mr-2" />
            {t("approvalRequests.create")}
          </Button>
        </div>
      </div>

      <FormError message={actionError} />

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : requests.length > 0 ? (
        <div className="overflow-x-auto">
          <Card>
            <CardContent className="p-0">
              <table className="w-full">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-3 px-4 text-sm font-medium">
                      {t("approvalRequests.column.title")}
                    </th>
                    <th className="text-left py-3 px-4 text-sm font-medium">
                      {t("approvalRequests.column.entityType")}
                    </th>
                    <th className="text-left py-3 px-4 text-sm font-medium">
                      {t("approvalRequests.column.currentStep")}
                    </th>
                    <th className="text-left py-3 px-4 text-sm font-medium">
                      {t("approvalRequests.column.requester")}
                    </th>
                    <th className="text-left py-3 px-4 text-sm font-medium">
                      {t("approvalRequests.column.dueDate")}
                    </th>
                    <th className="text-left py-3 px-4 text-sm font-medium">
                      {t("approvalRequests.column.status")}
                    </th>
                    <th className="text-right py-3 px-4 text-sm font-medium">
                      {t("workflowForms.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((request) => (
                    <tr key={request.id} className="border-b last:border-b-0">
                      <td className="py-3 px-4">
                        <span className="font-medium">{request.title}</span>
                        {request.workflowName && (
                          <span className="block text-xs text-muted-foreground">
                            {request.workflowName}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <Badge variant="secondary">
                          {typeLabel(request.entityType)}
                        </Badge>
                        {request.entityName && (
                          <span className="block text-xs text-muted-foreground">
                            {request.entityName}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-sm text-muted-foreground">
                        {request.currentStep ?? "—"}
                        <span className="block text-xs">
                          {t("approvalRequests.progress", {
                            done: request.approvedSteps,
                            total: request.stepsCount,
                          })}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-sm">
                        <span className="text-foreground">
                          {request.requesterName}
                        </span>
                        <br />
                        <span className="text-muted-foreground text-xs">
                          {request.requesterEmail}
                        </span>
                      </td>
                      <td
                        className={`py-3 px-4 text-sm ${dueDateClass(request.dueDate)}`}
                      >
                        {formatDate(request.dueDate)}
                      </td>
                      <td className="py-3 px-4">
                        <Badge
                          variant="outline"
                          className={statusBadgeClass(request.status)}
                        >
                          {t(`approvalRequests.status.${request.status}`)}
                        </Badge>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {request.canDecide && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("approvalRequests.approve")}
                              onClick={() => {
                                setFormError(null);
                                setDecision({
                                  request,
                                  decision: "approved",
                                  comment: "",
                                });
                              }}
                            >
                              <Check className="h-4 w-4 text-green-600" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("approvalRequests.reject")}
                              onClick={() => {
                                setFormError(null);
                                setDecision({
                                  request,
                                  decision: "rejected",
                                  comment: "",
                                });
                              }}
                            >
                              <X className="h-4 w-4 text-red-600" />
                            </Button>
                          </>
                        )}
                        {request.canCancel && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("approvalRequests.cancelRequest")}
                            onClick={() => void cancel(request)}
                          >
                            <Ban className="h-4 w-4" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </div>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <ClipboardCheck className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-1">
              {t("approvalRequests.empty")}
            </h3>
            <p className="text-sm text-muted-foreground">
              {statusFilter !== "__all__"
                ? t("approvalRequests.emptyFiltered")
                : t("approvalRequests.emptyHint")}
            </p>
          </CardContent>
        </Card>
      )}

      {/* Create */}
      <Dialog
        open={form !== null}
        onOpenChange={(open) => !open && setForm(null)}
      >
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("approvalRequests.create")}</DialogTitle>
            <DialogDescription>
              {t("approvalRequests.createHint")}
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <Field
                label={t("approvalRequests.workflow")}
                htmlFor="ar-workflow"
              >
                <NativeSelect
                  id="ar-workflow"
                  value={form.workflowId}
                  placeholder={t("workflowForms.select")}
                  onChange={(v) => setForm({ ...form, workflowId: v })}
                  options={workflows.map((w) => ({
                    value: w.id,
                    label: w.name,
                  }))}
                />
              </Field>
              <EntityPicker
                value={form.entity}
                fixedType={selectedWorkflow?.entityType ?? null}
                onChange={(entity) =>
                  setForm((f) => (f ? { ...f, entity } : f))
                }
              />
              <Field
                label={t("approvalRequests.column.title")}
                htmlFor="ar-title"
              >
                <Input
                  id="ar-title"
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                />
              </Field>
              <Field
                label={t("workflowForms.descriptionLabel")}
                htmlFor="ar-desc"
              >
                <Textarea
                  id="ar-desc"
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                />
              </Field>
              <Field
                label={t("approvalRequests.column.dueDate")}
                htmlFor="ar-due"
              >
                <Input
                  id="ar-due"
                  type="date"
                  value={form.dueDate}
                  onChange={(e) =>
                    setForm({ ...form, dueDate: e.target.value })
                  }
                />
              </Field>
              <FormError message={formError} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              {tCommon("actions.cancel")}
            </Button>
            <Button
              onClick={() => void create()}
              disabled={
                saving ||
                !form?.workflowId ||
                !form?.entity.entityId ||
                !form?.title
              }
            >
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {tCommon("actions.create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Decide */}
      <Dialog
        open={decision !== null}
        onOpenChange={(open) => !open && setDecision(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {decision?.decision === "approved"
                ? t("approvalRequests.approve")
                : t("approvalRequests.reject")}
            </DialogTitle>
            <DialogDescription>{decision?.request.title}</DialogDescription>
          </DialogHeader>
          {decision && (
            <div className="space-y-3">
              <Field
                label={t("workflowForms.comment")}
                htmlFor="ar-comment"
                hint={
                  decision.decision === "rejected"
                    ? t("workflowForms.commentRequired")
                    : undefined
                }
              >
                <Textarea
                  id="ar-comment"
                  value={decision.comment}
                  onChange={(e) =>
                    setDecision({ ...decision, comment: e.target.value })
                  }
                />
              </Field>
              <FormError message={formError} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecision(null)}>
              {tCommon("actions.cancel")}
            </Button>
            <Button
              onClick={() => void decide()}
              disabled={
                saving ||
                (decision?.decision === "rejected" && !decision.comment.trim())
              }
            >
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {tCommon("actions.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
