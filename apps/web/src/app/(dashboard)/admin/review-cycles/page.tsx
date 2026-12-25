"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  RefreshCcw,
  ClipboardCheck,
  AlertTriangle,
  Clock,
  Users,
  Play,
  Ban,
  Check,
  X,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
  UserMultiSelect,
  UserSelect,
  useEntityTypeLabel,
  type EntityRef,
} from "@/components/admin-workflows/form-controls";
import { useApiErrorMessage } from "@/lib/api-error-message";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] Wave 6b. Hard-wired German,
 * including a hand-built plural
 * (`Zyklus{… ? "en" : ""}`) — now an ICU `plural` in the catalogue.
 *
 * [OP-470] Cycles can now be created (record, ordered reviewers, escalation
 * after N days, escalation contact, deadline), started, decided by the
 * reviewer whose turn it is, cancelled and — before anyone decided —
 * deleted. The worker job `review-cycle-escalation` escalates stalled
 * cycles.
 */

// ── Types ─────────────────────────────────────────────────────

type CycleStatus =
  "pending" | "in_review" | "approved" | "rejected" | "escalated" | "cancelled";

interface ReviewCycle {
  id: string;
  name: string;
  entityType: string;
  entityName: string | null;
  reviewers: Array<{ userId: string; name: string | null }>;
  reviewerCount: number;
  currentReviewerIndex: number;
  currentReviewerName: string | null;
  status: CycleStatus;
  deadline: string | null;
  escalationDays: number;
  escalationToName: string | null;
  canDecide: boolean;
  createdAt: string;
}

interface CycleForm {
  name: string;
  entity: EntityRef;
  reviewerIds: string[];
  escalationDays: string;
  escalationTo: string;
  dueDate: string;
}

// ── Helpers ───────────────────────────────────────────────────

function statusBadgeClass(status: string): string {
  switch (status) {
    case "pending":
      return "bg-gray-100 text-gray-700 border-gray-200";
    case "in_review":
      return "bg-blue-100 text-blue-800 border-blue-200";
    case "approved":
      return "bg-green-100 text-green-800 border-green-200";
    case "rejected":
      return "bg-red-100 text-red-800 border-red-200";
    case "escalated":
      return "bg-orange-100 text-orange-800 border-orange-200";
    case "cancelled":
      return "bg-gray-100 text-gray-500 border-gray-200";
    default:
      return "";
  }
}

const OPEN: readonly CycleStatus[] = ["pending", "in_review", "escalated"];

// ── Component ─────────────────────────────────────────────────

export default function ReviewCyclesPage() {
  const apiErrorMessage = useApiErrorMessage();
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const { formatDate } = useDateFormat();
  const typeLabel = useEntityTypeLabel();
  const [form, setForm] = useState<CycleForm | null>(null);
  const [decision, setDecision] = useState<{
    cycle: ReviewCycle;
    decision: "approved" | "rejected";
    comment: string;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query`.
  const {
    data: cycles = [],
    isPending: loading,
    isError: error,
    isFetching,
    refetch,
  } = useQuery<ReviewCycle[]>({
    queryKey: ["review-cycles", "list"],
    queryFn: () => fetchAllPages<ReviewCycle>("/api/v1/review-cycles"),
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const run = async (
    call: Promise<{ ok: boolean; error: unknown }>,
    close: () => void,
  ) => {
    setSaving(true);
    setFormError(null);
    const result = await call;
    setSaving(false);
    if (!result.ok) {
      setFormError(
        apiErrorMessage(result.error, t("workflowForms.saveFailed")),
      );
      return;
    }
    close();
    await refetch();
  };

  const rowAction = async (call: Promise<{ ok: boolean; error: unknown }>) => {
    setActionError(null);
    const result = await call;
    if (!result.ok)
      setActionError(
        apiErrorMessage(result.error, t("workflowForms.actionFailed")),
      );
    await refetch();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {t("reviewCycles.title")}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {t("reviewCycles.description")}
          </p>
        </div>
        <div className="flex items-center gap-2">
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
            <span className="sr-only">{tCommon("actions.refresh")}</span>
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setFormError(null);
              setForm({
                name: "",
                entity: { entityType: "", entityId: "" },
                reviewerIds: [],
                escalationDays: "5",
                escalationTo: "",
                dueDate: "",
              });
            }}
          >
            <Plus size={16} className="mr-1" />
            {t("reviewCycles.create")}
          </Button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {t("reviewCycles.loadError")}
        </div>
      )}
      <FormError message={actionError} />

      {/* Table */}
      {cycles.length === 0 && !error ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <ClipboardCheck size={48} className="text-gray-500 mb-4" />
            <p className="text-sm font-medium text-gray-500">
              {t("reviewCycles.empty")}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              {t("reviewCycles.emptyHint")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t("reviewCycles.allCycles")}</CardTitle>
            <CardDescription>
              {t("reviewCycles.cycleCount", { count: cycles.length })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("reminders.column.name")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("reviewCycles.column.entity")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      <div className="flex items-center gap-1">
                        <Users size={14} />
                        {t("reviewCycles.column.reviewers")}
                      </div>
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("reminders.column.status")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      <div className="flex items-center gap-1">
                        <Clock size={14} />
                        {t("reviewCycles.column.deadline")}
                      </div>
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      <div className="flex items-center gap-1">
                        <AlertTriangle size={14} />
                        {t("reviewCycles.column.escalation")}
                      </div>
                    </th>
                    <th className="text-right py-2 px-3 font-medium text-gray-600">
                      {t("workflowForms.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {cycles.map((cycle) => (
                    <tr
                      key={cycle.id}
                      className="border-b border-gray-100 hover:bg-gray-50"
                    >
                      <td className="py-3 px-3 font-medium text-gray-900">
                        {cycle.name}
                      </td>
                      <td className="py-3 px-3 text-gray-600">
                        {cycle.entityName ?? "—"}
                        <span className="block text-xs text-gray-400">
                          {typeLabel(cycle.entityType)}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <Badge
                          variant="secondary"
                          title={cycle.reviewers
                            .map((r, i) => `${i + 1}. ${r.name ?? r.userId}`)
                            .join("\n")}
                        >
                          {cycle.reviewerCount}
                        </Badge>
                        {cycle.currentReviewerName && (
                          <span className="block text-xs text-gray-500">
                            {t("reviewCycles.currentReviewer", {
                              name: cycle.currentReviewerName,
                            })}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3">
                        <Badge
                          variant="outline"
                          className={statusBadgeClass(cycle.status)}
                        >
                          {t(`reviewCycles.status.${cycle.status}`)}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-gray-600">
                        {formatDate(cycle.deadline)}
                      </td>
                      <td className="py-3 px-3 text-gray-600">
                        {t("reviewCycles.days", {
                          count: cycle.escalationDays,
                        })}
                        {cycle.escalationToName && (
                          <span className="block text-xs text-gray-400">
                            {cycle.escalationToName}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {cycle.status === "pending" && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("reviewCycles.start")}
                            onClick={() =>
                              void rowAction(
                                sendJson(
                                  `/api/v1/review-cycles/${cycle.id}/status`,
                                  "POST",
                                  { action: "start" },
                                ),
                              )
                            }
                          >
                            <Play className="h-4 w-4" />
                          </Button>
                        )}
                        {cycle.canDecide && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("approvalRequests.approve")}
                              onClick={() => {
                                setFormError(null);
                                setDecision({
                                  cycle,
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
                                  cycle,
                                  decision: "rejected",
                                  comment: "",
                                });
                              }}
                            >
                              <X className="h-4 w-4 text-red-600" />
                            </Button>
                          </>
                        )}
                        {OPEN.includes(cycle.status) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("reviewCycles.cancel")}
                            onClick={() => {
                              if (
                                !confirm(
                                  t("reviewCycles.confirmCancel", {
                                    name: cycle.name,
                                  }),
                                )
                              )
                                return;
                              void rowAction(
                                sendJson(
                                  `/api/v1/review-cycles/${cycle.id}/status`,
                                  "POST",
                                  { action: "cancel" },
                                ),
                              );
                            }}
                          >
                            <Ban className="h-4 w-4" />
                          </Button>
                        )}
                        {(cycle.status === "pending" ||
                          cycle.status === "cancelled") && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={tCommon("actions.delete")}
                            onClick={() => {
                              if (
                                !confirm(
                                  t("reviewCycles.confirmDelete", {
                                    name: cycle.name,
                                  }),
                                )
                              )
                                return;
                              void rowAction(
                                sendJson(
                                  `/api/v1/review-cycles/${cycle.id}`,
                                  "DELETE",
                                ),
                              );
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
            <DialogTitle>{t("reviewCycles.create")}</DialogTitle>
            <DialogDescription>
              {t("reviewCycles.createHint")}
            </DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <Field label={t("reminders.column.name")} htmlFor="rc-name">
                <Input
                  id="rc-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </Field>
              <EntityPicker
                value={form.entity}
                onChange={(entity) =>
                  setForm((f) => (f ? { ...f, entity } : f))
                }
              />
              <UserMultiSelect
                label={t("reviewCycles.reviewersInOrder")}
                value={form.reviewerIds}
                onChange={(ids) => setForm({ ...form, reviewerIds: ids })}
              />
              <div className="grid gap-3 sm:grid-cols-3">
                <Field
                  label={t("reviewCycles.column.escalation")}
                  htmlFor="rc-esc-days"
                >
                  <Input
                    id="rc-esc-days"
                    type="number"
                    min={1}
                    max={90}
                    value={form.escalationDays}
                    onChange={(e) =>
                      setForm({ ...form, escalationDays: e.target.value })
                    }
                  />
                </Field>
                <Field
                  label={t("reviewCycles.escalationTo")}
                  htmlFor="rc-esc-to"
                >
                  <UserSelect
                    id="rc-esc-to"
                    allowEmpty
                    value={form.escalationTo}
                    onChange={(v) => setForm({ ...form, escalationTo: v })}
                  />
                </Field>
                <Field
                  label={t("reviewCycles.column.deadline")}
                  htmlFor="rc-due"
                >
                  <Input
                    id="rc-due"
                    type="date"
                    value={form.dueDate}
                    onChange={(e) =>
                      setForm({ ...form, dueDate: e.target.value })
                    }
                  />
                </Field>
              </div>
              <FormError message={formError} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              {tCommon("actions.cancel")}
            </Button>
            <Button
              disabled={
                saving ||
                !form?.name ||
                !form?.entity.entityId ||
                (form?.reviewerIds.length ?? 0) === 0
              }
              onClick={() =>
                form &&
                void run(
                  sendJson("/api/v1/review-cycles", "POST", {
                    name: form.name,
                    entityType: form.entity.entityType,
                    entityId: form.entity.entityId,
                    reviewerIds: form.reviewerIds,
                    escalationDays: Number(form.escalationDays),
                    ...(form.escalationTo
                      ? { escalationTo: form.escalationTo }
                      : {}),
                    ...(form.dueDate ? { dueDate: form.dueDate } : {}),
                  }),
                  () => setForm(null),
                )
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
            <DialogDescription>{decision?.cycle.name}</DialogDescription>
          </DialogHeader>
          {decision && (
            <div className="space-y-3">
              <Field
                label={t("workflowForms.comment")}
                htmlFor="rc-comment"
                hint={
                  decision.decision === "rejected"
                    ? t("workflowForms.commentRequired")
                    : undefined
                }
              >
                <Textarea
                  id="rc-comment"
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
              disabled={
                saving ||
                (decision?.decision === "rejected" && !decision.comment.trim())
              }
              onClick={() =>
                decision &&
                void run(
                  sendJson(
                    `/api/v1/review-cycles/${decision.cycle.id}/decide`,
                    "POST",
                    {
                      decision: decision.decision,
                      ...(decision.comment
                        ? { comment: decision.comment }
                        : {}),
                    },
                  ),
                  () => setDecision(null),
                )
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
