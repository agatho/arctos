"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `reporting.esefPage` now.
// [OP-474] Reads and writes /api/v1/financial-reporting/esef-filings: create
// and edit a draft, validate it, take it through review to filing.

import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  RefreshCcw,
  FileCheck,
  CheckCircle2,
  XCircle,
  AlertCircle,
  AlertTriangle,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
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
import { useDateFormat } from "@/lib/format-date";
import { ESEF_FILING_TYPES } from "@grc/shared";
import { enumLabel } from "@/lib/enum-label";

type FilingStatus = "draft" | "in_review" | "filed" | "rejected";
type ValidationStatus = "not_validated" | "validated" | "warnings" | "errors";

interface EsefFiling {
  id: string;
  fiscalYear: number;
  filingType: "annual" | "interim" | "ad_hoc";
  lei: string | null;
  taxonomy: string | null;
  validationStatus: ValidationStatus;
  errorCount: number;
  warningCount: number;
  submittedAt: string | null;
  filedTo: string | null;
  status: FilingStatus;
  createdAt: string;
}

interface EsefFilingDetail extends EsefFiling {
  xhtmlContent: string | null;
}

interface Issue {
  code: string;
  severity: "error" | "warning";
  message: string;
}

const API = "/api/v1/financial-reporting/esef-filings";
const FILING_TYPES = ESEF_FILING_TYPES;

export default function EsefPage() {
  return (
    <ModuleGate moduleKey="reporting">
      <EsefInner />
    </ModuleGate>
  );
}

function EsefInner() {
  const t = useTranslations("reporting.esefPage");
  const sendJson = useSendJson();
  const ta = useTranslations("actions");
  const { formatDate } = useDateFormat();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<
    | { kind: "create" }
    | { kind: "edit"; filing: EsefFilingDetail }
    | { kind: "file"; filing: EsefFiling }
    | { kind: "issues"; filing: EsefFiling; issues: Issue[] }
    | null
  >(null);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The refresh button is tied to
  // `isFetching`.
  const {
    data: filings = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<EsefFiling[]>({
    queryKey: ["financial-reporting", "esef-filings"],
    queryFn: () => fetchAllPages<EsefFiling>(API),
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: ["financial-reporting", "esef-filings"],
    });

  const setStatus = async (id: string, status: FilingStatus) => {
    const problem = await sendJson(
      `${API}/${id}/status`,
      "POST",
      { status },
      t("errors.generic"),
    );
    if (problem) toast.error(problem);
    await invalidate();
  };

  const validate = async (filing: EsefFiling) => {
    try {
      const { data } = await fetchJson<{ data: { issues: Issue[] } }>(
        `${API}/${filing.id}/validate`,
        { method: "POST" },
      );
      await invalidate();
      if (data.issues.length > 0)
        setDialog({ kind: "issues", filing, issues: data.issues });
      else toast.success(t("validation.passed"));
    } catch {
      toast.error(t("errors.generic"));
    }
  };

  const openEdit = async (id: string) => {
    try {
      const { data } = await fetchJson<{ data: EsefFilingDetail }>(
        `${API}/${id}`,
      );
      setDialog({ kind: "edit", filing: data });
    } catch {
      toast.error(t("errors.generic"));
    }
  };

  const validationIndicator = (filing: EsefFiling) => {
    switch (filing.validationStatus) {
      case "validated":
        return (
          <div className="flex items-center gap-1.5">
            <CheckCircle2 size={16} className="text-green-600" />
            <span className="text-sm text-green-700">
              {t("validation.passed")}
            </span>
          </div>
        );
      case "warnings":
        return (
          <div className="flex items-center gap-1.5">
            <AlertTriangle size={16} className="text-amber-600" />
            <span className="text-sm text-amber-700">
              {t("validation.warnings", { count: filing.warningCount })}
            </span>
          </div>
        );
      case "errors":
        return (
          <div className="flex items-center gap-1.5">
            <XCircle size={16} className="text-red-600" />
            <span className="text-sm text-red-700">
              {t("validation.failed", { count: filing.errorCount })}
            </span>
          </div>
        );
      default:
        return (
          <div className="flex items-center gap-1.5">
            <AlertCircle size={16} className="text-yellow-600" />
            <span className="text-sm text-yellow-700">
              {t("validation.pending")}
            </span>
          </div>
        );
    }
  };

  const statusBadge = (status: FilingStatus) => {
    switch (status) {
      case "draft":
        return <Badge variant="outline">{t("status.draft")}</Badge>;
      case "in_review":
        return (
          <Badge className="bg-blue-100 text-blue-800 border-blue-300">
            {t("status.inReview")}
          </Badge>
        );
      case "filed":
        return (
          <Badge className="bg-green-100 text-green-800 border-green-300">
            {t("status.submitted")}
          </Badge>
        );
      case "rejected":
        return <Badge variant="destructive">{t("status.rejected")}</Badge>;
      default:
        return (
          <Badge variant="outline">{enumLabel(t, "status", status)}</Badge>
        );
    }
  };

  const filingFields: FormFieldSpec[] = [
    {
      name: "fiscalYear",
      label: t("columns.fiscalYear"),
      type: "number",
      required: true,
    },
    {
      name: "filingType",
      label: t("form.filingType"),
      type: "select",
      required: true,
      options: FILING_TYPES.map((v) => ({
        value: v,
        label: t(`filingType.${v}`),
      })),
    },
    {
      name: "leiCode",
      label: t("columns.lei"),
      type: "text",
      hint: t("form.leiHint"),
    },
    { name: "taxonomyVersion", label: t("columns.taxonomy"), type: "text" },
    {
      name: "xhtmlContent",
      label: t("form.xhtml"),
      type: "textarea",
      hint: t("form.xhtmlHint"),
    },
  ];

  const filingBody = (v: Record<string, string>, forUpdate: boolean) => {
    const opt = (s: string | undefined) =>
      s ? s : forUpdate ? null : undefined;
    return {
      fiscalYear: Number(v.fiscalYear),
      filingType: v.filingType,
      leiCode: opt(v.leiCode?.trim().toUpperCase()),
      taxonomyVersion: opt(v.taxonomyVersion?.trim()),
      xhtmlContent: opt(v.xhtmlContent),
    };
  };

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
          <Button size="sm" onClick={() => setDialog({ kind: "create" })}>
            <Plus size={14} className="mr-1" />
            {t("newFiling")}
          </Button>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center h-32">
          <Loader2 size={24} className="animate-spin text-gray-400" />
        </div>
      ) : filings.length === 0 ? (
        <div className="flex items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 p-12">
          <div className="text-center">
            <FileCheck className="mx-auto h-10 w-10 text-gray-400" />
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
                  {t("columns.fiscalYear")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.lei")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.taxonomy")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.validationStatus")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.submittedAt")}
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
              {filings.map((filing) => (
                <tr key={filing.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium text-gray-900">
                    {filing.fiscalYear}
                    <span className="ml-2 text-xs text-gray-500">
                      {FILING_TYPES.includes(filing.filingType)
                        ? t(`filingType.${filing.filingType}`)
                        : filing.filingType}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-gray-600">
                    {filing.lei ?? "-"}
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    {filing.taxonomy ?? "-"}
                  </td>
                  <td className="px-4 py-3">{validationIndicator(filing)}</td>
                  <td className="px-4 py-3 text-gray-600">
                    {filing.submittedAt
                      ? `${formatDate(filing.submittedAt)}${filing.filedTo ? ` · ${filing.filedTo}` : ""}`
                      : "-"}
                  </td>
                  <td className="px-4 py-3">{statusBadge(filing.status)}</td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-1">
                      {filing.status === "draft" && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEdit(filing.id)}
                          >
                            {ta("edit")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => validate(filing)}
                          >
                            {t("actions.validate")}
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => setStatus(filing.id, "in_review")}
                          >
                            {t("actions.submitForReview")}
                          </Button>
                        </>
                      )}
                      {filing.status === "in_review" && (
                        <>
                          <Button
                            size="sm"
                            onClick={() => setDialog({ kind: "file", filing })}
                          >
                            {t("actions.file")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setStatus(filing.id, "rejected")}
                          >
                            {t("actions.reject")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setStatus(filing.id, "draft")}
                          >
                            {t("actions.backToDraft")}
                          </Button>
                        </>
                      )}
                      {filing.status === "rejected" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setStatus(filing.id, "draft")}
                        >
                          {t("actions.backToDraft")}
                        </Button>
                      )}
                      {(filing.status === "draft" ||
                        filing.status === "rejected") && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-red-600"
                          onClick={async () => {
                            if (!window.confirm(t("confirmDelete"))) return;
                            const problem = await sendJson(
                              `${API}/${filing.id}`,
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
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <RecordFormDialog
        open={dialog?.kind === "create" || dialog?.kind === "edit"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={
          dialog?.kind === "edit" ? t("dialogs.editTitle") : t("newFiling")
        }
        fields={filingFields}
        initial={
          dialog?.kind === "edit"
            ? {
                fiscalYear: String(dialog.filing.fiscalYear),
                filingType: dialog.filing.filingType,
                leiCode: dialog.filing.lei ?? "",
                taxonomyVersion: dialog.filing.taxonomy ?? "",
                xhtmlContent: dialog.filing.xhtmlContent ?? "",
              }
            : {
                fiscalYear: String(new Date().getFullYear() - 1),
                filingType: "annual",
                taxonomyVersion: "ESEF 2024",
              }
        }
        submitLabel={dialog?.kind === "edit" ? ta("save") : ta("create")}
        cancelLabel={ta("cancel")}
        onSubmit={async (v) => {
          const problem =
            dialog?.kind === "edit"
              ? await sendJson(
                  `${API}/${dialog.filing.id}`,
                  "PUT",
                  filingBody(v, true),
                  t("errors.generic"),
                )
              : await sendJson(
                  API,
                  "POST",
                  filingBody(v, false),
                  t("errors.generic"),
                );
          if (!problem) await invalidate();
          return problem;
        }}
      />

      <RecordFormDialog
        open={dialog?.kind === "file"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t("dialogs.fileTitle")}
        fields={[
          {
            name: "filedTo",
            label: t("form.filedTo"),
            type: "text",
            required: true,
            hint: t("form.filedToHint"),
          },
        ]}
        submitLabel={t("actions.file")}
        cancelLabel={ta("cancel")}
        onSubmit={async (v) => {
          if (dialog?.kind !== "file") return null;
          const problem = await sendJson(
            `${API}/${dialog.filing.id}/status`,
            "POST",
            { status: "filed", filedTo: v.filedTo },
            t("errors.generic"),
          );
          if (!problem) await invalidate();
          return problem;
        }}
      />

      <Dialog
        open={dialog?.kind === "issues"}
        onOpenChange={(o) => !o && setDialog(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("dialogs.issuesTitle")}</DialogTitle>
          </DialogHeader>
          <ul className="space-y-2 text-sm">
            {dialog?.kind === "issues" &&
              dialog.issues.map((i) => (
                <li key={i.code} className="flex gap-2">
                  {i.severity === "error" ? (
                    <XCircle size={16} className="mt-0.5 text-red-600" />
                  ) : (
                    <AlertTriangle
                      size={16}
                      className="mt-0.5 text-amber-600"
                    />
                  )}
                  <span>
                    <span className="font-mono text-xs text-gray-500">
                      {i.code}
                    </span>{" "}
                    {t.has(`issues.${i.code.replace(/\./g, "_")}`)
                      ? t(`issues.${i.code.replace(/\./g, "_")}`)
                      : i.message}
                  </span>
                </li>
              ))}
          </ul>
        </DialogContent>
      </Dialog>
    </div>
  );
}
