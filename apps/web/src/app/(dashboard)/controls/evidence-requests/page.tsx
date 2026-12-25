"use client";

// [OP-421] Texts were hard-coded (the default locale is English); they come from `icsAdvanced.evidenceRequestsPage` now.
// [OP-472] The page now creates requests and runs their workflow
// (submit, accept, reject, withdraw, remind) against /api/v1/evidence-requests.

import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  FileQuestion,
  AlertCircle,
  CheckCircle2,
  Clock,
  ArrowUpCircle,
} from "lucide-react";
import { useTranslations } from "next-intl";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDateFormat } from "@/lib/format-date";
import { ApiRequestError, sendJson } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { uploadEvidenceFile } from "@/components/control/evidence/evidence-upload-dialog";
import Link from "next/link";
import { usePickerOptions } from "@/hooks/use-picker-options";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type RequestStatus =
  "open" | "overdue" | "submitted" | "accepted" | "rejected" | "cancelled";

interface EvidenceRequest {
  id: string;
  title: string;
  description: string | null;
  controlRef: string;
  controlId: string | null;
  /** [OP-495] The evidence that answers the request, once submitted. */
  evidenceId: string | null;
  requestedBy: string;
  requestedFromName: string | null;
  deadline: string | null;
  priority: "critical" | "high" | "medium" | "low";
  status: RequestStatus;
  responseNote: string | null;
}

interface EvidenceRequestDashboard {
  open: number;
  overdue: number;
  answered: number;
  avgResponseDays: number | null;
  requests: EvidenceRequest[];
}

const QUERY_KEY = ["controls", "evidence-requests"];

const SELECT_CLASS =
  "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function EvidenceRequestsPage() {
  return (
    <ModuleGate moduleKey="ics">
      <EvidenceRequestsInner />
    </ModuleGate>
  );
}

function EvidenceRequestsInner() {
  const t = useTranslations("icsAdvanced.evidenceRequestsPage");
  const { formatDate } = useDateFormat();
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<EvidenceRequest | null>(null);
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields `null` as
  // before.
  const { data = null, isPending: loading } =
    useQuery<EvidenceRequestDashboard | null>({
      queryKey: QUERY_KEY,
      queryFn: async () => {
        const res = await fetch("/api/v1/evidence-requests");
        if (!res.ok) return null;
        const json = await res.json();
        return (json.data ?? null) as EvidenceRequestDashboard | null;
      },
    });

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const requests = data?.requests ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-sm text-muted-foreground mt-1">{t("subtitle")}</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-2 h-4 w-4" />
          {t("requestEvidence")}
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <FileQuestion className="h-4 w-4 text-blue-600" />
              {t("kpi.open")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{data?.open ?? 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-red-600" />
              {t("kpi.overdue")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-red-600">
              {data?.overdue ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-green-600" />
              {t("kpi.answered")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-green-600">
              {data?.answered ?? 0}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Clock className="h-4 w-4 text-gray-600" />
              {t("kpi.avgResponseTime")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {data?.avgResponseDays != null
                ? t("kpi.days", { count: data.avgResponseDays })
                : "--"}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Requests List */}
      <Card>
        <CardHeader>
          <CardTitle>{t("listTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {requests.length === 0 ? (
            <div className="text-center py-8 space-y-3">
              <FileQuestion className="h-12 w-12 mx-auto text-muted-foreground" />
              <p className="text-muted-foreground">{t("empty")}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                      {t("columns.title")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                      {t("columns.control")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                      {t("columns.requestedBy")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                      {t("columns.deadline")}
                    </th>
                    <th className="px-4 py-3 text-center text-xs font-medium text-gray-500">
                      {t("columns.priority")}
                    </th>
                    <th className="px-4 py-3 text-center text-xs font-medium text-gray-500">
                      {t("columns.status")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {requests.map((req) => (
                    <tr key={req.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium">
                        <button
                          type="button"
                          className="text-left hover:underline"
                          onClick={() => setSelected(req)}
                        >
                          {req.title}
                        </button>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-gray-600">
                        {req.controlRef}
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        {req.requestedBy}
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        {req.deadline ? formatDate(req.deadline) : "--"}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <PriorityBadge priority={req.priority} />
                      </td>
                      <td className="px-4 py-3 text-center">
                        <RequestStatusBadge status={req.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <CreateEvidenceRequestDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
      />
      <EvidenceRequestDialog
        request={selected}
        onClose={() => setSelected(null)}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// [OP-472] Create dialog
// ---------------------------------------------------------------------------

function CreateEvidenceRequestDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("icsAdvanced.evidenceRequestsPage");
  const apiErrorMessage = useApiErrorMessage();
  const id = useId();
  const queryClient = useQueryClient();
  const users = usePickerOptions("users", open);
  const controls = usePickerOptions("controls", open);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(form: FormData) {
    setBusy(true);
    setError(null);
    const text = (k: string) => {
      const v = String(form.get(k) ?? "").trim();
      return v === "" ? undefined : v;
    };
    try {
      await sendJson("/api/v1/evidence-requests", "POST", {
        title: text("title"),
        description: text("description"),
        requestedFrom: text("requestedFrom"),
        controlId: text("controlId"),
        dueDate: text("dueDate"),
        priority: text("priority"),
      });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, t("form.error")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("requestEvidence")}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(new FormData(e.currentTarget));
          }}
        >
          <div>
            <label htmlFor={`${id}-title`} className="text-sm font-medium">
              {t("form.title")}
            </label>
            <Input id={`${id}-title`} name="title" required maxLength={500} />
          </div>
          <div>
            <label
              htmlFor={`${id}-description`}
              className="text-sm font-medium"
            >
              {t("form.description")}
            </label>
            <Textarea id={`${id}-description`} name="description" rows={3} />
          </div>
          <div>
            <label htmlFor={`${id}-from`} className="text-sm font-medium">
              {t("form.requestedFrom")}
            </label>
            <select
              id={`${id}-from`}
              name="requestedFrom"
              required
              className={SELECT_CLASS}
            >
              <option value="">{t("form.choose")}</option>
              {(users.data ?? []).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-control`} className="text-sm font-medium">
              {t("form.control")}
            </label>
            <select
              id={`${id}-control`}
              name="controlId"
              className={SELECT_CLASS}
            >
              <option value="">{t("form.none")}</option>
              {(controls.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${id}-due`} className="text-sm font-medium">
                {t("form.dueDate")}
              </label>
              <Input id={`${id}-due`} name="dueDate" type="date" />
            </div>
            <div>
              <label htmlFor={`${id}-priority`} className="text-sm font-medium">
                {t("columns.priority")}
              </label>
              <select
                id={`${id}-priority`}
                name="priority"
                defaultValue="medium"
                className={SELECT_CLASS}
              >
                {PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {t(`priority.${p}`)}
                  </option>
                ))}
              </select>
            </div>
          </div>
          {(users.isError || controls.isError) && (
            <p className="text-sm text-red-600">{t("form.optionsError")}</p>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("form.save")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// [OP-472] Request detail and workflow
// ---------------------------------------------------------------------------

type Step = "submitted" | "accepted" | "rejected" | "cancelled";

/** Steps the server allows from a (displayed) status. */
const NEXT_STEPS: Record<RequestStatus, Step[]> = {
  open: ["submitted", "cancelled"],
  overdue: ["submitted", "cancelled"],
  submitted: ["accepted", "rejected"],
  rejected: ["submitted", "cancelled"],
  accepted: [],
  cancelled: [],
};

function EvidenceRequestDialog({
  request,
  onClose,
}: {
  request: EvidenceRequest | null;
  onClose: () => void;
}) {
  const t = useTranslations("icsAdvanced.evidenceRequestsPage");
  const apiErrorMessage = useApiErrorMessage();
  const id = useId();
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [attachFile, setAttachFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setError(null);
    setNote("");
    setAttachFile(null);
    onClose();
  }

  // [OP-495] On submit, an attached file is uploaded as evidence of the
  // request's control first and linked to the answer.
  async function transition(requestId: string, step: Step) {
    let evidenceId: string | undefined;
    if (step === "submitted" && attachFile && request?.controlId) {
      try {
        evidenceId = await uploadEvidenceFile(
          { type: "control", id: request.controlId },
          attachFile,
        );
      } catch {
        throw new ApiRequestError(
          "/api/v1/evidence",
          0,
          t("detail.uploadError"),
        );
      }
    }
    return sendJson(
      `/api/v1/evidence-requests/${requestId}/transition`,
      "POST",
      {
        status: step,
        ...(note.trim() ? { responseNote: note.trim() } : {}),
        ...(evidenceId ? { evidenceId } : {}),
      },
    );
  }

  async function act(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      close();
    } catch (err) {
      setError(apiErrorMessage(err, t("form.error")));
    } finally {
      setBusy(false);
    }
  }

  const steps = request ? NEXT_STEPS[request.status] : [];
  const canRemind =
    request?.status === "open" ||
    request?.status === "overdue" ||
    request?.status === "rejected";

  return (
    <Dialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent>
        {request && (
          <>
            <DialogHeader>
              <DialogTitle>{request.title}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap gap-2">
                <RequestStatusBadge status={request.status} />
                <PriorityBadge priority={request.priority} />
              </div>
              <p className="whitespace-pre-wrap text-gray-700">
                {request.description ?? t("detail.noDescription")}
              </p>
              <p className="text-gray-500">
                {t("detail.assignee")}: {request.requestedFromName ?? "--"} ·{" "}
                {t("columns.requestedBy")}: {request.requestedBy || "--"}
              </p>
              {request.evidenceId && (
                <p>
                  <Link
                    href={`/controls/evidence/${request.evidenceId}`}
                    className="text-blue-700 hover:underline"
                  >
                    {t("detail.evidence")}
                  </Link>
                </p>
              )}
              {request.responseNote && (
                <div className="rounded-md bg-gray-50 p-3">
                  <p className="text-xs font-medium text-gray-500">
                    {t("detail.responseNote")}
                  </p>
                  <p className="whitespace-pre-wrap">{request.responseNote}</p>
                </div>
              )}
              {steps.length > 0 && (
                <div>
                  <label htmlFor={`${id}-note`} className="text-sm font-medium">
                    {t("detail.note")}
                  </label>
                  <Textarea
                    id={`${id}-note`}
                    rows={3}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder={t("detail.notePlaceholder")}
                  />
                </div>
              )}
              {steps.includes("submitted") && request.controlId && (
                <div>
                  <label htmlFor={`${id}-file`} className="text-sm font-medium">
                    {t("detail.attach")}
                  </label>
                  <input
                    id={`${id}-file`}
                    type="file"
                    className="mt-1 block w-full text-sm"
                    onChange={(e) => setAttachFile(e.target.files?.[0] ?? null)}
                  />
                  <p className="mt-1 text-xs text-gray-500">
                    {t("detail.attachHint")}
                  </p>
                </div>
              )}
              {error && <p className="text-red-600">{error}</p>}
              <div className="flex flex-wrap gap-2">
                {steps.map((step) => (
                  <Button
                    key={step}
                    size="sm"
                    variant={
                      step === "rejected" || step === "cancelled"
                        ? "outline"
                        : "default"
                    }
                    disabled={busy}
                    onClick={() => void act(() => transition(request.id, step))}
                  >
                    {t(`detail.actions.${step}`)}
                  </Button>
                ))}
                {canRemind && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void act(() =>
                        sendJson(
                          `/api/v1/evidence-requests/${request.id}/remind`,
                          "POST",
                        ),
                      )
                    }
                  >
                    {t("detail.actions.remind")}
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

const PRIORITIES = ["critical", "high", "medium", "low"] as const;
const REQUEST_STATUSES = [
  "open",
  "overdue",
  "submitted",
  "accepted",
  "rejected",
  "cancelled",
] as const;

function PriorityBadge({ priority }: { priority: string }) {
  const t = useTranslations("icsAdvanced.evidenceRequestsPage");
  const label = (PRIORITIES as readonly string[]).includes(priority)
    ? t(`priority.${priority}`)
    : priority;
  switch (priority) {
    case "critical":
      return (
        <Badge variant="destructive" className="gap-1">
          <ArrowUpCircle className="h-3 w-3" />
          {label}
        </Badge>
      );
    case "high":
      return (
        <Badge
          variant="destructive"
          className="bg-orange-100 text-orange-800 border-orange-300 gap-1"
        >
          {label}
        </Badge>
      );
    case "medium":
      return <Badge variant="secondary">{label}</Badge>;
    case "low":
      return <Badge variant="outline">{label}</Badge>;
    default:
      return <Badge variant="outline">{label}</Badge>;
  }
}

function RequestStatusBadge({ status }: { status: string }) {
  const t = useTranslations("icsAdvanced.evidenceRequestsPage");
  const label = (REQUEST_STATUSES as readonly string[]).includes(status)
    ? t(`status.${status}`)
    : status;
  switch (status) {
    case "open":
      return <Badge variant="default">{label}</Badge>;
    case "overdue":
      return <Badge variant="destructive">{label}</Badge>;
    case "submitted":
      return (
        <Badge
          variant="default"
          className="bg-blue-100 text-blue-800 border-blue-300"
        >
          {label}
        </Badge>
      );
    case "accepted":
      return (
        <Badge
          variant="default"
          className="bg-green-100 text-green-800 border-green-300"
        >
          {label}
        </Badge>
      );
    case "rejected":
      return <Badge variant="secondary">{label}</Badge>;
    default:
      return <Badge variant="outline">{label}</Badge>;
  }
}
