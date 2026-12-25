"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `reporting.placeholdersPage` now.
// [OP-474] Reads and writes /api/v1/reports/placeholders. A placeholder takes
// its value from a static text, the organisation's master data, a live count
// or today's date; the server resolves it for this list and for rendering.

import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, RefreshCcw, Code2, Tag } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  RecordFormDialog,
  useSendJson,
  type FormFieldSpec,
} from "@/components/reporting/record-form-dialog";
import { fetchJson } from "@/lib/api-client";
import {
  PLACEHOLDER_CATEGORIES,
  PLACEHOLDER_DATE_FORMATS,
  PLACEHOLDER_ENTITY_COUNTS,
  PLACEHOLDER_ORG_FIELDS,
  PLACEHOLDER_SOURCE_TYPES,
} from "@grc/shared";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Placeholder {
  id: string;
  token: string;
  label: string;
  description: string | null;
  category: string;
  source: string;
  sourceType: string;
  sourceField: string | null;
  staticValue: string | null;
  formatPattern: string | null;
  isActive: boolean;
  currentValue: string | null;
  error: string | null;
  status: "active" | "inactive" | "error";
  updatedAt: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const API = "/api/v1/reports/placeholders";

const statusColors: Record<string, string> = {
  active: "bg-green-100 text-green-800",
  inactive: "bg-gray-100 text-gray-800",
  error: "bg-red-100 text-red-800",
};

const STATUSES: readonly string[] = ["active", "inactive", "error"];

const CATEGORIES: readonly string[] = PLACEHOLDER_CATEGORIES;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function PlaceholdersPage() {
  return (
    <ModuleGate moduleKey="reporting">
      <PlaceholdersInner />
    </ModuleGate>
  );
}

function PlaceholdersInner() {
  const t = useTranslations("reporting.placeholdersPage");
  const sendJson = useSendJson();
  const ta = useTranslations("actions");
  const queryClient = useQueryClient();
  const [categoryFilter, setCategoryFilter] = useState<string>("");
  const [dialog, setDialog] = useState<
    { kind: "create" } | { kind: "edit"; placeholder: Placeholder } | null
  >(null);

  // Unknown values from the API are shown as they are.
  const statusLabel = (status: string) =>
    STATUSES.includes(status) ? t(`status.${status}`) : status;
  const categoryLabel = (category: string) =>
    CATEGORIES.includes(category) ? t(`category.${category}`) : category;
  const sourceLabel = (ph: Placeholder) => {
    const type = t.has(`sourceType.${ph.sourceType}`)
      ? t(`sourceType.${ph.sourceType}`)
      : ph.sourceType;
    const field =
      ph.sourceField && t.has(`sourceField.${ph.sourceField}`)
        ? t(`sourceField.${ph.sourceField}`)
        : ph.sourceField;
    return field ? `${type}: ${field}` : type;
  };

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`); the category filter is part of the key.
  const {
    data: placeholders = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<Placeholder[]>({
    queryKey: ["reports", "placeholders", categoryFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (categoryFilter) params.set("category", categoryFilter);
      return (await fetchJson<{ data: Placeholder[] }>(`${API}?${params}`))
        .data;
    },
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["reports", "placeholders"] });

  const fields: FormFieldSpec[] = [
    {
      name: "token",
      label: t("form.token"),
      type: "text",
      required: true,
      hint: t("form.tokenHint"),
    },
    { name: "label", label: t("form.label"), type: "text", required: true },
    { name: "description", label: t("form.description"), type: "text" },
    {
      name: "category",
      label: t("form.category"),
      type: "select",
      required: true,
      options: CATEGORIES.map((c) => ({ value: c, label: categoryLabel(c) })),
    },
    {
      name: "sourceType",
      label: t("form.sourceType"),
      type: "select",
      required: true,
      options: PLACEHOLDER_SOURCE_TYPES.map((s) => ({
        value: s,
        label: t(`sourceType.${s}`),
      })),
    },
    {
      name: "staticValue",
      label: t("form.staticValue"),
      type: "textarea",
      visible: (v) => v.sourceType === "static",
    },
    {
      name: "orgField",
      label: t("form.orgField"),
      type: "select",
      options: PLACEHOLDER_ORG_FIELDS.map((f) => ({
        value: f,
        label: t(`sourceField.${f}`),
      })),
      visible: (v) => v.sourceType === "organization_field",
    },
    {
      name: "countField",
      label: t("form.countField"),
      type: "select",
      options: PLACEHOLDER_ENTITY_COUNTS.map((f) => ({
        value: f,
        label: t(`sourceField.${f}`),
      })),
      visible: (v) => v.sourceType === "entity_count",
    },
    {
      name: "formatPattern",
      label: t("form.formatPattern"),
      type: "select",
      options: PLACEHOLDER_DATE_FORMATS.map((f) => ({
        value: f,
        label: f === "quarter" ? t("form.quarterFormat") : f,
      })),
      visible: (v) => v.sourceType === "current_date",
    },
  ];

  const body = (v: Record<string, string>) => ({
    token: (v.token ?? "").trim().toUpperCase(),
    label: v.label,
    description: v.description || null,
    category: v.category,
    sourceType: v.sourceType,
    sourceField:
      v.sourceType === "organization_field"
        ? v.orgField || null
        : v.sourceType === "entity_count"
          ? v.countField || null
          : null,
    staticValue: v.sourceType === "static" ? v.staticValue || null : null,
    formatPattern:
      v.sourceType === "current_date" ? v.formatPattern || null : null,
  });

  const initialFor = (ph: Placeholder): Record<string, string> => ({
    token: ph.token,
    label: ph.label,
    description: ph.description ?? "",
    category: ph.category,
    sourceType: ph.sourceType,
    staticValue: ph.staticValue ?? "",
    orgField:
      ph.sourceType === "organization_field" ? (ph.sourceField ?? "") : "",
    countField: ph.sourceType === "entity_count" ? (ph.sourceField ?? "") : "",
    formatPattern: ph.formatPattern ?? "",
  });

  if (loading && placeholders.length === 0) {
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
            {t("createPlaceholder")}
          </Button>
        </div>
      </div>

      {/* Category Filter */}
      <div className="flex items-center gap-2">
        <select
          aria-label={t("columns.category")}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          <option value="">{t("allCategories")}</option>
          {CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {categoryLabel(cat)}
            </option>
          ))}
        </select>
      </div>

      {/* Placeholders Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("count", { count: placeholders.length })}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {placeholders.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-sm text-gray-400">
              <Code2 className="mb-3 h-10 w-10" />
              <p className="font-medium text-gray-500">{t("empty.title")}</p>
              <p className="mt-1 text-gray-400">{t("empty.hint")}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead>
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("columns.token")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("columns.label")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("columns.category")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("columns.source")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("columns.value")}
                    </th>
                    <th className="px-4 py-3 text-center text-xs font-medium uppercase text-gray-500">
                      {t("columns.status")}
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-medium uppercase text-gray-500">
                      {t("columns.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {placeholders.map((ph) => (
                    <tr key={ph.id} className="hover:bg-gray-50">
                      <td className="whitespace-nowrap px-4 py-3">
                        <code className="rounded bg-gray-100 px-2 py-1 font-mono text-xs text-gray-700">
                          {`{{${ph.token}}}`}
                        </code>
                      </td>
                      <td className="px-4 py-3 text-sm font-medium text-gray-900">
                        {ph.label}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="secondary" className="text-xs">
                          <Tag className="mr-1 h-3 w-3" />
                          {categoryLabel(ph.category)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600">
                        {sourceLabel(ph)}
                      </td>
                      <td className="px-4 py-3 text-sm">
                        {ph.currentValue ? (
                          <span className="text-gray-900">
                            {ph.currentValue}
                          </span>
                        ) : (
                          <span className="text-gray-500">&mdash;</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Badge
                          className={
                            statusColors[ph.status] ??
                            "bg-gray-100 text-gray-800"
                          }
                        >
                          {statusLabel(ph.status)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setDialog({ kind: "edit", placeholder: ph })
                            }
                          >
                            {ta("edit")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              const problem = await sendJson(
                                `${API}/${ph.id}`,
                                "PUT",
                                { isActive: !ph.isActive },
                                t("errors.generic"),
                              );
                              if (problem) toast.error(problem);
                              await invalidate();
                            }}
                          >
                            {ph.isActive
                              ? t("actions.deactivate")
                              : t("actions.activate")}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-red-600"
                            onClick={async () => {
                              if (!window.confirm(t("confirmDelete"))) return;
                              const problem = await sendJson(
                                `${API}/${ph.id}`,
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
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <RecordFormDialog
        key={dialog?.kind === "edit" ? dialog.placeholder.id : "create"}
        open={dialog !== null}
        onOpenChange={(o) => !o && setDialog(null)}
        title={
          dialog?.kind === "edit"
            ? t("dialogs.editTitle")
            : t("createPlaceholder")
        }
        fields={fields}
        initial={
          dialog?.kind === "edit"
            ? initialFor(dialog.placeholder)
            : { category: "general", sourceType: "static" }
        }
        submitLabel={dialog?.kind === "edit" ? ta("save") : ta("create")}
        cancelLabel={ta("cancel")}
        onSubmit={async (v) => {
          const problem =
            dialog?.kind === "edit"
              ? await sendJson(
                  `${API}/${dialog.placeholder.id}`,
                  "PUT",
                  body(v),
                  t("errors.generic"),
                )
              : await sendJson(API, "POST", body(v), t("errors.generic"));
          if (!problem) await invalidate();
          return problem;
        }}
      />
    </div>
  );
}
