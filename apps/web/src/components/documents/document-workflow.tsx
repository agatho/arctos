"use client";

// [OP-514] The document release workflow on the document detail page. The
// API has long supported editing a document (PUT /documents/:id), moving it
// through its lifecycle (PUT /documents/:id/status) and a review/approval
// chain (GET/POST /documents/:id/approval-steps, POST .../decide), but no
// page called any of them: a document could be created, never released.
// Every action is offered only to the roles its route admits; a refusal
// (four-eyes principle, released content, not the assignee) is shown in the
// reader's language instead of being hidden.

import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useSession } from "next-auth/react";
import {
  CheckCircle2,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  ApiRequestError,
  apiErrorFromResponse,
  fetchAllPages,
} from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { useDateFormat } from "@/lib/format-date";
import {
  VALID_DOCUMENT_TRANSITIONS,
  type Document,
  type DocumentCategory,
  type DocumentStatus,
  type UserRole,
} from "@grc/shared";

// ---------------------------------------------------------------------------
// Roles — mirrors the withAuth(...) lists of the routes
// ---------------------------------------------------------------------------

// [OP-514] PUT /documents/:id, POST /approval-steps and POST .../decide.
// `ciso` is admitted to "dms" writes by the role-matrix fallback in
// lib/api.ts wherever risk_manager may write documents.
const EDIT_ROLES: ReadonlyArray<UserRole> = [
  "admin",
  "risk_manager",
  "control_owner",
  "dpo",
  "process_owner",
  "ciso",
];
// [OP-514] PUT /documents/:id/status (control_owner is not admitted there).
const STATUS_ROLES: ReadonlyArray<UserRole> = [
  "admin",
  "risk_manager",
  "dpo",
  "process_owner",
  "ciso",
];

const CATEGORIES: ReadonlyArray<DocumentCategory> = [
  "policy",
  "procedure",
  "guideline",
  "template",
  "record",
  "tom",
  "dpa",
  "bcp",
  "soa",
  "other",
];

// [OP-514] Same set as CONTENT_MUTABLE_STATUSES in
// lib/documents/download-policy.ts (server-only module, uses node:crypto):
// the PUT route answers 409 `document_released` for a content change in any
// other status.
const CONTENT_MUTABLE: ReadonlySet<string> = new Set(["draft", "in_review"]);

/** The roles the signed-in user holds in the current organisation. */
function useOrgRoles(): { userId: string | null; roles: Set<string> } {
  const { data: auth } = useSession();
  const currentOrgId =
    auth?.user?.currentOrgId ?? auth?.user?.roles?.[0]?.orgId;
  const roles = new Set<string>(
    (auth?.user?.roles ?? [])
      .filter((r) => r.orgId === currentOrgId)
      .map((r) => r.role),
  );
  return { userId: auth?.user?.id ?? null, roles };
}

function hasAny(roles: Set<string>, allowed: ReadonlyArray<UserRole>) {
  return allowed.some((r) => roles.has(r));
}

/** yyyy-mm-dd of an ISO timestamp in local time, for a date input. */
function toDayInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** ISO timestamp of a chosen day; noon keeps the day in every time zone. */
function fromDayInput(day: string): string | null {
  return day ? new Date(`${day}T12:00:00`).toISOString() : null;
}

interface UserOption {
  id: string;
  name?: string | null;
  email?: string | null;
}

/** Org members for the person pickers; an empty list when not readable. */
function useOrgUsers(enabled: boolean) {
  return useQuery<UserOption[]>({
    queryKey: ["users", "options"],
    queryFn: async () => {
      try {
        return await fetchAllPages<UserOption>("/api/v1/users");
      } catch {
        // [OP-514] The users route does not admit every role that may
        // edit a document; the pickers then offer the current values only.
        return [];
      }
    },
    enabled,
  });
}

function UserSelect({
  id,
  value,
  onChange,
  users,
  currentLabel,
  emptyLabel,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  users: UserOption[];
  currentLabel?: string | null;
  emptyLabel: string;
}) {
  const known = users.some((u) => u.id === value);
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
    >
      <option value="">{emptyLabel}</option>
      {value && !known && (
        <option value={value}>{currentLabel ?? value}</option>
      )}
      {users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.name ?? u.email ?? u.id}
        </option>
      ))}
    </select>
  );
}

// ---------------------------------------------------------------------------
// Header actions: edit + lifecycle transitions
// ---------------------------------------------------------------------------

export interface WorkflowDocument extends Document {
  ownerName?: string | null;
  reviewerName?: string | null;
  approverName?: string | null;
}

export function DocumentWorkflowActions({
  doc,
  onChanged,
}: {
  doc: WorkflowDocument;
  onChanged: () => void;
}) {
  const t = useTranslations("documents");
  const { roles } = useOrgRoles();
  const canEdit = hasAny(roles, EDIT_ROLES);
  const canChangeStatus = hasAny(roles, STATUS_ROLES);

  const [editOpen, setEditOpen] = useState(false);
  const [target, setTarget] = useState<DocumentStatus | null>(null);

  const targets = (VALID_DOCUMENT_TRANSITIONS[doc.status] ??
    []) as DocumentStatus[];

  if (!canEdit && !canChangeStatus) return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {canEdit && (
        <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
          <Pencil size={14} />
          {t("workflow.edit")}
        </Button>
      )}
      {canChangeStatus &&
        targets.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={
              s === "draft" || s === "archived" || s === "expired"
                ? "outline"
                : "default"
            }
            onClick={() => setTarget(s)}
          >
            {transitionLabel(t, doc.status, s)}
          </Button>
        ))}
      {editOpen && (
        <EditDocumentDialog
          doc={doc}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            onChanged();
          }}
        />
      )}
      {target && (
        <StatusTransitionDialog
          doc={doc}
          target={target}
          onClose={() => setTarget(null)}
          onDone={() => {
            setTarget(null);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

type Translator = ReturnType<typeof useTranslations>;

function transitionLabel(
  t: Translator,
  from: DocumentStatus,
  to: DocumentStatus,
): string {
  if (to === "draft") {
    return from === "archived" || from === "expired"
      ? t("workflow.actions.reopen")
      : t("workflow.actions.backToDraft");
  }
  return t(`workflow.actions.${to}`);
}

function StatusTransitionDialog({
  doc,
  target,
  onClose,
  onDone,
}: {
  doc: WorkflowDocument;
  target: DocumentStatus;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("documents");
  const apiErrorMessage = useApiErrorMessage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/documents/${doc.id}/status`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: target }),
      });
      if (!res.ok) throw await apiErrorFromResponse(res);
      toast.success(t("workflow.statusChanged"));
      onDone();
    } catch (err) {
      // [OP-514] The four-eyes refusal carries its own code; its sentence
      // lives next to the page's other document texts.
      if (err instanceof ApiRequestError && err.code === "four_eyes_approve") {
        setError(t("errors.fourEyesApprove"));
      } else if (
        err instanceof ApiRequestError &&
        err.code === "four_eyes_publish"
      ) {
        setError(t("errors.fourEyesPublish"));
      } else {
        setError(apiErrorMessage(err, t("workflow.statusError")));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{transitionLabel(t, doc.status, target)}</DialogTitle>
          <DialogDescription>
            {t("workflow.confirmText", {
              from: t(`status.${doc.status}`),
              to: t(`status.${target}`),
            })}
          </DialogDescription>
        </DialogHeader>
        {target === "in_review" && (
          <p className="text-xs text-gray-500">
            {t("workflow.hints.in_review")}
          </p>
        )}
        {(target === "approved" || target === "published") && (
          <p className="text-xs text-gray-500">
            {t("workflow.hints.fourEyes")}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t("workflow.cancel")}
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy && <Loader2 size={14} className="animate-spin" />}
            {t("workflow.confirm")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditDocumentDialog({
  doc,
  onClose,
  onSaved,
}: {
  doc: WorkflowDocument;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("documents");
  const apiErrorMessage = useApiErrorMessage();
  const ids = useId();
  const { data: users = [] } = useOrgUsers(true);
  const contentMutable = CONTENT_MUTABLE.has(doc.status);

  const initial = {
    title: doc.title,
    content: doc.content ?? "",
    category: doc.category,
    ownerId: doc.ownerId ?? "",
    reviewerId: doc.reviewerId ?? "",
    approverId: doc.approverId ?? "",
    reviewDate: toDayInput(doc.reviewDate),
    expiresAt: toDayInput(doc.expiresAt),
    requiresAcknowledgment: doc.requiresAcknowledgment,
  };
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof typeof initial>(
    key: K,
    value: (typeof initial)[K],
  ) => setForm((f) => ({ ...f, [key]: value }));

  const save = async () => {
    if (!form.title.trim()) {
      setError(t("form.titleRequired"));
      return;
    }
    // [OP-514] Only changed fields are sent: an unchanged content must not
    // create a version, and must not be refused for a released document.
    const body: Record<string, unknown> = {};
    if (form.title !== initial.title) body.title = form.title.trim();
    if (contentMutable && form.content !== initial.content)
      body.content = form.content;
    if (form.category !== initial.category) body.category = form.category;
    for (const key of ["ownerId", "reviewerId", "approverId"] as const) {
      if (form[key] !== initial[key]) body[key] = form[key] || null;
    }
    for (const key of ["reviewDate", "expiresAt"] as const) {
      if (form[key] !== initial[key]) body[key] = fromDayInput(form[key]);
    }
    if (form.requiresAcknowledgment !== initial.requiresAcknowledgment)
      body.requiresAcknowledgment = form.requiresAcknowledgment;

    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/documents/${doc.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw await apiErrorFromResponse(res);
      toast.success(t("workflow.saved"));
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, t("workflow.saveError")));
    } finally {
      setBusy(false);
    }
  };

  const none = t("workflow.notAssigned");

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("workflow.editTitle")}</DialogTitle>
          <DialogDescription>{doc.title}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <Label htmlFor={`${ids}-title`}>{t("form.title")}</Label>
            <Input
              id={`${ids}-title`}
              value={form.title}
              maxLength={500}
              onChange={(e) => set("title", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor={`${ids}-content`}>{t("form.content")}</Label>
            <Textarea
              id={`${ids}-content`}
              rows={8}
              value={form.content}
              disabled={!contentMutable}
              onChange={(e) => set("content", e.target.value)}
            />
            {!contentMutable && (
              <p className="mt-1 text-xs text-gray-500">
                {t("workflow.contentLocked")}
              </p>
            )}
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <Label htmlFor={`${ids}-category`}>{t("form.category")}</Label>
              <select
                id={`${ids}-category`}
                value={form.category}
                onChange={(e) =>
                  set("category", e.target.value as DocumentCategory)
                }
                className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(`category.${c}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label htmlFor={`${ids}-owner`}>{t("form.owner")}</Label>
              <UserSelect
                id={`${ids}-owner`}
                value={form.ownerId}
                onChange={(v) => set("ownerId", v)}
                users={users}
                currentLabel={doc.ownerName}
                emptyLabel={none}
              />
            </div>
            <div>
              <Label htmlFor={`${ids}-reviewer`}>{t("form.reviewer")}</Label>
              <UserSelect
                id={`${ids}-reviewer`}
                value={form.reviewerId}
                onChange={(v) => set("reviewerId", v)}
                users={users}
                currentLabel={doc.reviewerName}
                emptyLabel={none}
              />
            </div>
            <div>
              <Label htmlFor={`${ids}-approver`}>{t("form.approver")}</Label>
              <UserSelect
                id={`${ids}-approver`}
                value={form.approverId}
                onChange={(v) => set("approverId", v)}
                users={users}
                currentLabel={doc.approverName}
                emptyLabel={none}
              />
            </div>
            <div>
              <Label htmlFor={`${ids}-review`}>{t("form.reviewDate")}</Label>
              <Input
                id={`${ids}-review`}
                type="date"
                value={form.reviewDate}
                onChange={(e) => set("reviewDate", e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor={`${ids}-expires`}>{t("form.expiresAt")}</Label>
              <Input
                id={`${ids}-expires`}
                type="date"
                value={form.expiresAt}
                onChange={(e) => set("expiresAt", e.target.value)}
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              id={`${ids}-ack`}
              type="checkbox"
              checked={form.requiresAcknowledgment}
              onChange={(e) => set("requiresAcknowledgment", e.target.checked)}
              className="h-4 w-4 rounded border-gray-300"
            />
            <Label htmlFor={`${ids}-ack`}>
              {t("form.requiresAcknowledgment")}
            </Label>
          </div>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t("workflow.cancel")}
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 size={14} className="animate-spin" />}
            {t("workflow.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Approval steps
// ---------------------------------------------------------------------------

type StepType = "review" | "approval";
type StepStatus = "pending" | "completed" | "rejected";

interface ApprovalStep {
  id: string;
  stepOrder: number;
  stepType: StepType;
  assigneeUserId: string;
  assigneeName: string | null;
  assigneeEmail: string | null;
  status: StepStatus;
  decision: "approved" | "rejected" | null;
  comment: string | null;
  decidedAt: string | null;
}

const STEP_STATUS_CLASS: Record<StepStatus, string> = {
  pending: "bg-yellow-100 text-yellow-800 border-yellow-200",
  completed: "bg-emerald-100 text-emerald-800 border-emerald-200",
  rejected: "bg-red-100 text-red-800 border-red-200",
};

export function DocumentApprovalSteps({
  doc,
  onChanged,
}: {
  doc: WorkflowDocument;
  onChanged: () => void;
}) {
  const t = useTranslations("documents");
  const { formatDate } = useDateFormat();
  const { userId, roles } = useOrgRoles();
  const canWrite = hasAny(roles, EDIT_ROLES);
  const isAdmin = roles.has("admin");
  // [OP-514] A new workflow belongs to a document that is still being
  // prepared; the decide route only auto-approves from draft/in_review.
  const canDefine =
    canWrite && (doc.status === "draft" || doc.status === "in_review");

  const {
    data: steps = [],
    isPending,
    isError,
    refetch,
  } = useQuery<ApprovalStep[]>({
    queryKey: ["documents", doc.id, "approval-steps"],
    queryFn: async () => {
      const res = await fetch(`/api/v1/documents/${doc.id}/approval-steps`);
      if (!res.ok) throw await apiErrorFromResponse(res);
      return ((await res.json()) as { data: ApprovalStep[] }).data ?? [];
    },
  });

  const [defineOpen, setDefineOpen] = useState(false);
  const [deciding, setDeciding] = useState<ApprovalStep | null>(null);

  const changed = () => {
    void refetch();
    onChanged();
  };

  if (!isPending && !isError && steps.length === 0 && !canDefine) return null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-sm">{t("workflow.steps.title")}</CardTitle>
        {canDefine && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setDefineOpen(true)}
          >
            <ListChecks size={14} />
            {t("workflow.steps.define")}
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {isPending ? (
          <Loader2 size={16} className="animate-spin text-gray-400" />
        ) : isError ? (
          <p className="text-xs text-red-600">
            {t("workflow.steps.loadError")}
          </p>
        ) : steps.length === 0 ? (
          <p className="text-xs text-gray-500">{t("workflow.steps.empty")}</p>
        ) : (
          steps.map((s) => {
            const mayDecide =
              canWrite &&
              s.status === "pending" &&
              (s.assigneeUserId === userId || isAdmin);
            return (
              <div
                key={s.id}
                className="rounded-md border border-gray-200 px-3 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-gray-900">
                    {t("workflow.steps.order", { n: s.stepOrder })} ·{" "}
                    {t(`workflow.steps.type.${s.stepType}`)}
                  </span>
                  <Badge
                    variant="outline"
                    className={STEP_STATUS_CLASS[s.status]}
                  >
                    {t(`workflow.steps.status.${s.status}`)}
                  </Badge>
                </div>
                <p className="text-xs text-gray-600">
                  {s.assigneeName ?? s.assigneeEmail ?? s.assigneeUserId}
                </p>
                {s.decidedAt && (
                  <p className="text-xs text-gray-500">
                    {t("workflow.steps.decidedAt", {
                      date: formatDate(s.decidedAt),
                    })}
                  </p>
                )}
                {s.comment && (
                  <p className="mt-1 text-xs text-gray-600 whitespace-pre-wrap">
                    {s.comment}
                  </p>
                )}
                {mayDecide && (
                  <Button
                    size="sm"
                    className="mt-2"
                    onClick={() => setDeciding(s)}
                  >
                    {t("workflow.steps.decide")}
                  </Button>
                )}
              </div>
            );
          })
        )}
      </CardContent>
      {defineOpen && (
        <DefineStepsDialog
          docId={doc.id}
          existing={steps}
          onClose={() => setDefineOpen(false)}
          onSaved={() => {
            setDefineOpen(false);
            changed();
          }}
        />
      )}
      {deciding && (
        <DecideStepDialog
          docId={doc.id}
          step={deciding}
          onClose={() => setDeciding(null)}
          onDone={() => {
            setDeciding(null);
            changed();
          }}
        />
      )}
    </Card>
  );
}

interface DraftStep {
  key: number;
  stepType: StepType;
  assigneeUserId: string;
}

function DefineStepsDialog({
  docId,
  existing,
  onClose,
  onSaved,
}: {
  docId: string;
  existing: ApprovalStep[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("documents");
  const apiErrorMessage = useApiErrorMessage();
  const ids = useId();
  const { data: users = [] } = useOrgUsers(true);
  const [rows, setRows] = useState<DraftStep[]>(() =>
    existing.length > 0
      ? existing.map((s, i) => ({
          key: i,
          stepType: s.stepType,
          assigneeUserId: s.assigneeUserId,
        }))
      : [{ key: 0, stepType: "review", assigneeUserId: "" }],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (key: number, patch: Partial<DraftStep>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async () => {
    if (rows.length === 0 || rows.some((r) => !r.assigneeUserId)) {
      setError(t("workflow.steps.assigneeRequired"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/documents/${docId}/approval-steps`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          steps: rows.map((r, i) => ({
            stepOrder: i + 1,
            stepType: r.stepType,
            assigneeUserId: r.assigneeUserId,
          })),
        }),
      });
      if (!res.ok) throw await apiErrorFromResponse(res);
      toast.success(t("workflow.steps.defineSaved"));
      onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, t("workflow.steps.defineError")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("workflow.steps.define")}</DialogTitle>
          <DialogDescription>
            {t("workflow.steps.defineHint")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          {rows.map((r, i) => (
            <div key={r.key} className="flex items-end gap-2">
              <span className="pb-2 text-xs font-mono text-gray-500">
                {i + 1}.
              </span>
              <div className="w-36">
                <Label htmlFor={`${ids}-type-${r.key}`}>
                  {t("workflow.steps.stepType")}
                </Label>
                <select
                  id={`${ids}-type-${r.key}`}
                  value={r.stepType}
                  onChange={(e) =>
                    update(r.key, { stepType: e.target.value as StepType })
                  }
                  className="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-2 text-sm"
                >
                  <option value="review">
                    {t("workflow.steps.type.review")}
                  </option>
                  <option value="approval">
                    {t("workflow.steps.type.approval")}
                  </option>
                </select>
              </div>
              <div className="flex-1">
                <Label htmlFor={`${ids}-user-${r.key}`}>
                  {t("workflow.steps.assignee")}
                </Label>
                <UserSelect
                  id={`${ids}-user-${r.key}`}
                  value={r.assigneeUserId}
                  onChange={(v) => update(r.key, { assigneeUserId: v })}
                  users={users}
                  currentLabel={
                    existing.find((s) => s.assigneeUserId === r.assigneeUserId)
                      ?.assigneeName
                  }
                  emptyLabel={t("workflow.steps.selectAssignee")}
                />
              </div>
              <Button
                variant="ghost"
                size="sm"
                disabled={rows.length === 1}
                onClick={() =>
                  setRows((rs) => rs.filter((x) => x.key !== r.key))
                }
                title={t("workflow.steps.removeStep")}
                aria-label={t("workflow.steps.removeStep")}
              >
                <Trash2 size={14} className="text-red-500" />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            disabled={rows.length >= 20}
            onClick={() =>
              setRows((rs) => [
                ...rs,
                {
                  key: Math.max(-1, ...rs.map((x) => x.key)) + 1,
                  stepType: "approval",
                  assigneeUserId: "",
                },
              ])
            }
          >
            <Plus size={14} />
            {t("workflow.steps.addStep")}
          </Button>
          {error && (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t("workflow.cancel")}
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 size={14} className="animate-spin" />}
            {t("workflow.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DecideStepDialog({
  docId,
  step,
  onClose,
  onDone,
}: {
  docId: string;
  step: ApprovalStep;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useTranslations("documents");
  const apiErrorMessage = useApiErrorMessage();
  const ids = useId();
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const decide = async (decision: "approved" | "rejected") => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/documents/${docId}/approval-steps/${step.id}/decide`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            ...(comment.trim() ? { comment: comment.trim() } : {}),
          }),
        },
      );
      if (!res.ok) throw await apiErrorFromResponse(res);
      toast.success(t("workflow.steps.decided"));
      onDone();
    } catch (err) {
      setError(apiErrorMessage(err, t("workflow.steps.decideError")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("workflow.steps.decide")}</DialogTitle>
          <DialogDescription>
            {t("workflow.steps.order", { n: step.stepOrder })} ·{" "}
            {t(`workflow.steps.type.${step.stepType}`)}
          </DialogDescription>
        </DialogHeader>
        <div>
          <Label htmlFor={`${ids}-comment`}>
            {t("workflow.steps.comment")}
          </Label>
          <Textarea
            id={`${ids}-comment`}
            rows={4}
            maxLength={2000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={t("workflow.steps.commentPlaceholder")}
          />
          <p className="mt-1 text-xs text-gray-500">
            {t("workflow.steps.rejectHint")}
          </p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {t("workflow.cancel")}
          </Button>
          <Button
            variant="outline"
            onClick={() => decide("rejected")}
            disabled={busy}
          >
            <XCircle size={14} className="text-red-500" />
            {t("workflow.steps.reject")}
          </Button>
          <Button onClick={() => decide("approved")} disabled={busy}>
            <CheckCircle2 size={14} />
            {t("workflow.steps.approve")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
