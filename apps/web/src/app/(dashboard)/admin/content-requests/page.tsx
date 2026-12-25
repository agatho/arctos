"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  RefreshCcw,
  FileQuestion,
  Inbox,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Reply,
  BellRing,
  Ban,
  X,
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
  NativeSelect,
  UserSelect,
  type EntityRef,
} from "@/components/admin-workflows/form-controls";
import { useApiErrorMessage } from "@/lib/api-error-message";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] Wave 6b. Hard-wired German, a
 * hand-built plural (`Anfrage{… ? "n" : ""}`) and a
 * locale-blind number (`avgResponseTimeDays.toFixed(1)` → always a
 * decimal point). Both are now the business of the catalogue and of
 * `formatNumber` from `lib/format-date.ts` respectively.
 *
 * [OP-470] Requests can now be created (recipient, deadline, priority, the
 * fields to fill in, optionally the record they concern), answered or
 * declined by the recipient, reminded and cancelled by the requester.
 */

// ── Types ─────────────────────────────────────────────────────

interface ContentRequestStats {
  open: number;
  overdue: number;
  answered: number;
  avgResponseTimeDays: number;
}

interface RequestedField {
  key: string;
  label: string;
  required: boolean;
}

interface ContentRequest {
  id: string;
  title: string;
  description: string | null;
  entityName: string | null;
  requestedByName: string | null;
  recipientName: string | null;
  deadline: string | null;
  priority: "low" | "medium" | "high" | "critical";
  status: "open" | "overdue" | "answered" | "declined" | "cancelled";
  requestedFields: RequestedField[];
  responseData: {
    responses?: Record<string, string>;
    comment?: string;
    declineReason?: string;
  };
  reminderCount: number;
  canRespond: boolean;
  canManage: boolean;
  createdAt: string;
}

interface CreateForm {
  title: string;
  description: string;
  requestedFrom: string;
  dueDate: string;
  priority: ContentRequest["priority"];
  withEntity: boolean;
  entity: EntityRef;
  fields: RequestedField[];
}

const PRIORITIES = ["low", "medium", "high", "critical"] as const;

// ── Helpers ───────────────────────────────────────────────────

function statusBadgeClass(status: string): string {
  switch (status) {
    case "open":
      return "bg-blue-100 text-blue-800 border-blue-200";
    case "overdue":
      return "bg-red-100 text-red-800 border-red-200";
    case "answered":
      return "bg-green-100 text-green-800 border-green-200";
    case "declined":
      return "bg-orange-100 text-orange-800 border-orange-200";
    case "cancelled":
      return "bg-gray-100 text-gray-500 border-gray-200";
    default:
      return "";
  }
}

function priorityBadgeClass(priority: string): string {
  switch (priority) {
    case "critical":
      return "bg-red-100 text-red-800 border-red-200";
    case "high":
      return "bg-orange-100 text-orange-800 border-orange-200";
    case "medium":
      return "bg-blue-100 text-blue-800 border-blue-200";
    case "low":
      return "bg-gray-100 text-gray-600 border-gray-200";
    default:
      return "";
  }
}

/** A field key from a label: lower case, a-z/0-9/underscore. */
function keyFromLabel(label: string, index: number): string {
  const slug = label
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 50);
  return /^[a-z]/.test(slug) ? slug : `field_${index + 1}`;
}

/** Requested fields with a unique key each (derived from the label). */
function uniqueKeys(fields: readonly RequestedField[]): RequestedField[] {
  const seen = new Set<string>();
  return fields.map((f, i) => {
    let key = f.key || keyFromLabel(f.label, i);
    if (seen.has(key)) key = `${key.slice(0, 55)}_${i + 1}`;
    seen.add(key);
    return { key, label: f.label.trim(), required: f.required };
  });
}

// ── Component ─────────────────────────────────────────────────

export default function ContentRequestsPage() {
  const apiErrorMessage = useApiErrorMessage();
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const { formatDate, formatNumber } = useDateFormat();
  const [create, setCreate] = useState<CreateForm | null>(null);
  const [respond, setRespond] = useState<{
    request: ContentRequest;
    responses: Record<string, string>;
    comment: string;
  } | null>(null);
  const [decline, setDecline] = useState<{
    request: ContentRequest;
    reason: string;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query`.
  // Requests and metrics were always fetched together — hence ONE
  // query.
  const {
    data,
    isPending: loading,
    isError: error,
    isFetching,
    refetch,
  } = useQuery<{
    requests: ContentRequest[];
    stats: ContentRequestStats | null;
  }>({
    queryKey: ["content-requests", "list-and-stats"],
    queryFn: async () => {
      const [requests, statsRes] = await Promise.all([
        fetchAllPages<ContentRequest>("/api/v1/content-requests"),
        fetch("/api/v1/content-requests/stats"),
      ]);
      let stats: ContentRequestStats | null = null;
      if (statsRes.ok) {
        const statsJson = await statsRes.json();
        stats = (statsJson.data ?? null) as ContentRequestStats | null;
      }
      return { requests, stats };
    },
  });
  const requests = data?.requests ?? [];
  const stats = data?.stats ?? null;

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

  const submitCreate = () => {
    if (!create) return;
    void run(
      sendJson("/api/v1/content-requests", "POST", {
        title: create.title,
        ...(create.description ? { description: create.description } : {}),
        requestedFrom: create.requestedFrom,
        ...(create.dueDate ? { dueDate: create.dueDate } : {}),
        priority: create.priority,
        ...(create.withEntity && create.entity.entityId
          ? {
              entityType: create.entity.entityType,
              entityId: create.entity.entityId,
            }
          : {}),
        requestedFields: uniqueKeys(
          create.fields.filter((f) => f.label.trim()),
        ),
      }),
      () => setCreate(null),
    );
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
            {t("contentRequests.title")}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {t("contentRequests.description")}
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
              setCreate({
                title: "",
                description: "",
                requestedFrom: "",
                dueDate: "",
                priority: "medium",
                withEntity: false,
                entity: { entityType: "", entityId: "" },
                fields: [{ key: "", label: "", required: true }],
              });
            }}
          >
            <Plus size={16} className="mr-1" />
            {t("contentRequests.create")}
          </Button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {t("contentRequests.loadError")}
        </div>
      )}
      <FormError message={actionError} />

      {/* KPI Cards */}
      {stats && (
        <div className="grid gap-4 md:grid-cols-4">
          <Card>
            <CardContent className="py-4 text-center">
              <Inbox className="mx-auto h-5 w-5 text-blue-500" />
              <p className="mt-1 text-2xl font-bold">{stats.open}</p>
              <p className="text-xs text-gray-500">
                {t("contentRequests.status.open")}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-4 text-center">
              <AlertTriangle
                className={`mx-auto h-5 w-5 ${
                  stats.overdue > 0 ? "text-red-500" : "text-gray-400"
                }`}
              />
              <p
                className={`mt-1 text-2xl font-bold ${
                  stats.overdue > 0 ? "text-red-600" : ""
                }`}
              >
                {stats.overdue}
              </p>
              <p className="text-xs text-gray-500">
                {t("contentRequests.status.overdue")}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-4 text-center">
              <CheckCircle2 className="mx-auto h-5 w-5 text-green-500" />
              <p className="mt-1 text-2xl font-bold">{stats.answered}</p>
              <p className="text-xs text-gray-500">
                {t("contentRequests.status.answered")}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="py-4 text-center">
              <Clock className="mx-auto h-5 w-5 text-gray-400" />
              <p className="mt-1 text-2xl font-bold">
                {t("contentRequests.daysShort", {
                  value: formatNumber(stats.avgResponseTimeDays, {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  }),
                })}
              </p>
              <p className="text-xs text-gray-500">
                {t("contentRequests.avgResponseTime")}
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Table */}
      {requests.length === 0 && !error ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <FileQuestion size={48} className="text-gray-500 mb-4" />
            <p className="text-sm font-medium text-gray-500">
              {t("approvalRequests.empty")}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              {t("contentRequests.emptyHint")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t("contentRequests.allRequests")}</CardTitle>
            <CardDescription>
              {t("contentRequests.requestCount", { count: requests.length })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("approvalRequests.column.title")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("reviewCycles.column.entity")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("contentRequests.column.requestedBy")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("contentRequests.column.recipient")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("reviewCycles.column.deadline")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("contentRequests.column.priority")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("reminders.column.status")}
                    </th>
                    <th className="text-right py-2 px-3 font-medium text-gray-600">
                      {t("workflowForms.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {requests.map((req) => (
                    <tr
                      key={req.id}
                      className="border-b border-gray-100 hover:bg-gray-50"
                    >
                      <td className="py-3 px-3 font-medium text-gray-900">
                        {req.title}
                        {req.status === "answered" &&
                          req.responseData.responses && (
                            <dl className="mt-1 text-xs font-normal text-gray-600">
                              {req.requestedFields.map((f) => (
                                <div key={f.key}>
                                  <dt className="inline font-medium">
                                    {f.label}:
                                  </dt>{" "}
                                  <dd className="inline">
                                    {req.responseData.responses?.[f.key] ?? "—"}
                                  </dd>
                                </div>
                              ))}
                            </dl>
                          )}
                        {req.status === "declined" &&
                          req.responseData.declineReason && (
                            <p className="mt-1 text-xs font-normal text-orange-700">
                              {req.responseData.declineReason}
                            </p>
                          )}
                      </td>
                      <td className="py-3 px-3 text-gray-600">
                        {req.entityName ?? "—"}
                      </td>
                      <td className="py-3 px-3 text-gray-600">
                        {req.requestedByName}
                      </td>
                      <td className="py-3 px-3 text-gray-600">
                        {req.recipientName}
                      </td>
                      <td className="py-3 px-3 text-gray-600">
                        {formatDate(req.deadline)}
                      </td>
                      <td className="py-3 px-3">
                        <Badge
                          variant="outline"
                          className={priorityBadgeClass(req.priority)}
                        >
                          {t(`dataQuality.severity.${req.priority}`)}
                        </Badge>
                      </td>
                      <td className="py-3 px-3">
                        <Badge
                          variant="outline"
                          className={statusBadgeClass(req.status)}
                        >
                          {t(`contentRequests.status.${req.status}`)}
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {req.canRespond && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("contentRequests.respond")}
                              onClick={() => {
                                setFormError(null);
                                setRespond({
                                  request: req,
                                  responses: {},
                                  comment: "",
                                });
                              }}
                            >
                              <Reply className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("contentRequests.decline")}
                              onClick={() => {
                                setFormError(null);
                                setDecline({ request: req, reason: "" });
                              }}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </>
                        )}
                        {req.canManage && (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("contentRequests.remind")}
                              title={t("contentRequests.reminderCount", {
                                count: req.reminderCount,
                              })}
                              onClick={() =>
                                void rowAction(
                                  sendJson(
                                    `/api/v1/content-requests/${req.id}/remind`,
                                    "POST",
                                  ),
                                )
                              }
                            >
                              <BellRing className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={t("contentRequests.cancelRequest")}
                              onClick={() => {
                                if (
                                  !confirm(
                                    t("contentRequests.confirmCancel", {
                                      title: req.title,
                                    }),
                                  )
                                )
                                  return;
                                void rowAction(
                                  sendJson(
                                    `/api/v1/content-requests/${req.id}`,
                                    "PATCH",
                                    { status: "cancelled" },
                                  ),
                                );
                              }}
                            >
                              <Ban className="h-4 w-4" />
                            </Button>
                          </>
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
        open={create !== null}
        onOpenChange={(open) => !open && setCreate(null)}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("contentRequests.create")}</DialogTitle>
            <DialogDescription>
              {t("contentRequests.createHint")}
            </DialogDescription>
          </DialogHeader>
          {create && (
            <div className="space-y-4">
              <Field
                label={t("approvalRequests.column.title")}
                htmlFor="cr-title"
              >
                <Input
                  id="cr-title"
                  value={create.title}
                  onChange={(e) =>
                    setCreate({ ...create, title: e.target.value })
                  }
                />
              </Field>
              <Field
                label={t("workflowForms.descriptionLabel")}
                htmlFor="cr-desc"
              >
                <Textarea
                  id="cr-desc"
                  value={create.description}
                  onChange={(e) =>
                    setCreate({ ...create, description: e.target.value })
                  }
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field
                  label={t("contentRequests.column.recipient")}
                  htmlFor="cr-to"
                >
                  <UserSelect
                    id="cr-to"
                    value={create.requestedFrom}
                    onChange={(v) => setCreate({ ...create, requestedFrom: v })}
                  />
                </Field>
                <Field
                  label={t("reviewCycles.column.deadline")}
                  htmlFor="cr-due"
                >
                  <Input
                    id="cr-due"
                    type="date"
                    value={create.dueDate}
                    onChange={(e) =>
                      setCreate({ ...create, dueDate: e.target.value })
                    }
                  />
                </Field>
                <Field
                  label={t("contentRequests.column.priority")}
                  htmlFor="cr-prio"
                >
                  <NativeSelect
                    id="cr-prio"
                    value={create.priority}
                    onChange={(v) =>
                      setCreate({
                        ...create,
                        priority: v as CreateForm["priority"],
                      })
                    }
                    options={PRIORITIES.map((p) => ({
                      value: p,
                      label: t(`dataQuality.severity.${p}`),
                    }))}
                  />
                </Field>
              </div>
              <label
                htmlFor="cr-with-entity"
                className="flex items-center gap-2 text-sm"
              >
                <input
                  id="cr-with-entity"
                  type="checkbox"
                  checked={create.withEntity}
                  onChange={(e) =>
                    setCreate({ ...create, withEntity: e.target.checked })
                  }
                />
                {t("contentRequests.aboutRecord")}
              </label>
              {create.withEntity && (
                <EntityPicker
                  value={create.entity}
                  onChange={(entity) =>
                    setCreate((c) => (c ? { ...c, entity } : c))
                  }
                />
              )}
              <div className="space-y-2">
                <p className="text-sm font-medium">
                  {t("contentRequests.fields")}
                </p>
                {create.fields.map((f, i) => (
                  <div key={i} className="flex items-end gap-2">
                    <div className="flex-1">
                      <Field
                        label={t("contentRequests.fieldLabel", {
                          number: i + 1,
                        })}
                        htmlFor={`cr-field-${i}`}
                      >
                        <Input
                          id={`cr-field-${i}`}
                          value={f.label}
                          onChange={(e) =>
                            setCreate({
                              ...create,
                              fields: create.fields.map((g, j) =>
                                j === i ? { ...g, label: e.target.value } : g,
                              ),
                            })
                          }
                        />
                      </Field>
                    </div>
                    <label
                      htmlFor={`cr-field-req-${i}`}
                      className="flex items-center gap-1 pb-2 text-sm"
                    >
                      <input
                        id={`cr-field-req-${i}`}
                        type="checkbox"
                        checked={f.required}
                        onChange={(e) =>
                          setCreate({
                            ...create,
                            fields: create.fields.map((g, j) =>
                              j === i
                                ? { ...g, required: e.target.checked }
                                : g,
                            ),
                          })
                        }
                      />
                      {t("contentRequests.fieldRequired")}
                    </label>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t("contentRequests.removeField")}
                      onClick={() =>
                        setCreate({
                          ...create,
                          fields: create.fields.filter((_, j) => j !== i),
                        })
                      }
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={create.fields.length >= 50}
                  onClick={() =>
                    setCreate({
                      ...create,
                      fields: [
                        ...create.fields,
                        { key: "", label: "", required: true },
                      ],
                    })
                  }
                >
                  <Plus className="h-4 w-4 mr-1" />
                  {t("contentRequests.addField")}
                </Button>
              </div>
              <FormError message={formError} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreate(null)}>
              {tCommon("actions.cancel")}
            </Button>
            <Button
              onClick={submitCreate}
              disabled={saving || !create?.title || !create?.requestedFrom}
            >
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {tCommon("actions.create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Respond */}
      <Dialog
        open={respond !== null}
        onOpenChange={(open) => !open && setRespond(null)}
      >
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("contentRequests.respond")}</DialogTitle>
            <DialogDescription>{respond?.request.title}</DialogDescription>
          </DialogHeader>
          {respond && (
            <div className="space-y-3">
              {respond.request.description && (
                <p className="text-sm text-gray-600">
                  {respond.request.description}
                </p>
              )}
              {respond.request.requestedFields.map((f) => (
                <Field
                  key={f.key}
                  label={f.required ? `${f.label} *` : f.label}
                  htmlFor={`cr-resp-${f.key}`}
                >
                  <Textarea
                    id={`cr-resp-${f.key}`}
                    value={respond.responses[f.key] ?? ""}
                    onChange={(e) =>
                      setRespond({
                        ...respond,
                        responses: {
                          ...respond.responses,
                          [f.key]: e.target.value,
                        },
                      })
                    }
                  />
                </Field>
              ))}
              <Field
                label={t("workflowForms.comment")}
                htmlFor="cr-resp-comment"
              >
                <Textarea
                  id="cr-resp-comment"
                  value={respond.comment}
                  onChange={(e) =>
                    setRespond({ ...respond, comment: e.target.value })
                  }
                />
              </Field>
              <FormError message={formError} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRespond(null)}>
              {tCommon("actions.cancel")}
            </Button>
            <Button
              disabled={saving}
              onClick={() =>
                respond &&
                void run(
                  sendJson(
                    `/api/v1/content-requests/${respond.request.id}/respond`,
                    "POST",
                    {
                      responses: respond.responses,
                      ...(respond.comment ? { comment: respond.comment } : {}),
                    },
                  ),
                  () => setRespond(null),
                )
              }
            >
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {t("contentRequests.submitResponse")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Decline */}
      <Dialog
        open={decline !== null}
        onOpenChange={(open) => !open && setDecline(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("contentRequests.decline")}</DialogTitle>
            <DialogDescription>{decline?.request.title}</DialogDescription>
          </DialogHeader>
          {decline && (
            <div className="space-y-3">
              <Field
                label={t("contentRequests.declineReason")}
                htmlFor="cr-decline"
              >
                <Textarea
                  id="cr-decline"
                  value={decline.reason}
                  onChange={(e) =>
                    setDecline({ ...decline, reason: e.target.value })
                  }
                />
              </Field>
              <FormError message={formError} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecline(null)}>
              {tCommon("actions.cancel")}
            </Button>
            <Button
              disabled={saving || !decline?.reason.trim()}
              onClick={() =>
                decline &&
                void run(
                  sendJson(
                    `/api/v1/content-requests/${decline.request.id}/decline`,
                    "POST",
                    { reason: decline.reason },
                  ),
                  () => setDecline(null),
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
