"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `reporting.narrativeBuilderPage` now.
// [OP-474] Reads and writes /api/v1/reports/narrative-templates: templates
// with {{TOKEN}} placeholders, published, rendered with live values into
// instances that are approved and published.

import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  RefreshCcw,
  Languages,
  Hash,
  BookOpen,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { fetchAllPages } from "@/lib/api-client";
import { useDateFormat } from "@/lib/format-date";
import { NARRATIVE_CATEGORIES } from "@grc/shared";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type TemplateStatus = "draft" | "published" | "archived";

interface NarrativeTemplate {
  id: string;
  name: string;
  description: string | null;
  category: string;
  language: string;
  placeholderCount: number;
  version: number;
  status: TemplateStatus;
  content: string;
  contentPreview: string;
  placeholderTokens: string[];
  updatedAt: string;
}

interface NarrativeInstance {
  id: string;
  renderedContent: string | null;
  status: "draft" | "rendered" | "approved" | "published";
  createdAt: string;
  dataSnapshot: { templateVersion?: number } | null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const API = "/api/v1/reports/narrative-templates";

const statusColors: Record<string, string> = {
  draft: "bg-yellow-100 text-yellow-800",
  published: "bg-green-100 text-green-800",
  archived: "bg-gray-100 text-gray-800",
};

const STATUSES: readonly string[] = ["draft", "published", "archived"];

const categoryColors: Record<string, string> = {
  executive_summary: "bg-blue-100 text-blue-800",
  risk_section: "bg-red-100 text-red-800",
  control_section: "bg-indigo-100 text-indigo-800",
  compliance_section: "bg-purple-100 text-purple-800",
  audit_section: "bg-orange-100 text-orange-800",
  general: "bg-gray-100 text-gray-800",
};

const CATEGORIES: readonly string[] = NARRATIVE_CATEGORIES;

const NEXT_STATUS: Record<TemplateStatus, readonly TemplateStatus[]> = {
  draft: ["published"],
  published: ["draft", "archived"],
  archived: ["draft"],
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function NarrativeBuilderPage() {
  return (
    <ModuleGate moduleKey="reporting">
      <NarrativeBuilderInner />
    </ModuleGate>
  );
}

function NarrativeBuilderInner() {
  const t = useTranslations("reporting.narrativeBuilderPage");
  const sendJson = useSendJson();
  const ta = useTranslations("actions");
  const { formatDate } = useDateFormat();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<
    { kind: "create" } | { kind: "edit"; template: NarrativeTemplate } | null
  >(null);
  const [renderingsOf, setRenderingsOf] = useState<NarrativeTemplate | null>(
    null,
  );
  // Unknown values from the API are shown as they are.
  const statusLabel = (status: string) =>
    STATUSES.includes(status) ? t(`status.${status}`) : status;
  const categoryLabel = (category: string) =>
    CATEGORIES.includes(category) ? t(`category.${category}`) : category;
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const {
    data: templates = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<NarrativeTemplate[]>({
    queryKey: ["reports", "narrative-templates"],
    queryFn: () => fetchAllPages<NarrativeTemplate>(API),
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: ["reports", "narrative-templates"],
    });

  const setStatus = async (tpl: NarrativeTemplate, status: TemplateStatus) => {
    const problem = await sendJson(
      `${API}/${tpl.id}/status`,
      "POST",
      { status },
      t("errors.generic"),
    );
    if (problem) toast.error(problem);
    await invalidate();
  };

  const fields: FormFieldSpec[] = [
    { name: "name", label: t("form.name"), type: "text", required: true },
    { name: "description", label: t("form.description"), type: "text" },
    {
      name: "category",
      label: t("form.category"),
      type: "select",
      required: true,
      options: CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) })),
    },
    {
      name: "language",
      label: t("form.language"),
      type: "select",
      required: true,
      options: [
        { value: "de", label: t("language.de") },
        { value: "en", label: t("language.en") },
      ],
    },
    {
      name: "content",
      label: t("form.content"),
      type: "textarea",
      hint: t("form.contentHint"),
    },
  ];

  const body = (v: Record<string, string>) => ({
    name: v.name,
    description: v.description || undefined,
    category: v.category,
    language: v.language,
    content: v.content ?? "",
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t("title")}</h1>
          <p className="mt-1 text-sm text-gray-500">{t("subtitle")}</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            disabled={isFetching}
          >
            <RefreshCcw
              className={`h-4 w-4 mr-2 ${isFetching ? "animate-spin" : ""}`}
            />
            {t("refresh")}
          </Button>
          <Button onClick={() => setDialog({ kind: "create" })}>
            <Plus className="mr-2 h-4 w-4" />
            {t("createTemplate")}
          </Button>
        </div>
      </div>

      {/* Template Cards */}
      {templates.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12 text-sm text-gray-400">
            <BookOpen className="mb-3 h-10 w-10" />
            <p className="font-medium text-gray-500">{t("empty.title")}</p>
            <p className="mt-1 text-gray-400">{t("empty.hint")}</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {templates.map((tpl) => (
            <Card key={tpl.id} className="hover:shadow-md transition-shadow">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <CardTitle className="text-base font-semibold">
                    {tpl.name}
                  </CardTitle>
                  <Badge
                    className={
                      statusColors[tpl.status] ?? "bg-gray-100 text-gray-800"
                    }
                  >
                    {statusLabel(tpl.status)}
                  </Badge>
                </div>
                <CardDescription className="flex items-center gap-3 mt-1">
                  <span className="flex items-center gap-1">
                    <Badge
                      variant="secondary"
                      className={`text-xs ${categoryColors[tpl.category] ?? ""}`}
                    >
                      {categoryLabel(tpl.category)}
                    </Badge>
                  </span>
                  <span className="flex items-center gap-1 text-xs text-gray-500">
                    <Languages className="h-3 w-3" />
                    {tpl.language === "de"
                      ? t("language.de")
                      : t("language.en")}
                  </span>
                  <span className="flex items-center gap-1 text-xs text-gray-500">
                    {t("version", { version: tpl.version })}
                  </span>
                </CardDescription>
              </CardHeader>
              <CardContent>
                {/* Content Preview */}
                <p className="text-sm text-gray-600 line-clamp-3 mb-3">
                  {tpl.contentPreview}
                </p>

                {/* Placeholder Tokens */}
                <div className="flex flex-wrap gap-1.5">
                  {tpl.placeholderTokens.slice(0, 5).map((token) => (
                    <span
                      key={token}
                      className="inline-flex items-center rounded bg-amber-50 border border-amber-200 px-2 py-0.5 font-mono text-xs text-amber-700"
                    >
                      {`{{${token}}}`}
                    </span>
                  ))}
                  {tpl.placeholderTokens.length > 5 && (
                    <span className="text-xs text-gray-400">
                      {t("moreTokens", {
                        count: tpl.placeholderTokens.length - 5,
                      })}
                    </span>
                  )}
                </div>

                {/* Meta Row */}
                <div className="mt-3 flex items-center justify-between text-xs text-gray-400">
                  <span className="flex items-center gap-1">
                    <Hash className="h-3 w-3" />
                    {t("placeholderCount", { count: tpl.placeholderCount })}
                  </span>
                  <span>{formatDate(tpl.updatedAt)}</span>
                </div>

                <div className="mt-4 flex flex-wrap gap-1">
                  {tpl.status === "draft" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDialog({ kind: "edit", template: tpl })}
                    >
                      {ta("edit")}
                    </Button>
                  )}
                  {NEXT_STATUS[tpl.status]?.map((to) => (
                    <Button
                      key={to}
                      size="sm"
                      variant="outline"
                      onClick={() => setStatus(tpl, to)}
                    >
                      {t(`transition.${tpl.status}_${to}`)}
                    </Button>
                  ))}
                  {tpl.status !== "draft" && (
                    <Button size="sm" onClick={() => setRenderingsOf(tpl)}>
                      {t("actions.renderings")}
                    </Button>
                  )}
                  {tpl.status === "draft" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600"
                      onClick={async () => {
                        if (!window.confirm(t("confirmDelete"))) return;
                        const problem = await sendJson(
                          `${API}/${tpl.id}`,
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
          ))}
        </div>
      )}

      <RecordFormDialog
        key={dialog?.kind === "edit" ? dialog.template.id : "create"}
        open={dialog !== null}
        onOpenChange={(o) => !o && setDialog(null)}
        title={
          dialog?.kind === "edit" ? t("dialogs.editTitle") : t("createTemplate")
        }
        fields={fields}
        initial={
          dialog?.kind === "edit"
            ? {
                name: dialog.template.name,
                description: dialog.template.description ?? "",
                category: dialog.template.category,
                language: dialog.template.language,
                content: dialog.template.content,
              }
            : { category: "general", language: "de" }
        }
        submitLabel={dialog?.kind === "edit" ? ta("save") : ta("create")}
        cancelLabel={ta("cancel")}
        onSubmit={async (v) => {
          const problem =
            dialog?.kind === "edit"
              ? await sendJson(
                  `${API}/${dialog.template.id}`,
                  "PUT",
                  body(v),
                  t("errors.generic"),
                )
              : await sendJson(API, "POST", body(v), t("errors.generic"));
          if (!problem) await invalidate();
          return problem;
        }}
      />

      {renderingsOf && (
        <RenderingsDialog
          template={renderingsOf}
          onClose={() => setRenderingsOf(null)}
        />
      )}
    </div>
  );
}

function RenderingsDialog({
  template,
  onClose,
}: {
  template: NarrativeTemplate;
  onClose: () => void;
}) {
  const t = useTranslations("reporting.narrativeBuilderPage");
  const sendJson = useSendJson();
  const { formatDateTime } = useDateFormat();
  const queryClient = useQueryClient();
  const key = ["reports", "narrative-templates", template.id, "instances"];
  const { data: instances = [], isPending } = useQuery<NarrativeInstance[]>({
    queryKey: key,
    queryFn: () =>
      fetchAllPages<NarrativeInstance>(`${API}/${template.id}/instances`),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });

  const render = async () => {
    // On failure the server lists the placeholders without a value.
    const problem = await sendJson(
      `${API}/${template.id}/render`,
      "POST",
      {},
      t("errors.generic"),
    );
    if (problem) toast.error(problem);
    await refresh();
  };

  const advance = async (inst: NarrativeInstance, status: string) => {
    const problem = await sendJson(
      `${API}/${template.id}/instances/${inst.id}`,
      "PATCH",
      { status },
      t("errors.generic"),
    );
    if (problem) toast.error(problem);
    await refresh();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{template.name}</DialogTitle>
        </DialogHeader>
        {template.status === "published" && (
          <Button size="sm" onClick={render} className="w-fit">
            {t("actions.render")}
          </Button>
        )}
        {isPending ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        ) : instances.length === 0 ? (
          <p className="text-sm text-gray-500">{t("noRenderings")}</p>
        ) : (
          <div className="space-y-4">
            {instances.map((inst) => (
              <div key={inst.id} className="rounded-md border p-3">
                <div className="mb-2 flex items-center justify-between text-xs text-gray-500">
                  <span>
                    {formatDateTime(inst.createdAt)} ·{" "}
                    {t("version", {
                      version: inst.dataSnapshot?.templateVersion ?? "-",
                    })}
                  </span>
                  <Badge variant="outline">
                    {t(`instanceStatus.${inst.status}`)}
                  </Badge>
                </div>
                <p className="whitespace-pre-wrap text-sm text-gray-800">
                  {inst.renderedContent}
                </p>
                <div className="mt-2 flex gap-1">
                  {inst.status === "rendered" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => advance(inst, "approved")}
                    >
                      {t("actions.approve")}
                    </Button>
                  )}
                  {inst.status === "approved" && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => advance(inst, "published")}
                    >
                      {t("actions.publishText")}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
