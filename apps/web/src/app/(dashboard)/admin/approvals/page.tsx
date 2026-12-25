"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Loader2,
  GitBranch,
  Plus,
  RefreshCcw,
  Pencil,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { USER_ROLES } from "@grc/shared";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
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
import {
  sendJson,
  useWorkflowEntities,
} from "@/components/admin-workflows/api";
import {
  Field,
  FormError,
  NativeSelect,
  UserMultiSelect,
  useEntityTypeLabel,
} from "@/components/admin-workflows/form-controls";
import { useApiErrorMessage } from "@/lib/api-error-message";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] Wave 6b. Hard-wired German
 * ("Entitaetstyp" with a transliterated umlaut). Switched to the new
 * `admin` namespace.
 *
 * [OP-470] The page had no API behind it and a create button without an
 * action. Workflows can now be created, edited, switched on and off and
 * deleted (a workflow requests have used is kept and can only be switched
 * off).
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ApprovalStepData {
  name: string;
  role?: string;
  approverIds: string[];
}

interface ApprovalWorkflow {
  id: string;
  name: string;
  description: string | null;
  type: "sequential" | "parallel";
  entityType: string | null;
  steps: ApprovalStepData[];
  stepsCount: number;
  active: boolean;
  createdAt: string;
}

interface WorkflowForm {
  id: string | null;
  name: string;
  description: string;
  workflowType: "sequential" | "parallel";
  entityType: string;
  steps: ApprovalStepData[];
}

function emptyForm(): WorkflowForm {
  return {
    id: null,
    name: "",
    description: "",
    workflowType: "sequential",
    entityType: "",
    steps: [{ name: "", role: "admin", approverIds: [] }],
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function workflowTypeBadgeClass(type: string): string {
  switch (type) {
    case "sequential":
      return "bg-blue-100 text-blue-800 border-blue-200 hover:bg-blue-100/80";
    case "parallel":
      return "bg-purple-100 text-purple-800 border-purple-200 hover:bg-purple-100/80";
    default:
      return "";
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ApprovalWorkflowsPage() {
  const apiErrorMessage = useApiErrorMessage();
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const { formatDate } = useDateFormat();
  const typeLabel = useEntityTypeLabel();
  const { data: entities = [] } = useWorkflowEntities();
  const [form, setForm] = useState<WorkflowForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const {
    data: workflows = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<ApprovalWorkflow[]>({
    queryKey: ["approvals", "workflows"],
    queryFn: () => fetchAllPages<ApprovalWorkflow>("/api/v1/approvals"),
  });

  const fetchWorkflows = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const openCreate = () => {
    setFormError(null);
    setForm(emptyForm());
  };

  const openEdit = (w: ApprovalWorkflow) => {
    setFormError(null);
    setForm({
      id: w.id,
      name: w.name,
      description: w.description ?? "",
      workflowType: w.type,
      entityType: w.entityType ?? "",
      steps: w.steps.map((s) => ({ ...s, approverIds: [...s.approverIds] })),
    });
  };

  const updateStep = (index: number, patch: Partial<ApprovalStepData>) => {
    setForm((f) =>
      f
        ? {
            ...f,
            steps: f.steps.map((s, i) =>
              i === index ? { ...s, ...patch } : s,
            ),
          }
        : f,
    );
  };

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setFormError(null);
    const steps = form.steps.map((s) => ({
      name: s.name,
      ...(s.role ? { role: s.role } : {}),
      approverIds: s.approverIds,
    }));
    const result = form.id
      ? await sendJson(`/api/v1/approvals/${form.id}`, "PATCH", {
          name: form.name,
          description: form.description || null,
          workflowType: form.workflowType,
          entityType: form.entityType || null,
          steps,
        })
      : await sendJson("/api/v1/approvals", "POST", {
          name: form.name,
          ...(form.description ? { description: form.description } : {}),
          workflowType: form.workflowType,
          ...(form.entityType ? { entityType: form.entityType } : {}),
          steps,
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

  const toggleActive = async (w: ApprovalWorkflow) => {
    setActionError(null);
    const result = await sendJson(`/api/v1/approvals/${w.id}`, "PATCH", {
      isActive: !w.active,
    });
    if (!result.ok)
      setActionError(
        apiErrorMessage(result.error, t("workflowForms.actionFailed")),
      );
    await refetch();
  };

  const remove = async (w: ApprovalWorkflow) => {
    if (!confirm(t("approvals.confirmDelete", { name: w.name }))) return;
    setActionError(null);
    const result = await sendJson(`/api/v1/approvals/${w.id}`, "DELETE");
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
            <GitBranch className="h-6 w-6" />
            {t("approvals.title")}
          </h1>
          <p className="text-muted-foreground mt-1">
            {t("approvals.description")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchWorkflows}
            disabled={isFetching}
          >
            <RefreshCcw
              className={`h-4 w-4 mr-2 ${isFetching ? "animate-spin" : ""}`}
            />
            {tCommon("actions.refresh")}
          </Button>
          <Link href="/admin/approvals/requests">
            <Button variant="outline" size="sm">
              {t("approvals.openRequests")}
            </Button>
          </Link>
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4 mr-2" />
            {t("approvals.create")}
          </Button>
        </div>
      </div>

      <FormError message={actionError} />

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : workflows.length > 0 ? (
        <div className="grid gap-4">
          {workflows.map((workflow) => (
            <Card key={workflow.id}>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <CardTitle className="text-base">{workflow.name}</CardTitle>
                    <Badge
                      variant="outline"
                      className={workflowTypeBadgeClass(workflow.type)}
                    >
                      {workflow.type === "sequential" ||
                      workflow.type === "parallel"
                        ? t(`approvals.type.${workflow.type}`)
                        : workflow.type}
                    </Badge>
                    {workflow.active ? (
                      <Badge
                        variant="outline"
                        className="bg-green-100 text-green-800 border-green-200 hover:bg-green-100/80"
                      >
                        {tCommon("status.active")}
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-100/80"
                      >
                        {tCommon("status.inactive")}
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={workflow.active}
                      aria-label={t("workflowForms.activeToggle")}
                      onCheckedChange={() => void toggleActive(workflow)}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={tCommon("actions.edit")}
                      onClick={() => openEdit(workflow)}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={tCommon("actions.delete")}
                      onClick={() => void remove(workflow)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex flex-wrap items-center gap-6 text-sm text-muted-foreground">
                  <span>
                    {t("approvals.entityType")}{" "}
                    <Badge variant="secondary">
                      {workflow.entityType
                        ? typeLabel(workflow.entityType)
                        : t("workflowForms.anyType")}
                    </Badge>
                  </span>
                  <span>
                    {t("approvals.steps")}{" "}
                    <span className="font-medium text-foreground">
                      {workflow.stepsCount}
                    </span>
                  </span>
                  <span>
                    {t("approvals.createdAt", {
                      value: formatDate(workflow.createdAt),
                    })}
                  </span>
                </div>
                {workflow.steps.length > 0 && (
                  <ol className="mt-2 list-decimal pl-5 text-sm">
                    {workflow.steps.map((s, i) => (
                      <li key={i}>
                        {s.name}
                        {s.role && (
                          <span className="text-muted-foreground">
                            {" "}
                            · {tCommon(`roles.${s.role}`)}
                          </span>
                        )}
                        {s.approverIds.length > 0 && (
                          <span className="text-muted-foreground">
                            {" "}
                            ·{" "}
                            {t("approvals.namedApprovers", {
                              count: s.approverIds.length,
                            })}
                          </span>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <GitBranch className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-1">{t("approvals.empty")}</h3>
            <p className="text-sm text-muted-foreground mb-4">
              {t("approvals.emptyHint")}
            </p>
            <Button size="sm" onClick={openCreate}>
              <Plus className="h-4 w-4 mr-2" />
              {t("approvals.create")}
            </Button>
          </CardContent>
        </Card>
      )}

      <Dialog
        open={form !== null}
        onOpenChange={(open) => !open && setForm(null)}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {form?.id ? t("approvals.edit") : t("approvals.create")}
            </DialogTitle>
            <DialogDescription>{t("approvals.formHint")}</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <Field label={t("workflowForms.name")} htmlFor="wf-name">
                <Input
                  id="wf-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </Field>
              <Field
                label={t("workflowForms.descriptionLabel")}
                htmlFor="wf-desc"
              >
                <Textarea
                  id="wf-desc"
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("approvals.typeLabel")} htmlFor="wf-type">
                  <NativeSelect
                    id="wf-type"
                    value={form.workflowType}
                    onChange={(v) =>
                      setForm({
                        ...form,
                        workflowType: v as WorkflowForm["workflowType"],
                      })
                    }
                    options={[
                      {
                        value: "sequential",
                        label: t("approvals.type.sequential"),
                      },
                      {
                        value: "parallel",
                        label: t("approvals.type.parallel"),
                      },
                    ]}
                  />
                </Field>
                <Field
                  label={t("workflowForms.entityType")}
                  htmlFor="wf-entity"
                >
                  <NativeSelect
                    id="wf-entity"
                    value={form.entityType}
                    placeholder={t("workflowForms.anyType")}
                    onChange={(v) => setForm({ ...form, entityType: v })}
                    options={entities.map((e) => ({
                      value: e.type,
                      label: typeLabel(e.type),
                    }))}
                  />
                </Field>
              </div>

              <div className="space-y-3">
                <p className="text-sm font-medium">
                  {t("approvals.stepsLabel")}
                </p>
                {form.steps.map((step, i) => (
                  <div key={i} className="space-y-2 rounded-md border p-3">
                    <div className="flex items-end gap-2">
                      <div className="flex-1">
                        <Field
                          label={t("approvals.stepName", { number: i + 1 })}
                          htmlFor={`wf-step-${i}`}
                        >
                          <Input
                            id={`wf-step-${i}`}
                            value={step.name}
                            onChange={(e) =>
                              updateStep(i, { name: e.target.value })
                            }
                          />
                        </Field>
                      </div>
                      <div className="flex-1">
                        <Field
                          label={t("approvals.stepRole")}
                          htmlFor={`wf-step-role-${i}`}
                        >
                          <NativeSelect
                            id={`wf-step-role-${i}`}
                            value={step.role ?? ""}
                            placeholder={t("workflowForms.nobody")}
                            onChange={(v) =>
                              updateStep(i, { role: v || undefined })
                            }
                            options={USER_ROLES.map((r) => ({
                              value: r,
                              label: tCommon(`roles.${r}`),
                            }))}
                          />
                        </Field>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t("approvals.removeStep")}
                        disabled={form.steps.length === 1}
                        onClick={() =>
                          setForm({
                            ...form,
                            steps: form.steps.filter((_, j) => j !== i),
                          })
                        }
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                    <UserMultiSelect
                      label={t("approvals.stepApprovers")}
                      value={step.approverIds}
                      onChange={(ids) => updateStep(i, { approverIds: ids })}
                    />
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={form.steps.length >= 20}
                  onClick={() =>
                    setForm({
                      ...form,
                      steps: [...form.steps, { name: "", approverIds: [] }],
                    })
                  }
                >
                  <Plus className="h-4 w-4 mr-1" />
                  {t("approvals.addStep")}
                </Button>
              </div>
              <FormError message={formError} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              {tCommon("actions.cancel")}
            </Button>
            <Button
              onClick={() => void save()}
              disabled={saving || !form?.name}
            >
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {tCommon("actions.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
