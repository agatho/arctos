"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `reporting.xbrlPage` now.
// [OP-474] Reads /api/v1/xbrl/taxonomies and /api/v1/xbrl/tags and writes the
// organisation's facts through /api/v1/xbrl/tagging-instances (tag a value,
// validate it against its element, finalise or reject it).

import { useCallback, useState, useId } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  RefreshCcw,
  Tags,
  BookOpen,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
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
import { fetchAllPages, fetchJson } from "@/lib/api-client";
import { enumLabel } from "@/lib/enum-label";

interface Taxonomy {
  id: string;
  name: string;
  version: string;
  standard: string;
  elementCount: number;
}

type TagStatus = "open" | "assigned" | "validated" | "faulty";

interface XbrlTag {
  id: string;
  elementName: string;
  labelDe: string | null;
  labelEn: string | null;
  dataType: string | null;
  periodType: string | null;
  isAbstract: boolean | null;
  status: TagStatus;
  instanceCount: number;
  taxonomyId: string;
}

interface XbrlKpis {
  taxonomiesLoaded: number;
  tagsAssigned: number;
  openTags: number;
  validationStatus: "passed" | "failed" | "pending";
}

type FactStatus = "draft" | "validated" | "final" | "rejected";

interface Fact {
  id: string;
  taggedValue: string | null;
  contextPeriod: string | null;
  unit: string | null;
  status: FactStatus;
}

const FACT_ACTIONS: Record<FactStatus, readonly FactStatus[]> = {
  draft: ["validated", "rejected"],
  validated: ["final", "draft"],
  rejected: ["draft"],
  final: [],
};

export default function XbrlTaggingPage() {
  return (
    <ModuleGate moduleKey="reporting">
      <XbrlTaggingInner />
    </ModuleGate>
  );
}

function XbrlTaggingInner() {
  const t = useTranslations("reporting.xbrlPage");
  const sendJson = useSendJson();
  const ta = useTranslations("actions");
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control
  // even when this component is rendered more than once on a page.
  const a11yId = useId();
  const queryClient = useQueryClient();

  const [selectedTaxonomy, setSelectedTaxonomy] = useState("");
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const [factsFor, setFactsFor] = useState<XbrlTag | null>(null);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). Taxonomies and tags were reloaded together
  // on every taxonomy change — hence one query with one object and the
  // taxonomy in the key.
  const {
    data,
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<{
    taxonomies: Taxonomy[];
    kpis: XbrlKpis | null;
    tags: XbrlTag[];
  }>({
    queryKey: ["xbrl", "tagging", selectedTaxonomy],
    queryFn: async () => {
      const [taxJson, tags] = await Promise.all([
        fetchJson<{ data?: Taxonomy[]; kpis?: XbrlKpis }>(
          "/api/v1/xbrl/taxonomies",
        ),
        fetchAllPages<XbrlTag>("/api/v1/xbrl/tags", {
          params: selectedTaxonomy ? { taxonomyId: selectedTaxonomy } : {},
        }),
      ]);
      return {
        taxonomies: taxJson.data ?? [],
        kpis: taxJson.kpis ?? null,
        tags,
      };
    },
  });
  const taxonomies = data?.taxonomies ?? [];
  const kpis = data?.kpis ?? null;
  const tags = data?.tags ?? [];

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: ["xbrl"] });

  const label = (tag: XbrlTag) => tag.labelDe ?? tag.labelEn ?? "-";

  const statusBadge = (status: TagStatus) => {
    switch (status) {
      case "validated":
        return (
          <Badge className="bg-green-100 text-green-800 border-green-300">
            {t("tagStatus.validated")}
          </Badge>
        );
      case "assigned":
        return (
          <Badge className="bg-blue-100 text-blue-800 border-blue-300">
            {t("tagStatus.assigned")}
          </Badge>
        );
      case "open":
        return <Badge variant="outline">{t("tagStatus.open")}</Badge>;
      case "faulty":
        return <Badge variant="destructive">{t("tagStatus.faulty")}</Badge>;
      default:
        return (
          <Badge variant="outline">{enumLabel(t, "tagStatus", status)}</Badge>
        );
    }
  };

  const validationBadge = (status: XbrlKpis["validationStatus"]) => {
    switch (status) {
      case "passed":
        return (
          <div className="flex items-center gap-1 text-green-700">
            <CheckCircle2 size={16} />
            <span className="text-sm font-medium">
              {t("validation.passed")}
            </span>
          </div>
        );
      case "failed":
        return (
          <div className="flex items-center gap-1 text-red-700">
            <AlertCircle size={16} />
            <span className="text-sm font-medium">
              {t("validation.failed")}
            </span>
          </div>
        );
      default:
        return (
          <div className="flex items-center gap-1 text-yellow-700">
            <AlertCircle size={16} />
            <span className="text-sm font-medium">
              {t("validation.pending")}
            </span>
          </div>
        );
    }
  };

  const taggable = tags.filter((tag) => !tag.isAbstract);
  const assignFields: FormFieldSpec[] = [
    {
      name: "tagId",
      label: t("form.element"),
      type: "select",
      required: true,
      options: taggable.map((tag) => ({
        value: tag.id,
        label: `${tag.elementName} — ${label(tag)}`,
      })),
    },
    {
      name: "taggedValue",
      label: t("form.value"),
      type: "text",
      required: true,
    },
    {
      name: "contextPeriod",
      label: t("form.contextPeriod"),
      type: "text",
      required: true,
      hint: t("form.contextPeriodHint"),
    },
    {
      name: "unit",
      label: t("form.unit"),
      type: "text",
      hint: t("form.unitHint"),
    },
    { name: "decimals", label: t("form.decimals"), type: "number" },
    { name: "contextEntity", label: t("form.contextEntity"), type: "text" },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t("title")}</h1>
          <p className="text-sm text-gray-500 mt-1">{t("subtitle")}</p>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            disabled={isFetching}
            aria-label={ta("refresh")}
          >
            <RefreshCcw
              size={14}
              className={isFetching ? "animate-spin" : ""}
            />
          </Button>
          <Button
            size="sm"
            onClick={() => setAssignFor("")}
            disabled={taggable.length === 0}
          >
            <Plus size={14} className="mr-1" />
            {t("assignTag")}
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <BookOpen className="h-5 w-5 text-blue-600" />
              <span className="text-xs font-medium text-gray-600">
                {t("kpi.taxonomiesLoaded")}
              </span>
            </div>
            <p className="text-2xl font-bold text-gray-900">
              {kpis?.taxonomiesLoaded ?? 0}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Tags className="h-5 w-5 text-green-600" />
              <span className="text-xs font-medium text-gray-600">
                {t("kpi.tagsAssigned")}
              </span>
            </div>
            <p className="text-2xl font-bold text-gray-900">
              {kpis?.tagsAssigned ?? 0}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <AlertCircle className="h-5 w-5 text-orange-600" />
              <span className="text-xs font-medium text-gray-600">
                {t("kpi.openTags")}
              </span>
            </div>
            <p className="text-2xl font-bold text-orange-600">
              {kpis?.openTags ?? 0}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <CheckCircle2 className="h-5 w-5 text-purple-600" />
              <span className="text-xs font-medium text-gray-600">
                {t("kpi.validationStatus")}
              </span>
            </div>
            {kpis ? (
              validationBadge(kpis.validationStatus)
            ) : (
              <p className="text-sm text-gray-400">-</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Taxonomy Selector */}
      <div className="flex items-center gap-3">
        <label
          htmlFor={`${a11yId}-taxonomy`}
          className="text-sm font-medium text-gray-700"
        >
          {t("taxonomyLabel")}
        </label>
        <select
          id={`${a11yId}-taxonomy`}
          value={selectedTaxonomy}
          onChange={(e) => setSelectedTaxonomy(e.target.value)}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm"
        >
          <option value="">{t("allTaxonomies")}</option>
          {taxonomies.map((tax) => (
            <option key={tax.id} value={tax.id}>
              {tax.name} ({tax.version}) &mdash; {tax.standard}
            </option>
          ))}
        </select>
      </div>

      {/* Tag List Table */}
      {loading ? (
        <div className="flex items-center justify-center h-32">
          <Loader2 size={24} className="animate-spin text-gray-400" />
        </div>
      ) : tags.length === 0 ? (
        <div className="flex items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 p-12">
          <div className="text-center">
            <Tags className="mx-auto h-10 w-10 text-gray-400" />
            <p className="mt-3 text-sm font-medium text-gray-500">
              {t("empty.title")}
            </p>
            <p className="mt-1 text-xs text-gray-400">{t("empty.hint")}</p>
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.elementName")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.labelDe")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.dataType")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.periodType")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.status")}
                </th>
                <th className="px-4 py-3 text-right font-medium text-gray-600">
                  {t("columns.actions")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {tags.map((tag) => (
                <tr key={tag.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-mono text-xs text-gray-900">
                    {tag.elementName}
                  </td>
                  <td className="px-4 py-3 text-gray-700">{label(tag)}</td>
                  <td className="px-4 py-3 text-gray-600">
                    {tag.dataType ?? "-"}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {enumLabel(t, "periodTypes", tag.periodType, "-")}
                  </td>
                  <td className="px-4 py-3">{statusBadge(tag.status)}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      {!tag.isAbstract && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setAssignFor(tag.id)}
                        >
                          {t("actions.tag")}
                        </Button>
                      )}
                      {tag.instanceCount > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setFactsFor(tag)}
                        >
                          {t("actions.facts", { count: tag.instanceCount })}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <RecordFormDialog
        key={assignFor ?? "none"}
        open={assignFor !== null}
        onOpenChange={(o) => !o && setAssignFor(null)}
        title={t("assignTag")}
        fields={assignFields}
        initial={{ tagId: assignFor ?? "" }}
        submitLabel={ta("create")}
        cancelLabel={ta("cancel")}
        onSubmit={async (v) => {
          const problem = await sendJson(
            "/api/v1/xbrl/tagging-instances",
            "POST",
            {
              tagId: v.tagId,
              taggedValue: v.taggedValue,
              contextPeriod: v.contextPeriod,
              ...(v.unit ? { unit: v.unit.toUpperCase() } : {}),
              ...(v.decimals ? { decimals: Number(v.decimals) } : {}),
              ...(v.contextEntity ? { contextEntity: v.contextEntity } : {}),
            },
            t("errors.generic"),
          );
          if (!problem) await invalidate();
          return problem;
        }}
      />

      {factsFor && (
        <FactsDialog
          tag={factsFor}
          onClose={() => {
            setFactsFor(null);
            void invalidate();
          }}
        />
      )}
    </div>
  );
}

function FactsDialog({ tag, onClose }: { tag: XbrlTag; onClose: () => void }) {
  const t = useTranslations("reporting.xbrlPage");
  const sendJson = useSendJson();
  const ta = useTranslations("actions");
  const queryClient = useQueryClient();
  const key = ["xbrl", "facts", tag.id];
  const { data: facts = [], isPending } = useQuery<Fact[]>({
    queryKey: key,
    queryFn: () =>
      fetchAllPages<Fact>("/api/v1/xbrl/tagging-instances", {
        params: { tagId: tag.id },
      }),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });

  const act = async (fact: Fact, to: FactStatus) => {
    const problem = await sendJson(
      `/api/v1/xbrl/tagging-instances/${fact.id}/status`,
      "POST",
      { status: to },
      t("errors.generic"),
    );
    if (problem) toast.error(problem);
    await refresh();
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="font-mono text-base">
            {tag.elementName}
          </DialogTitle>
        </DialogHeader>
        {isPending ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-500">
                <th className="py-1">{t("form.value")}</th>
                <th className="py-1">{t("form.contextPeriod")}</th>
                <th className="py-1">{t("form.unit")}</th>
                <th className="py-1">{t("columns.status")}</th>
                <th className="py-1" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {facts.map((f) => (
                <tr key={f.id}>
                  <td className="py-1">{f.taggedValue ?? "-"}</td>
                  <td className="py-1">{f.contextPeriod ?? "-"}</td>
                  <td className="py-1">{f.unit ?? "-"}</td>
                  <td className="py-1">
                    <Badge variant="outline">
                      {t(`factStatus.${f.status}`)}
                    </Badge>
                  </td>
                  <td className="py-1">
                    <div className="flex justify-end gap-1">
                      {FACT_ACTIONS[f.status]?.map((to) => (
                        <Button
                          key={to}
                          size="sm"
                          variant="outline"
                          onClick={() => act(f, to)}
                        >
                          {t(`factAction.${to}`)}
                        </Button>
                      ))}
                      {(f.status === "draft" || f.status === "rejected") && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-red-600"
                          onClick={async () => {
                            const problem = await sendJson(
                              `/api/v1/xbrl/tagging-instances/${f.id}`,
                              "DELETE",
                              undefined,
                              t("errors.generic"),
                            );
                            if (problem) toast.error(problem);
                            await refresh();
                          }}
                        >
                          {ta("delete")}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </DialogContent>
    </Dialog>
  );
}
