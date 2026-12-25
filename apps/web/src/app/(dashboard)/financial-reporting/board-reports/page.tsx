"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `reporting.boardReportsPage` now.
// [OP-474] The page reads and writes /api/v1/financial-reporting/board-reports:
// create, edit (draft), review, approval, presentation and delete. Type and
// status values are the stored ones (quarterly, in_review, …).

import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  RefreshCcw,
  FileText,
  CalendarDays,
  Layers,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  RecordFormDialog,
  useSendJson,
  type FormFieldSpec,
} from "@/components/reporting/record-form-dialog";
import { fetchAllPages, fetchJson } from "@/lib/api-client";
import { useDateFormat } from "@/lib/format-date";
import { BOARD_REPORT_TYPES } from "@grc/shared";
import { enumLabel } from "@/lib/enum-label";

type ReportType = (typeof BOARD_REPORT_TYPES)[number];
type ReportStatus = "draft" | "in_review" | "approved" | "presented";

interface BoardReport {
  id: string;
  title: string;
  type: ReportType;
  reportingPeriod: string | null;
  sectionCount: number;
  status: ReportStatus;
  presentedAt: string | null;
  presentedTo: string | null;
  createdAt: string;
}

interface BoardReportDetail extends BoardReport {
  sections: Array<{ title: string; content: string }>;
}

const API = "/api/v1/financial-reporting/board-reports";
const TYPES: readonly ReportType[] = BOARD_REPORT_TYPES;

/** `# Title` lines open a section; the lines below are its content. */
function parseSections(
  text: string,
): Array<{ title: string; content: string }> {
  const sections: Array<{ title: string; content: string }> = [];
  for (const line of text.split(/\r?\n/)) {
    const heading = /^#\s+(.+)$/.exec(line);
    if (heading) sections.push({ title: heading[1].trim(), content: "" });
    else if (sections.length > 0) {
      const s = sections[sections.length - 1];
      s.content = s.content ? `${s.content}\n${line}` : line;
    } else if (line.trim()) {
      sections.push({ title: "-", content: line });
    }
  }
  return sections.map((s) => ({ ...s, content: s.content.trim() }));
}

function sectionsToText(
  sections: ReadonlyArray<{ title: string; content: string }>,
): string {
  return sections.map((s) => `# ${s.title}\n${s.content}`).join("\n\n");
}

export default function BoardReportsPage() {
  return (
    <ModuleGate moduleKey="reporting">
      <BoardReportsInner />
    </ModuleGate>
  );
}

function BoardReportsInner() {
  const t = useTranslations("reporting.boardReportsPage");
  const sendJson = useSendJson();
  const ta = useTranslations("actions");
  const { formatDate } = useDateFormat();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<
    | { kind: "create" }
    | { kind: "edit"; report: BoardReportDetail }
    | { kind: "present"; report: BoardReport }
    | null
  >(null);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The refresh button is tied to
  // `isFetching`.
  const {
    data: reports = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<BoardReport[]>({
    queryKey: ["financial-reporting", "board-reports"],
    queryFn: () => fetchAllPages<BoardReport>(API),
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: ["financial-reporting", "board-reports"],
    });

  const run = async (
    url: string,
    method: "POST" | "DELETE",
    body?: unknown,
  ) => {
    const problem = await sendJson(url, method, body, t("errors.generic"));
    if (problem) toast.error(problem);
    await invalidate();
  };

  const openEdit = async (id: string) => {
    try {
      const { data } = await fetchJson<{ data: BoardReportDetail }>(
        `${API}/${id}`,
      );
      setDialog({ kind: "edit", report: data });
    } catch {
      toast.error(t("errors.generic"));
    }
  };

  const typeLabel = (type: ReportType) => t(`type.${type}`);

  const typeBadge = (type: ReportType) => {
    const color: Record<ReportType, string> = {
      quarterly: "bg-blue-100 text-blue-800 border-blue-300",
      annual: "bg-purple-100 text-purple-800 border-purple-300",
      ad_hoc: "bg-orange-100 text-orange-800 border-orange-300",
      event_driven: "bg-teal-100 text-teal-800 border-teal-300",
    };
    return TYPES.includes(type) ? (
      <Badge className={color[type]}>{typeLabel(type)}</Badge>
    ) : (
      <Badge variant="outline">{enumLabel(t, "type", type)}</Badge>
    );
  };

  const statusBadge = (status: ReportStatus) => {
    switch (status) {
      case "draft":
        return <Badge variant="outline">{t("status.draft")}</Badge>;
      case "in_review":
        return (
          <Badge className="bg-yellow-100 text-yellow-800 border-yellow-300">
            {t("status.inReview")}
          </Badge>
        );
      case "approved":
        return (
          <Badge className="bg-green-100 text-green-800 border-green-300">
            {t("status.approved")}
          </Badge>
        );
      case "presented":
        return (
          <Badge className="bg-indigo-100 text-indigo-800 border-indigo-300">
            {t("status.presented")}
          </Badge>
        );
      default:
        return (
          <Badge variant="outline">{enumLabel(t, "status", status)}</Badge>
        );
    }
  };

  const reportFields: FormFieldSpec[] = [
    { name: "title", label: t("form.title"), type: "text", required: true },
    {
      name: "reportType",
      label: t("form.reportType"),
      type: "select",
      required: true,
      options: TYPES.map((v) => ({ value: v, label: typeLabel(v) })),
    },
    {
      name: "reportingPeriod",
      label: t("form.reportingPeriod"),
      type: "text",
      hint: t("form.reportingPeriodHint"),
    },
    {
      name: "sections",
      label: t("form.sections"),
      type: "textarea",
      hint: t("form.sectionsHint"),
    },
  ];

  const reportBody = (v: Record<string, string>) => ({
    title: v.title,
    reportType: v.reportType,
    reportingPeriod: v.reportingPeriod || null,
    sections: parseSections(v.sections ?? ""),
  });

  const presentFields: FormFieldSpec[] = [
    {
      name: "presentedTo",
      label: t("form.presentedTo"),
      type: "text",
      required: true,
    },
    { name: "presentedAt", label: t("form.presentedAt"), type: "date" },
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
          <Button size="sm" onClick={() => setDialog({ kind: "create" })}>
            <Plus size={14} className="mr-1" />
            {t("createReport")}
          </Button>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center h-32">
          <Loader2 size={24} className="animate-spin text-gray-400" />
        </div>
      ) : reports.length === 0 ? (
        <div className="flex items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 p-12">
          <div className="text-center">
            <FileText className="mx-auto h-10 w-10 text-gray-400" />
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
                  {t("columns.title")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.type")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.reportingPeriod")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.sections")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.status")}
                </th>
                <th className="px-4 py-3 text-left font-medium text-gray-600">
                  {t("columns.presentedAt")}
                </th>
                <th className="px-4 py-3 text-right font-medium text-gray-600">
                  {t("columns.actions")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {reports.map((report) => (
                <tr key={report.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 font-medium text-gray-900">
                    {report.title}
                  </td>
                  <td className="px-4 py-3">{typeBadge(report.type)}</td>
                  <td className="px-4 py-3 text-gray-600">
                    <div className="flex items-center gap-1">
                      <CalendarDays size={14} className="text-gray-400" />
                      {report.reportingPeriod ?? "-"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-600">
                    <div className="flex items-center gap-1">
                      <Layers size={14} className="text-gray-400" />
                      {report.sectionCount}
                    </div>
                  </td>
                  <td className="px-4 py-3">{statusBadge(report.status)}</td>
                  <td className="px-4 py-3 text-gray-600">
                    {report.presentedAt
                      ? `${formatDate(report.presentedAt)}${report.presentedTo ? ` · ${report.presentedTo}` : ""}`
                      : "-"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap justify-end gap-1">
                      {report.status === "draft" && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openEdit(report.id)}
                          >
                            {ta("edit")}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              run(`${API}/${report.id}/status`, "POST", {
                                status: "in_review",
                              })
                            }
                          >
                            {t("actions.submit")}
                          </Button>
                        </>
                      )}
                      {report.status === "in_review" && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              run(`${API}/${report.id}/status`, "POST", {
                                status: "draft",
                              })
                            }
                          >
                            {t("actions.backToDraft")}
                          </Button>
                          <Button
                            size="sm"
                            onClick={() =>
                              run(`${API}/${report.id}/status`, "POST", {
                                status: "approved",
                              })
                            }
                          >
                            {t("actions.approve")}
                          </Button>
                        </>
                      )}
                      {report.status === "approved" && (
                        <Button
                          size="sm"
                          onClick={() => setDialog({ kind: "present", report })}
                        >
                          {t("actions.present")}
                        </Button>
                      )}
                      {(report.status === "draft" ||
                        report.status === "in_review") && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-red-600"
                          onClick={() => {
                            if (window.confirm(t("confirmDelete")))
                              void run(`${API}/${report.id}`, "DELETE");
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
        key={dialog?.kind === "edit" ? dialog.report.id : "create"}
        open={dialog?.kind === "create" || dialog?.kind === "edit"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={
          dialog?.kind === "edit" ? t("dialogs.editTitle") : t("createReport")
        }
        fields={reportFields}
        initial={
          dialog?.kind === "edit"
            ? {
                title: dialog.report.title,
                reportType: dialog.report.type,
                reportingPeriod: dialog.report.reportingPeriod ?? "",
                sections: sectionsToText(dialog.report.sections ?? []),
              }
            : { reportType: "quarterly" }
        }
        submitLabel={dialog?.kind === "edit" ? ta("save") : ta("create")}
        cancelLabel={ta("cancel")}
        onSubmit={async (v) => {
          const problem =
            dialog?.kind === "edit"
              ? await sendJson(
                  `${API}/${dialog.report.id}`,
                  "PUT",
                  reportBody(v),
                  t("errors.generic"),
                )
              : await sendJson(API, "POST", reportBody(v), t("errors.generic"));
          if (!problem) await invalidate();
          return problem;
        }}
      />

      <RecordFormDialog
        open={dialog?.kind === "present"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t("dialogs.presentTitle")}
        fields={presentFields}
        submitLabel={t("actions.present")}
        cancelLabel={ta("cancel")}
        onSubmit={async (v) => {
          if (dialog?.kind !== "present") return null;
          const problem = await sendJson(
            `${API}/${dialog.report.id}/status`,
            "POST",
            {
              status: "presented",
              presentedTo: v.presentedTo,
              ...(v.presentedAt ? { presentedAt: v.presentedAt } : {}),
            },
            t("errors.generic"),
          );
          if (!problem) await invalidate();
          return problem;
        }}
      />
    </div>
  );
}
