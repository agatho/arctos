"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `auditAdvanced.exceptionReportsPage` now.
// [OP-472] Exceptions are reported, resolved and reopened here through
// /api/v1/exception-reports.

import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  Loader2,
  Plus,
  CheckCircle2,
  XCircle,
  TrendingDown,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useDateFormat } from "@/lib/format-date";
import { sendJson } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { usePickerOptions, type PickerKind } from "@/hooks/use-picker-options";

interface ExceptionReport {
  id: string;
  entityType: string;
  /** [OP-480] Title of the object, when its type has one. */
  entityName: string | null;
  exceptionType: string;
  severity: string;
  title: string;
  description: string | null;
  expectedValue: string | null;
  actualValue: string | null;
  deviation: number | null;
  isResolved: boolean;
  resolutionNote: string | null;
  detectedMethod: string;
  createdAt: string;
}

const severityColors: Record<string, string> = {
  critical: "bg-red-100 text-red-900 border-red-300",
  high: "bg-orange-100 text-orange-900 border-orange-300",
  medium: "bg-yellow-100 text-yellow-900 border-yellow-300",
  low: "bg-blue-100 text-blue-900 border-blue-300",
};

const EXCEPTION_TYPES = [
  "threshold_breach",
  "data_anomaly",
  "control_failure",
  "compliance_gap",
  "deadline_missed",
  "variance",
];

const SEVERITIES = ["critical", "high", "medium", "low"];
const DETECTION_METHODS = ["manual", "automated", "reconciliation", "sampling"];

/** Objects an exception can be reported on from this page. */
const ENTITY_PICKERS: Record<string, PickerKind> = {
  control: "controls",
  finding: "findings",
  risk: "risks",
};

const LIST_KEY = ["audit", "exception-reports"];
const SELECT_CLASS =
  "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

export default function ExceptionReportsPage() {
  const { formatDate, formatNumber } = useDateFormat();
  const t = useTranslations("auditAdvanced.exceptionReportsPage");
  const objectLabel = (type: string) =>
    t.has(`entityTypes.${type}`) ? t(`entityTypes.${type}`) : type;
  const typeLabel = (v: string) =>
    EXCEPTION_TYPES.includes(v) ? t(`types.${v}`) : v;
  const severityLabel = (v: string) =>
    SEVERITIES.includes(v) ? t(`severity.${v}`) : v;
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<ExceptionReport | null>(null);

  const { data: exceptions = [], isPending: loading } = useQuery<
    ExceptionReport[]
  >({
    queryKey: LIST_KEY,
    queryFn: async () => {
      const res = await fetch("/api/v1/exception-reports?limit=50");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as ExceptionReport[];
    },
  });

  const openCount = exceptions.filter((e) => !e.isResolved).length;
  const resolvedCount = exceptions.filter((e) => e.isResolved).length;
  const criticalCount = exceptions.filter(
    (e) => e.severity === "critical" && !e.isResolved,
  ).length;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t("title")}</h1>
          <p className="text-sm text-gray-500 mt-1">{t("subtitle")}</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus size={14} className="mr-1.5" />
          {t("reportException")}
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <AlertTriangle size={20} className="text-red-600" />
            <div>
              <p className="text-2xl font-bold text-gray-900">{openCount}</p>
              <p className="text-xs text-gray-500">{t("kpi.open")}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <XCircle size={20} className="text-orange-600" />
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {criticalCount}
              </p>
              <p className="text-xs text-gray-500">{t("kpi.critical")}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <CheckCircle2 size={20} className="text-green-600" />
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {resolvedCount}
              </p>
              <p className="text-xs text-gray-500">{t("kpi.resolved")}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <TrendingDown size={20} className="text-blue-600" />
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {exceptions.length > 0
                  ? Math.round((resolvedCount / exceptions.length) * 100)
                  : 0}
                %
              </p>
              <p className="text-xs text-gray-500">{t("kpi.resolutionRate")}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Exception List */}
      {exceptions.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 py-12">
          <AlertTriangle size={32} className="text-gray-400 mb-3" />
          <p className="text-sm font-medium text-gray-500">
            {t("empty.title")}
          </p>
          <p className="text-xs text-gray-400 mt-1">{t("empty.description")}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {exceptions.map((exc) => (
            <button
              type="button"
              key={exc.id}
              onClick={() => setSelected(exc)}
              className={`flex w-full items-center gap-4 rounded-lg border px-4 py-3 text-left transition-colors ${
                exc.isResolved
                  ? "border-gray-200 bg-gray-50/50"
                  : "border-gray-200 bg-white hover:border-blue-300"
              }`}
            >
              {exc.isResolved ? (
                <CheckCircle2 size={16} className="text-green-500 shrink-0" />
              ) : (
                <AlertTriangle size={16} className="text-orange-500 shrink-0" />
              )}
              <div className="flex-1 min-w-0">
                <p
                  className={`text-sm font-medium truncate ${exc.isResolved ? "text-gray-500 line-through" : "text-gray-900"}`}
                >
                  {exc.title}
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  <Badge variant="outline" className="text-[10px]">
                    {typeLabel(exc.exceptionType)}
                  </Badge>
                  <span className="text-[10px] text-gray-400">
                    {objectLabel(exc.entityType)}
                    {exc.entityName ? `: ${exc.entityName}` : ""}
                  </span>
                </div>
              </div>
              <Badge
                variant="outline"
                className={`text-xs ${severityColors[exc.severity] ?? ""}`}
              >
                {severityLabel(exc.severity)}
              </Badge>
              {exc.deviation != null && (
                <span className="text-xs font-mono text-gray-500 shrink-0">
                  {exc.deviation > 0 ? "+" : ""}
                  {formatNumber(exc.deviation, { maximumFractionDigits: 2 })} %
                </span>
              )}
              <span className="text-xs text-gray-400 shrink-0">
                {formatDate(exc.createdAt)}
              </span>
            </button>
          ))}
        </div>
      )}

      <CreateExceptionDialog open={createOpen} onOpenChange={setCreateOpen} />
      <ExceptionDialog report={selected} onClose={() => setSelected(null)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// [OP-472] Report an exception
// ---------------------------------------------------------------------------

function CreateExceptionDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("auditAdvanced.exceptionReportsPage");
  const apiErrorMessage = useApiErrorMessage();
  const id = useId();
  const queryClient = useQueryClient();
  const [entityType, setEntityType] = useState("control");
  const objects = usePickerOptions(ENTITY_PICKERS[entityType], open);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(form: FormData) {
    setBusy(true);
    setError(null);
    const text = (k: string) => {
      const v = String(form.get(k) ?? "").trim();
      return v === "" ? undefined : v;
    };
    const deviation = text("deviation");
    try {
      await sendJson("/api/v1/exception-reports", "POST", {
        entityType,
        entityId: text("entityId"),
        exceptionType: text("exceptionType"),
        severity: text("severity"),
        title: text("title"),
        description: text("description"),
        detectedMethod: text("detectedMethod"),
        expectedValue: text("expectedValue"),
        actualValue: text("actualValue"),
        deviation: deviation === undefined ? undefined : Number(deviation),
      });
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, t("form.error")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("reportException")}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(new FormData(e.currentTarget));
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${id}-etype`} className="text-sm font-medium">
                {t("form.entityType")}
              </label>
              <select
                id={`${id}-etype`}
                value={entityType}
                onChange={(e) => setEntityType(e.target.value)}
                className={SELECT_CLASS}
              >
                {Object.keys(ENTITY_PICKERS).map((et) => (
                  <option key={et} value={et}>
                    {t(`entityTypes.${et}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-entity`} className="text-sm font-medium">
                {t("form.entity")}
              </label>
              <select
                id={`${id}-entity`}
                name="entityId"
                required
                className={SELECT_CLASS}
              >
                <option value="">{t("form.choose")}</option>
                {(objects.data ?? []).map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor={`${id}-title`} className="text-sm font-medium">
              {t("form.title")}
            </label>
            <Input id={`${id}-title`} name="title" required maxLength={500} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor={`${id}-type`} className="text-sm font-medium">
                {t("form.exceptionType")}
              </label>
              <select
                id={`${id}-type`}
                name="exceptionType"
                className={SELECT_CLASS}
              >
                {EXCEPTION_TYPES.map((et) => (
                  <option key={et} value={et}>
                    {t(`types.${et}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-severity`} className="text-sm font-medium">
                {t("form.severity")}
              </label>
              <select
                id={`${id}-severity`}
                name="severity"
                defaultValue="medium"
                className={SELECT_CLASS}
              >
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {t(`severity.${s}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-method`} className="text-sm font-medium">
                {t("form.detectedMethod")}
              </label>
              <select
                id={`${id}-method`}
                name="detectedMethod"
                className={SELECT_CLASS}
              >
                {DETECTION_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {t(`detectionMethods.${m}`)}
                  </option>
                ))}
              </select>
            </div>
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
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor={`${id}-expected`} className="text-sm font-medium">
                {t("form.expectedValue")}
              </label>
              <Input id={`${id}-expected`} name="expectedValue" />
            </div>
            <div>
              <label htmlFor={`${id}-actual`} className="text-sm font-medium">
                {t("form.actualValue")}
              </label>
              <Input id={`${id}-actual`} name="actualValue" />
            </div>
            <div>
              <label
                htmlFor={`${id}-deviation`}
                className="text-sm font-medium"
              >
                {t("form.deviation")}
              </label>
              <Input
                id={`${id}-deviation`}
                name="deviation"
                type="number"
                step="any"
              />
            </div>
          </div>
          {objects.isError && (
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
// [OP-472] Resolve / reopen
// ---------------------------------------------------------------------------

function ExceptionDialog({
  report,
  onClose,
}: {
  report: ExceptionReport | null;
  onClose: () => void;
}) {
  const t = useTranslations("auditAdvanced.exceptionReportsPage");
  const apiErrorMessage = useApiErrorMessage();
  const id = useId();
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setNote("");
    setError(null);
    onClose();
  }

  async function submit() {
    if (!report) return;
    setBusy(true);
    setError(null);
    try {
      await sendJson(
        `/api/v1/exception-reports/${report.id}/${report.isResolved ? "reopen" : "resolve"}`,
        "POST",
        report.isResolved
          ? { reason: note.trim() }
          : { resolutionNote: note.trim() },
      );
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
      close();
    } catch (err) {
      setError(apiErrorMessage(err, t("form.error")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={report !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent>
        {report && (
          <>
            <DialogHeader>
              <DialogTitle>{report.title}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 text-sm">
              {report.description && (
                <p className="whitespace-pre-wrap text-gray-700">
                  {report.description}
                </p>
              )}
              {(report.expectedValue || report.actualValue) && (
                <p className="text-gray-500">
                  {t("form.expectedValue")}: {report.expectedValue ?? "--"} ·{" "}
                  {t("form.actualValue")}: {report.actualValue ?? "--"}
                </p>
              )}
              {report.isResolved && report.resolutionNote && (
                <div className="rounded-md bg-green-50 p-3">
                  <p className="text-xs font-medium text-gray-500">
                    {t("detail.resolution")}
                  </p>
                  <p className="whitespace-pre-wrap">{report.resolutionNote}</p>
                </div>
              )}
              <div>
                <label htmlFor={`${id}-note`} className="text-sm font-medium">
                  {report.isResolved
                    ? t("detail.reopenReason")
                    : t("detail.resolutionNote")}
                </label>
                <Textarea
                  id={`${id}-note`}
                  rows={3}
                  value={note}
                  maxLength={report.isResolved ? 500 : 5000}
                  onChange={(e) => setNote(e.target.value)}
                />
              </div>
              {error && <p className="text-red-600">{error}</p>}
              <Button
                size="sm"
                disabled={busy || note.trim() === ""}
                onClick={() => void submit()}
              >
                {report.isResolved ? t("detail.reopen") : t("detail.resolve")}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
