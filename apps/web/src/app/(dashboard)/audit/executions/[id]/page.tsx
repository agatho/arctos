"use client";

import { useCallback, useEffect, useState, useId } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  Loader2,
  ArrowLeft,
  Sparkles,
  Plus,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  MinusCircle,
  BookOpen,
  ChevronDown,
  Trash2,
  Paperclip,
  X,
  Download,
  Copy,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import type {
  Audit,
  AuditChecklist,
  AuditChecklistItem,
  AuditActivity,
  MethodEntry,
} from "@grc/shared";
import { checklistResultToFindingSeverity } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";
import { frameworkName } from "@/lib/framework-names";
import { enumLabel } from "@/lib/enum-label";
import type { UnvalidatedJson } from "@/lib/unvalidated-json";
import {
  fetchAllPages,
  apiErrorFromResponse,
  apiErrorFromBody,
} from "@/lib/api-client";
import {
  ChecklistImportDialog,
  type ChecklistImportResult,
} from "@/components/audit/checklist-import-dialog";
import { ChecklistAddItemDialog } from "@/components/audit/checklist-add-item-dialog";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

interface AuditDetail extends Audit {
  leadAuditorName?: string | null;
}

interface Finding {
  id: string;
  title: string;
  severity: string;
  status: string;
  createdAt: string;
}

interface EvidencePoolEntry {
  id: string;
  fileName: string;
  category: string | null;
  description?: string | null;
  createdAt?: string;
}

// [OP-245] Stable empty defaults for `useQuery` data, so the lists keep
// their identity while a query is still pending.
const NO_CHECKLISTS: AuditChecklist[] = [];
const NO_ITEMS: AuditChecklistItem[] = [];
const NO_EVIDENCE: EvidencePoolEntry[] = [];
const NO_FINDINGS: Finding[] = [];
const NO_RISK_OPTIONS: Array<{ id: string; title: string }> = [];

function checklistItemsQueryKey(auditId: string, checklistId: string) {
  return [
    "audit-mgmt",
    "audits",
    auditId,
    "checklists",
    checklistId,
    "items",
  ] as const;
}

export default function ExecutionDetailPage() {
  return (
    <ModuleGate moduleKey="audit">
      <ModuleTabNav />
      <ExecutionDetailInner />
    </ModuleGate>
  );
}

type TabKey = "overview" | "checklists" | "activities" | "findings" | "report";

function ExecutionDetailInner() {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control
  // even when this component is rendered more than once on a page.
  const a11yId = useId();

  const t = useTranslations("auditMgmt");
  const apiErrorMessage = useApiErrorMessage();
  // [OP-455] Dates were printed as stored (2027-02-08).
  const { formatDay } = useDateFormat();
  const params = useParams<{ id: string }>();
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  // Transition dialog: when an audit moves to "completed"/"review",
  // ISO 19011 § 6.5 requires a formal audit conclusion.
  const [transitionTo, setTransitionTo] = useState<string | null>(null);
  // Closure readiness blockers (from the closure-readiness endpoint),
  // shown in the transition dialog so that the auditor closes deliberately.
  const [closureBlockers, setClosureBlockers] = useState<
    Array<{
      kind: string;
      message: string;
      count?: number;
      severity: "warning" | "error";
    }>
  >([]);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `processes/[id]/ropa/page.tsx`). A non-ok response throws, so that
  // — as before — a failed refetch after a status change leaves the
  // already displayed record in place; on the first fetch it stays
  // `null` (→ "auditNotFound").
  const {
    data: audit = null,
    isPending: loading,
    refetch: refetchAudit,
  } = useQuery<AuditDetail | null>({
    queryKey: ["audit-mgmt", "audits", params.id],
    queryFn: async () => {
      const res = await fetch(`/api/v1/audit-mgmt/audits/${params.id}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return (json.data ?? null) as AuditDetail | null;
    },
  });

  const fetchAudit = useCallback(async () => {
    await refetchAudit();
  }, [refetchAudit]);

  const handleStatusChange = async (newStatus: string, conclusion?: string) => {
    // ISO 19011 § 6.5: an audit conclusion is mandatory on the transition to
    // "review"/"completed". The UI opens a dialog instead of transitioning silently.
    const needsConclusion =
      (newStatus === "review" || newStatus === "completed") && !conclusion;
    if (needsConclusion) {
      setTransitionTo(newStatus);
      // Call the closure readiness check for warnings
      try {
        const r = await fetch(
          `/api/v1/audit-mgmt/audits/${params.id}/closure-readiness`,
        );
        if (r.ok) {
          const j = await r.json();
          setClosureBlockers(j.data?.blockers ?? []);
        }
      } catch {
        // ignore
      }
      return;
    }

    const body: Record<string, string> = { status: newStatus };
    if (conclusion) body.conclusion = conclusion;

    const res = await fetch(`/api/v1/audit-mgmt/audits/${params.id}/status`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      setTransitionTo(null);
      void fetchAudit();
    } else {
      alert(
        apiErrorMessage(
          await apiErrorFromResponse(res),
          t("execution.errors.statusChange"),
        ),
      );
    }
  };

  if (loading && !audit) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (!audit) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-500">{t("auditNotFound")}</p>
        <Link
          href="/audit/executions"
          className="text-blue-600 text-sm mt-2 inline-block"
        >
          {t("backToAudits")}
        </Link>
      </div>
    );
  }

  const statusBadge = (status: string) => {
    const map: Record<string, { className: string; label: string }> = {
      planned: {
        className: "bg-gray-100 text-gray-700",
        label: t("auditStatus.planned"),
      },
      preparation: {
        className: "bg-blue-100 text-blue-900",
        label: t("auditStatus.preparation"),
      },
      fieldwork: {
        className: "bg-yellow-100 text-yellow-900",
        label: t("auditStatus.fieldwork"),
      },
      reporting: {
        className: "bg-orange-100 text-orange-900",
        label: t("auditStatus.reporting"),
      },
      review: {
        className: "bg-purple-100 text-purple-900",
        label: t("auditStatus.review"),
      },
      completed: {
        className: "bg-green-100 text-green-900",
        label: t("auditStatus.completed"),
      },
      cancelled: {
        className: "bg-red-100 text-red-900",
        label: t("auditStatus.cancelled"),
      },
    };
    const config = map[status] ?? map.planned;
    return <Badge className={config.className}>{config.label}</Badge>;
  };

  const nextStatus: Record<string, string> = {
    planned: "preparation",
    preparation: "fieldwork",
    fieldwork: "reporting",
    reporting: "review",
    review: "completed",
  };

  const tabs: { key: TabKey; label: string }[] = [
    { key: "overview", label: t("tabs.overview") },
    { key: "checklists", label: t("tabs.checklists") },
    { key: "activities", label: t("tabs.activities") },
    { key: "findings", label: t("tabs.findings") },
    { key: "report", label: t("tabs.report") },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Link
          href="/audit/executions"
          className="text-gray-400 hover:text-gray-600"
        >
          <ArrowLeft size={20} />
        </Link>
        <div className="flex-1">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold text-gray-900">{audit.title}</h1>
            {statusBadge(audit.status)}
            {audit.conclusion && (
              <Badge
                className={
                  audit.conclusion === "conforming"
                    ? "bg-green-100 text-green-900 border-green-200"
                    : audit.conclusion === "minor_nonconformity"
                      ? "bg-orange-100 text-orange-900 border-orange-200"
                      : audit.conclusion === "major_nonconformity"
                        ? "bg-red-100 text-red-900 border-red-200"
                        : "bg-gray-100 text-gray-700 border-gray-200"
                }
              >
                {audit.conclusion === "conforming" &&
                  `✓ ${t("execution.conclusionBadge.conforming")}`}
                {audit.conclusion === "minor_nonconformity" &&
                  `◆ ${t("execution.conclusionBadge.minor_nonconformity")}`}
                {audit.conclusion === "major_nonconformity" &&
                  `✗ ${t("execution.conclusionBadge.major_nonconformity")}`}
                {audit.conclusion === "not_applicable" &&
                  `— ${t("execution.conclusionBadge.not_applicable")}`}
              </Badge>
            )}
          </div>
          <p className="text-sm text-gray-500 mt-1">
            {audit.leadAuditorName
              ? `${t("lead")}: ${audit.leadAuditorName}`
              : ""}{" "}
            {audit.plannedStart
              ? `| ${formatDay(audit.plannedStart)} – ${audit.plannedEnd ? formatDay(audit.plannedEnd) : ""}`
              : ""}
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setEditDialogOpen(true)}
        >
          {t("execution.header.editDetails")}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={async () => {
            const resp = await fetch(
              `/api/v1/audit-mgmt/audits/${audit.id}/audit-pack`,
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: "{}",
              },
            );
            if (!resp.ok) return;
            const blob = await resp.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            const cd = resp.headers.get("content-disposition") ?? "";
            const m = cd.match(/filename="([^"]+)"/);
            a.download = m?.[1] ?? `audit-pack-${audit.id.slice(0, 8)}.zip`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
          }}
        >
          <Download size={14} className="mr-1" />{" "}
          {t("execution.header.auditPack")}
        </Button>
        {nextStatus[audit.status] && (
          <Button
            size="sm"
            onClick={() => handleStatusChange(nextStatus[audit.status])}
          >
            {t("advanceTo")} {t(`auditStatus.${nextStatus[audit.status]}`)}
          </Button>
        )}
      </div>

      {/* Edit-Audit-Dialog (Vollfeld-Editor) */}
      <AuditEditDialog
        open={editDialogOpen}
        onClose={() => setEditDialogOpen(false)}
        audit={audit}
        onSaved={() => {
          setEditDialogOpen(false);
          void fetchAudit();
        }}
      />

      {/* Transition dialog: conclusion capture on the transition to review/completed */}
      <Dialog
        open={transitionTo !== null}
        onOpenChange={(o) => {
          if (!o) {
            setTransitionTo(null);
            setClosureBlockers([]);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("execution.transition.title", {
                status: transitionTo ? t(`auditStatus.${transitionTo}`) : "",
              })}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-md bg-blue-50 border border-blue-200 p-3 text-xs text-blue-900">
              {t("execution.transition.isoHint")}
            </div>

            {/* Closure-Readiness-Hinweise */}
            {closureBlockers.length > 0 && (
              <div className="rounded-md bg-amber-50 border border-amber-300 p-3 text-xs">
                <p className="font-semibold text-amber-900 mb-2">
                  {t("execution.transition.blockersTitle")}
                </p>
                <ul className="space-y-1">
                  {closureBlockers.map((b) => (
                    <li
                      key={b.kind}
                      className={`flex items-start gap-2 ${
                        b.severity === "error"
                          ? "text-red-900"
                          : "text-amber-900"
                      }`}
                    >
                      <span>{b.severity === "error" ? "✗" : "⚠"}</span>
                      {/* [OP-532] Sentence per blocker kind from the
                          catalogue; the API message is English protocol
                          text and only the fallback for an unknown kind. */}
                      <span>
                        {t.has(`execution.transition.blockers.${b.kind}`)
                          ? t(`execution.transition.blockers.${b.kind}`, {
                              count: b.count ?? 0,
                            })
                          : b.message}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-amber-700">
                  {t("execution.transition.blockersHint")}
                </p>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                const conclusion = fd.get("conclusion") as string;
                if (transitionTo && conclusion) {
                  void handleStatusChange(transitionTo, conclusion);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label
                  htmlFor={`${a11yId}-audit-conclusion`}
                  className="text-sm font-medium"
                >
                  {t("execution.transition.conclusionLabel")}
                </label>
                <select
                  id={`${a11yId}-audit-conclusion`}
                  name="conclusion"
                  required
                  defaultValue={audit.conclusion ?? ""}
                  className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                >
                  <option value="">
                    {t("execution.transition.chooseConclusion")}
                  </option>
                  <option value="conforming">
                    ✓ {t("execution.transition.options.conforming")}
                  </option>
                  <option value="minor_nonconformity">
                    ◆ {t("execution.transition.options.minor_nonconformity")}
                  </option>
                  <option value="major_nonconformity">
                    ✗ {t("execution.transition.options.major_nonconformity")}
                  </option>
                  <option value="not_applicable">
                    — {t("execution.transition.options.not_applicable")}
                  </option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTransitionTo(null)}
                >
                  {t("execution.common.cancel")}
                </Button>
                <Button type="submit">
                  {t("execution.transition.submit")}
                </Button>
              </div>
            </form>
          </div>
        </DialogContent>
      </Dialog>

      {/* Context tip — guides auditors to the next sensible action
          depending on the audit phase (ISO 19011 § 6). i18n via auditMgmt.tips.*. */}
      {(() => {
        const key =
          audit.status &&
          audit.status !== "completed" &&
          audit.status !== "cancelled"
            ? `tips.${audit.status}`
            : null;
        if (!key) return null;
        let text: string;
        try {
          text = t(key);
        } catch {
          return null;
        }
        // If the key does not exist, next-intl returns the key itself
        if (text === key || text.startsWith("tips.")) return null;
        return (
          <div className="rounded-md bg-sky-50 border border-sky-200 px-3 py-2 text-xs text-sky-900 print:hidden">
            💡 <span className="font-medium">{t("tipNextStep")}:</span> {text}
          </div>
        );
      })()}

      {/* Tabs */}
      <div className="border-b border-gray-200">
        <nav className="flex gap-4 -mb-px">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`pb-3 px-1 text-sm font-medium border-b-2 transition-colors ${
                activeTab === tab.key
                  ? "border-blue-600 text-blue-600"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Tab Content */}
      {activeTab === "overview" && <OverviewTab audit={audit} />}
      {activeTab === "checklists" && <ChecklistsTab auditId={params.id} />}
      {activeTab === "activities" && <ActivitiesTab auditId={params.id} />}
      {activeTab === "findings" && <FindingsTab auditId={params.id} />}
      {activeTab === "report" && <ReportTab audit={audit} />}
    </div>
  );
}

// ─── Overview Tab ────────────────────────────────────────────

function OverviewTab({ audit }: { audit: AuditDetail }) {
  const t = useTranslations("auditMgmt");
  const { formatDay } = useDateFormat();
  const day = (d: string | null | undefined) => (d ? formatDay(d) : "-");

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-4">
        <h2 className="text-base font-semibold text-gray-900">
          {t("details")}
        </h2>
        <dl className="space-y-3 text-sm">
          <InfoRow
            label={t("auditType")}
            value={t(
              `auditTypes.${audit.auditType === "follow_up" ? "followUp" : audit.auditType}`,
            )}
          />
          <InfoRow label={t("description")} value={audit.description ?? "-"} />
          <InfoRow label={t("scope")} value={audit.scopeDescription ?? "-"} />
          <InfoRow label={t("plannedStart")} value={day(audit.plannedStart)} />
          <InfoRow label={t("plannedEnd")} value={day(audit.plannedEnd)} />
          <InfoRow label={t("actualStart")} value={day(audit.actualStart)} />
          <InfoRow label={t("actualEnd")} value={day(audit.actualEnd)} />
        </dl>
      </div>
      <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-4">
        <h2 className="text-base font-semibold text-gray-900">{t("team")}</h2>
        <dl className="space-y-3 text-sm">
          <InfoRow label={t("lead")} value={audit.leadAuditorName ?? "-"} />
          <InfoRow
            label={t("findingCount")}
            value={String(audit.findingCount ?? 0)}
          />
          {audit.conclusion && (
            <InfoRow
              label={t("conclusion")}
              value={t(`conclusions.${audit.conclusion}`)}
            />
          )}
        </dl>
        {audit.scopeFrameworks && audit.scopeFrameworks.length > 0 && (
          <div>
            <p className="text-xs font-medium text-gray-500 mb-2">
              {t("frameworks")}
            </p>
            <div className="flex flex-wrap gap-1">
              {audit.scopeFrameworks.map((fw) => (
                <Badge key={fw} variant="outline">
                  {frameworkName(fw)}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Full-field editor for audit details ─────────────────────
// Covers the fields that ISO 19011 / IIA 2330 require but that
// were so far hidden in the create form + read-only overview:
//   scope{Description, Processes, Departments, Frameworks}, actual dates,
//   conclusion, auditorIds (comma-separated). Lead/auditee IDs are UUIDs
//   and are NOT maintained as free text here — that needs the
//   user picker (separate story).

function AuditEditDialog({
  open,
  onClose,
  audit,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  audit: AuditDetail;
  onSaved: () => void;
}) {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control.
  const a11yId = useId();

  const t = useTranslations("auditMgmt");
  const apiErrorMessage = useApiErrorMessage();
  const [saving, setSaving] = useState(false);
  const [auditors, setAuditors] = useState<
    Array<{ id: string; name: string | null; email: string; role: string }>
  >([]);

  // Load the auditor list once when the dialog opens
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/v1/audit-mgmt/auditors");
        if (r.ok) {
          const j = await r.json();
          if (!cancelled) setAuditors(j.data ?? []);
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  const handleSave = async (formData: FormData) => {
    const parseCsv = (v: string | null): string[] | undefined => {
      if (!v) return undefined;
      const arr = v
        .split(/[,;\n]/)
        .map((s) => s.trim())
        .filter(Boolean);
      return arr.length > 0 ? arr : undefined;
    };

    const auditorIdsRaw = formData.getAll("auditorIds") as string[];

    const body: Record<string, unknown> = {
      title: formData.get("title") as string,
      description: (formData.get("description") as string) || undefined,
      scopeDescription:
        (formData.get("scopeDescription") as string) || undefined,
      scopeProcesses: parseCsv(formData.get("scopeProcesses") as string),
      scopeDepartments: parseCsv(formData.get("scopeDepartments") as string),
      scopeFrameworks: parseCsv(formData.get("scopeFrameworks") as string),
      plannedStart: (formData.get("plannedStart") as string) || undefined,
      plannedEnd: (formData.get("plannedEnd") as string) || undefined,
      leadAuditorId: (formData.get("leadAuditorId") as string) || undefined,
      auditorIds:
        auditorIdsRaw.filter(Boolean).length > 0
          ? auditorIdsRaw.filter(Boolean)
          : [],
      // actualStart/End + conclusion are maintained via the status transition endpoint,
      // NOT via PUT /audits/[id] (whose schema updateAuditSchema
      // does not contain them). We therefore only touch planning/scope fields.
    };

    setSaving(true);
    try {
      const res = await fetch(`/api/v1/audit-mgmt/audits/${audit.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        onSaved();
      } else {
        alert(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("execution.errors.save"),
          ),
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("execution.editDialog.title")}</DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave(new FormData(e.currentTarget));
          }}
          className="space-y-4"
        >
          <div>
            <label className="text-sm font-medium">{t("auditTitle")}</label>
            <Input name="title" required defaultValue={audit.title} />
          </div>
          <div>
            <label className="text-sm font-medium">{t("description")}</label>
            <textarea
              name="description"
              rows={2}
              defaultValue={audit.description ?? ""}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium">{t("plannedStart")}</label>
              <Input
                name="plannedStart"
                type="date"
                defaultValue={audit.plannedStart ?? ""}
              />
            </div>
            <div>
              <label className="text-sm font-medium">{t("plannedEnd")}</label>
              <Input
                name="plannedEnd"
                type="date"
                defaultValue={audit.plannedEnd ?? ""}
              />
            </div>
          </div>

          {/* Auditor-Team */}
          <fieldset className="border border-gray-200 rounded-md p-3 space-y-3">
            <legend className="text-xs font-semibold text-gray-600 px-1">
              {t("execution.editDialog.teamLegend")}
            </legend>
            <div>
              <label
                htmlFor={`${a11yId}-lead-auditor`}
                className="text-sm font-medium"
              >
                {t("execution.editDialog.leadAuditor")}
              </label>
              <select
                id={`${a11yId}-lead-auditor`}
                name="leadAuditorId"
                defaultValue={audit.leadAuditorId ?? ""}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="">
                  {t("execution.editDialog.nobodyAssigned")}
                </option>
                {auditors.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name ?? u.email}
                    {u.role === "admin"
                      ? ` (${t("execution.editDialog.roleAdmin")})`
                      : ""}
                  </option>
                ))}
              </select>
            </div>
            {auditors.length > 0 && (
              <div>
                {/* [WP12 · S14-09] A group of checkboxes needs a GROUP name,
                    not a <label> pointing at nothing. role="group" +
                    aria-labelledby conveys "these checkboxes belong together
                    and are called Audit-Team". */}
                <span
                  id={`${a11yId}-audit-team`}
                  className="text-sm font-medium"
                >
                  {t("execution.editDialog.auditTeam")}
                </span>
                <div
                  role="group"
                  aria-labelledby={`${a11yId}-audit-team`}
                  className="rounded-md border border-gray-200 p-2 max-h-40 overflow-y-auto space-y-1"
                >
                  {auditors.map((u) => (
                    <label
                      key={u.id}
                      className="flex items-center gap-2 text-sm cursor-pointer hover:bg-gray-50 px-1 py-0.5 rounded"
                    >
                      <input
                        type="checkbox"
                        name="auditorIds"
                        value={u.id}
                        defaultChecked={
                          audit.auditorIds?.includes(u.id) ?? false
                        }
                        className="h-4 w-4"
                      />
                      <span>{u.name ?? u.email}</span>
                      {u.role === "admin" && (
                        <span className="text-[10px] text-gray-400">
                          · {t("execution.editDialog.roleAdmin")}
                        </span>
                      )}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </fieldset>

          <fieldset className="border border-gray-200 rounded-md p-3 space-y-3">
            <legend className="text-xs font-semibold text-gray-600 px-1">
              {t("execution.editDialog.scopeLegend")}
            </legend>
            <div>
              <label
                htmlFor={`${a11yId}-scope-description`}
                className="text-sm font-medium"
              >
                {t("execution.editDialog.scopeDescription")}
              </label>
              <textarea
                id={`${a11yId}-scope-description`}
                name="scopeDescription"
                rows={2}
                defaultValue={audit.scopeDescription ?? ""}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                placeholder={t(
                  "execution.editDialog.scopeDescriptionPlaceholder",
                )}
              />
            </div>
            <div>
              <label className="text-sm font-medium">
                {t("execution.editDialog.processes")}{" "}
                <span className="text-xs font-normal text-gray-400">
                  {t("execution.editDialog.commaSeparated")}
                </span>
              </label>
              <Input
                name="scopeProcesses"
                defaultValue={(audit.scopeProcesses ?? []).join(", ")}
              />
            </div>
            <div>
              <label className="text-sm font-medium">
                {t("execution.editDialog.departments")}{" "}
                <span className="text-xs font-normal text-gray-400">
                  {t("execution.editDialog.commaSeparated")}
                </span>
              </label>
              <Input
                name="scopeDepartments"
                defaultValue={(audit.scopeDepartments ?? []).join(", ")}
              />
            </div>
            <div>
              <label className="text-sm font-medium">
                {t("execution.editDialog.frameworks")}{" "}
                <span className="text-xs font-normal text-gray-400">
                  {t("execution.editDialog.commaSeparated")}
                </span>
              </label>
              <Input
                name="scopeFrameworks"
                defaultValue={(audit.scopeFrameworks ?? []).join(", ")}
                placeholder={t("execution.editDialog.frameworksPlaceholder")}
              />
            </div>
          </fieldset>

          <div className="rounded-md bg-blue-50 border border-blue-200 p-3 text-xs text-blue-900">
            <strong>{t("execution.editDialog.noteLabel")}</strong>{" "}
            {t("execution.editDialog.noteText")}
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t">
            <Button type="button" variant="outline" onClick={onClose}>
              {t("execution.common.cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? t("execution.common.saving") : t("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-gray-500">{label}</dt>
      <dd className="text-gray-900 font-medium text-right max-w-[60%]">
        {value}
      </dd>
    </div>
  );
}

// ─── ISO 19011-compliant labels (DE) ─────────────────────────
// Central, so that items table + dialog + report label identically.
// i18n-capable helpers: they take a next-intl translator instead of
// returning hard-coded strings. For DE the labels stay identical
// to the previous hard-coded version (see auditMgmt.results / auditMgmt.methods
// in apps/web/messages/{de,en}/common.json), in EN
// "Major Nonconformity" / "Document Review" etc. is output automatically.
//
// `t` is typed broadly here as `(key: string) => string` so that any
// next-intl translator is assignable. In the helper we call `t(key)` without
// variables — that is compatible with all next-intl versions.
type TFn = (key: string) => string;

function resultLabel(r: string | null | undefined, t: TFn): string {
  if (!r) return t("results.open");
  // Defensive fallback: if the key does not exist (e.g. a new enum value
  // without an i18n update), next-intl returns the key itself.
  const key = `results.${r}`;
  const translated = t(key);
  if (translated === key || translated.startsWith("results.")) return r;
  return translated;
}

function methodLabel(m: string | null | undefined, t: TFn): string {
  if (!m) return "";
  const key = `methods.${m}`;
  const translated = t(key);
  if (translated === key || translated.startsWith("methods.")) return m;
  return translated;
}

/**
 * Translate a stored enum value through `key`, falling back to the raw value
 * when the catalogue has no entry for it (a new enum value without a label).
 * next-intl answers a missing key with the key path itself, optionally
 * prefixed by the namespace.
 */
function labelOr(t: TFn, key: string, fallback: string): string {
  const translated = t(key);
  if (translated === key || translated.endsWith(`.${key}`)) return fallback;
  return translated;
}

function methodIcon(m: string | null | undefined): string {
  switch (m) {
    case "interview":
      return "👤";
    case "document_review":
      return "📄";
    case "observation":
      return "👁";
    case "walkthrough":
      return "🚶";
    case "technical_test":
      return "🔧";
    case "sampling":
      return "🎯";
    case "reperformance":
      return "🔁";
    default:
      return "•";
  }
}

// ─── MethodEntriesEditor ─────────────────────────────────────
// List of typed audit evidence. Each entry is a piece of evidence of its own
// with method-specific fields (interview → person, sample → population+IDs,
// etc.). The auditor can create any number of entries — per assessment
// 2–4 pieces of evidence are usually needed (ISO 19011 § 6.4.7 para. 2).

type MethodKind = MethodEntry["method"];

// Local type for partially filled entries (during input);
// id is always set.
type EditableMethodEntry = Partial<MethodEntry> & {
  id: string;
  method: MethodKind;
};

function newMethodEntry(method: MethodKind): EditableMethodEntry {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return { id, method };
}

function MethodEntriesEditor({
  value,
  onChange,
}: {
  value: EditableMethodEntry[];
  onChange: (next: EditableMethodEntry[]) => void;
}) {
  const t = useTranslations("auditMgmt");
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  const update = (id: string, patch: Partial<EditableMethodEntry>) => {
    onChange(
      value.map((e) =>
        e.id === id ? ({ ...e, ...patch } as EditableMethodEntry) : e,
      ),
    );
  };
  const remove = (id: string) => {
    onChange(value.filter((e) => e.id !== id));
  };
  const add = (method: MethodKind) => {
    onChange([...value, newMethodEntry(method)]);
    setAddMenuOpen(false);
  };

  return (
    <div className="space-y-2">
      {/* Entries */}
      {value.length === 0 && (
        <div className="text-xs text-gray-400 border border-dashed border-gray-200 rounded-md p-4 text-center">
          {t("execution.evidence.empty")}
        </div>
      )}
      {value.map((entry, idx) => (
        <MethodEntryCard
          key={entry.id}
          entry={entry}
          index={idx}
          onChange={(patch) => update(entry.id, patch)}
          onRemove={() => remove(entry.id)}
        />
      ))}

      {/* Add-Dropdown */}
      <div className="relative">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setAddMenuOpen((v) => !v)}
        >
          <Plus size={14} className="mr-1" />
          {t("execution.evidence.add")}
          <ChevronDown size={12} className="ml-1" />
        </Button>
        {addMenuOpen && (
          <div className="absolute left-0 top-full mt-1 w-72 rounded-md border border-gray-200 bg-white shadow-lg z-20">
            {(
              [
                "interview",
                "document_review",
                "observation",
                "walkthrough",
                "technical_test",
                "sampling",
                "reperformance",
              ] as const
            ).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => add(m)}
                className="w-full text-left px-3 py-2 text-sm text-gray-700 hover:bg-blue-50 flex items-center gap-2"
              >
                <span className="w-5 text-center">{methodIcon(m)}</span>
                <span>{methodLabel(m, t)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {value.length >= 2 && (
        <p className="text-[11px] text-emerald-600">
          ✓ {t("execution.evidence.combined", { count: value.length })}
        </p>
      )}
    </div>
  );
}

function MethodEntryCard({
  entry,
  index,
  onChange,
  onRemove,
}: {
  entry: EditableMethodEntry;
  index: number;
  onChange: (patch: Partial<EditableMethodEntry>) => void;
  onRemove: () => void;
}) {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control.
  const a11yId = useId();

  const t = useTranslations("auditMgmt");
  return (
    <div className="rounded-md border border-gray-200 bg-white p-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-lg" aria-hidden>
            {methodIcon(entry.method)}
          </span>
          <div>
            <p className="text-sm font-semibold text-gray-900">
              #{index + 1} · {methodLabel(entry.method, t)}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="text-gray-400 hover:text-red-600 p-1"
          aria-label={t("execution.evidence.remove")}
          title={t("execution.evidence.remove")}
        >
          <X size={14} />
        </button>
      </div>

      {/* Gemeinsame Felder: Datum + Notizen */}
      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-1">
          <label
            htmlFor={`${a11yId}-date`}
            className="text-xs font-medium text-gray-600"
          >
            {t("execution.evidence.date")}
          </label>
          <Input
            id={`${a11yId}-date`}
            type="date"
            value={entry.date ?? ""}
            onChange={(e) => onChange({ date: e.target.value || undefined })}
            className="text-sm"
          />
        </div>
        <div className="col-span-2">
          <label
            htmlFor={`${a11yId}-evidence-short-note`}
            className="text-xs font-medium text-gray-600"
          >
            {t("execution.evidence.shortNote")}
          </label>
          <Input
            id={`${a11yId}-evidence-short-note`}
            value={entry.notes ?? ""}
            onChange={(e) => onChange({ notes: e.target.value || undefined })}
            placeholder={t("execution.evidence.shortNotePlaceholder")}
            className="text-sm"
          />
        </div>
      </div>

      {/* Methoden-spezifische Felder */}
      {entry.method === "interview" && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor={`${a11yId}-person`}
              className="text-xs font-medium text-gray-600"
            >
              {t("execution.evidence.person")}
            </label>
            <Input
              id={`${a11yId}-person`}
              value={
                (entry as MethodEntry & { interviewee?: string }).interviewee ??
                ""
              }
              onChange={(e) =>
                onChange({
                  interviewee: e.target.value || undefined,
                } as Partial<EditableMethodEntry>)
              }
              placeholder={t("execution.evidence.personPlaceholder")}
            />
          </div>
          <div>
            <label
              htmlFor={`${a11yId}-role-function`}
              className="text-xs font-medium text-gray-600"
            >
              {t("execution.evidence.role")}
            </label>
            <Input
              id={`${a11yId}-role-function`}
              value={
                (entry as MethodEntry & { intervieweeRole?: string })
                  .intervieweeRole ?? ""
              }
              onChange={(e) =>
                onChange({
                  intervieweeRole: e.target.value || undefined,
                } as Partial<EditableMethodEntry>)
              }
              placeholder={t("execution.evidence.rolePlaceholder")}
            />
          </div>
        </div>
      )}

      {entry.method === "document_review" && (
        <DocumentReviewFields entry={entry} onChange={onChange} />
      )}

      {entry.method === "observation" && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor={`${a11yId}-location`}
              className="text-xs font-medium text-gray-600"
            >
              {t("execution.evidence.location")}
            </label>
            <Input
              id={`${a11yId}-location`}
              value={
                (entry as MethodEntry & { location?: string }).location ?? ""
              }
              onChange={(e) =>
                onChange({
                  location: e.target.value || undefined,
                } as Partial<EditableMethodEntry>)
              }
              placeholder={t("execution.evidence.locationPlaceholder")}
            />
          </div>
          <div>
            <label
              htmlFor={`${a11yId}-observed-process`}
              className="text-xs font-medium text-gray-600"
            >
              {t("execution.evidence.observedProcess")}
            </label>
            <Input
              id={`${a11yId}-observed-process`}
              value={
                (entry as MethodEntry & { observedProcess?: string })
                  .observedProcess ?? ""
              }
              onChange={(e) =>
                onChange({
                  observedProcess: e.target.value || undefined,
                } as Partial<EditableMethodEntry>)
              }
              placeholder={t("execution.evidence.observedProcessPlaceholder")}
            />
          </div>
        </div>
      )}

      {entry.method === "walkthrough" && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor={`${a11yId}-process-activity`}
              className="text-xs font-medium text-gray-600"
            >
              {t("execution.evidence.processActivity")}
            </label>
            <Input
              id={`${a11yId}-process-activity`}
              value={
                (entry as MethodEntry & { process?: string }).process ?? ""
              }
              onChange={(e) =>
                onChange({
                  process: e.target.value || undefined,
                } as Partial<EditableMethodEntry>)
              }
              placeholder={t("execution.evidence.processActivityPlaceholder")}
            />
          </div>
          <div>
            <label
              htmlFor={`${a11yId}-participants`}
              className="text-xs font-medium text-gray-600"
            >
              {t("execution.evidence.participants")}
            </label>
            <Input
              id={`${a11yId}-participants`}
              value={
                (entry as MethodEntry & { participants?: string })
                  .participants ?? ""
              }
              onChange={(e) =>
                onChange({
                  participants: e.target.value || undefined,
                } as Partial<EditableMethodEntry>)
              }
              placeholder={t("execution.evidence.participantsPlaceholder")}
            />
          </div>
        </div>
      )}

      {entry.method === "technical_test" && (
        <div className="space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label
                htmlFor={`${a11yId}-system`}
                className="text-xs font-medium text-gray-600"
              >
                {t("execution.evidence.system")}
              </label>
              <Input
                id={`${a11yId}-system`}
                value={
                  (entry as MethodEntry & { system?: string }).system ?? ""
                }
                onChange={(e) =>
                  onChange({
                    system: e.target.value || undefined,
                  } as Partial<EditableMethodEntry>)
                }
                placeholder={t("execution.evidence.systemPlaceholder")}
              />
            </div>
            <div>
              <label
                htmlFor={`${a11yId}-test-description`}
                className="text-xs font-medium text-gray-600"
              >
                {t("execution.evidence.testDescription")}
              </label>
              <Input
                id={`${a11yId}-test-description`}
                value={
                  (entry as MethodEntry & { testDescription?: string })
                    .testDescription ?? ""
                }
                onChange={(e) =>
                  onChange({
                    testDescription: e.target.value || undefined,
                  } as Partial<EditableMethodEntry>)
                }
                placeholder={t("execution.evidence.testDescriptionPlaceholder")}
              />
            </div>
          </div>
          <div>
            <label
              htmlFor={`${a11yId}-test-result`}
              className="text-xs font-medium text-gray-600"
            >
              {t("execution.evidence.testResult")}
            </label>
            <textarea
              id={`${a11yId}-test-result`}
              value={
                (entry as MethodEntry & { testResult?: string }).testResult ??
                ""
              }
              onChange={(e) =>
                onChange({
                  testResult: e.target.value || undefined,
                } as Partial<EditableMethodEntry>)
              }
              rows={2}
              placeholder={t("execution.evidence.testResultPlaceholder")}
              className="w-full rounded-md border border-gray-300 px-2 py-1 text-sm"
            />
          </div>
        </div>
      )}

      {entry.method === "sampling" && (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label
                htmlFor={`${a11yId}-population-n`}
                className="text-xs font-medium text-gray-600"
              >
                {t("execution.evidence.population")}
              </label>
              <Input
                id={`${a11yId}-population-n`}
                type="number"
                min={0}
                value={
                  (entry as MethodEntry & { populationSize?: number })
                    .populationSize ?? ""
                }
                onChange={(e) =>
                  onChange({
                    populationSize: e.target.value
                      ? Math.max(0, parseInt(e.target.value, 10))
                      : undefined,
                  } as Partial<EditableMethodEntry>)
                }
                placeholder={t("execution.evidence.populationPlaceholder")}
              />
            </div>
            <div>
              <label
                htmlFor={`${a11yId}-sample-n`}
                className="text-xs font-medium text-gray-600"
              >
                {t("execution.evidence.sampleSize")}
              </label>
              <Input
                id={`${a11yId}-sample-n`}
                type="number"
                min={0}
                value={
                  (entry as MethodEntry & { sampleSize?: number }).sampleSize ??
                  ""
                }
                onChange={(e) =>
                  onChange({
                    sampleSize: e.target.value
                      ? Math.max(0, parseInt(e.target.value, 10))
                      : undefined,
                  } as Partial<EditableMethodEntry>)
                }
                placeholder={t("execution.evidence.sampleSizePlaceholder")}
              />
            </div>
            <div>
              <label
                htmlFor={`${a11yId}-selection-method`}
                className="text-xs font-medium text-gray-600"
              >
                {t("execution.evidence.selectionMethod")}
              </label>
              <Input
                id={`${a11yId}-selection-method`}
                value={
                  (entry as MethodEntry & { selectionMethod?: string })
                    .selectionMethod ?? ""
                }
                onChange={(e) =>
                  onChange({
                    selectionMethod: e.target.value || undefined,
                  } as Partial<EditableMethodEntry>)
                }
                placeholder={t("execution.evidence.selectionMethodPlaceholder")}
              />
            </div>
          </div>
          <div>
            <label
              htmlFor={`${a11yId}-field`}
              className="text-xs font-medium text-gray-600"
            >
              {t("execution.evidence.sampleIds")}
            </label>
            <textarea
              id={`${a11yId}-field`}
              value={(
                (entry as MethodEntry & { sampleIds?: string[] }).sampleIds ??
                []
              ).join(", ")}
              onChange={(e) => {
                const arr = e.target.value
                  .split(/[,;\n]/)
                  .map((s) => s.trim())
                  .filter(Boolean);
                onChange({
                  sampleIds: arr.length > 0 ? arr : undefined,
                } as Partial<EditableMethodEntry>);
              }}
              rows={2}
              placeholder="TKT-1234, CHG-9001, USR-42, …"
              className="w-full rounded-md border border-gray-300 px-2 py-1 text-sm font-mono"
            />
          </div>
        </div>
      )}

      {entry.method === "reperformance" && (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor={`${a11yId}-traced-activity`}
              className="text-xs font-medium text-gray-600"
            >
              {t("execution.evidence.reperformedActivity")}
            </label>
            <Input
              id={`${a11yId}-traced-activity`}
              value={
                (entry as MethodEntry & { activity?: string }).activity ?? ""
              }
              onChange={(e) =>
                onChange({
                  activity: e.target.value || undefined,
                } as Partial<EditableMethodEntry>)
              }
              placeholder={t(
                "execution.evidence.reperformedActivityPlaceholder",
              )}
            />
          </div>
          <div>
            <label
              htmlFor={`${a11yId}-baseline-comparison`}
              className="text-xs font-medium text-gray-600"
            >
              {t("execution.evidence.baseline")}
            </label>
            <Input
              id={`${a11yId}-baseline-comparison`}
              value={
                (entry as MethodEntry & { baseline?: string }).baseline ?? ""
              }
              onChange={(e) =>
                onChange({
                  baseline: e.target.value || undefined,
                } as Partial<EditableMethodEntry>)
              }
              placeholder={t("execution.evidence.baselinePlaceholder")}
            />
          </div>
        </div>
      )}
    </div>
  );
}

// Document list — its own sub-list within the document review entry.
function DocumentReviewFields({
  entry,
  onChange,
}: {
  entry: EditableMethodEntry;
  onChange: (patch: Partial<EditableMethodEntry>) => void;
}) {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id per instance: this editor
  // renders once per method entry, so a fixed id would collide and every
  // `aria-labelledby` would resolve to the first instance's heading.
  const a11yId = useId();
  const t = useTranslations("auditMgmt");
  const docs =
    (
      entry as MethodEntry & {
        documents?: Array<{
          title: string;
          reference?: string;
          version?: string;
        }>;
      }
    ).documents ?? [];

  const update = (
    idx: number,
    patch: Partial<{ title: string; reference: string; version: string }>,
  ) => {
    const next = docs.map((d, i) => (i === idx ? { ...d, ...patch } : d));
    onChange({ documents: next } as Partial<EditableMethodEntry>);
  };
  const removeAt = (idx: number) => {
    const next = docs.filter((_, i) => i !== idx);
    onChange({
      documents: next.length > 0 ? next : undefined,
    } as Partial<EditableMethodEntry>);
  };
  const addDoc = () => {
    onChange({
      documents: [...docs, { title: "" }],
    } as Partial<EditableMethodEntry>);
  };

  return (
    <div className="space-y-1.5">
      {/* [WP12 · S14-09] Heads a repeating row editor, not one control. */}
      <span
        id={`${a11yId}-checked-docs`}
        className="text-xs font-medium text-gray-600"
      >
        {t("execution.evidence.checkedDocs")}
      </span>
      {docs.length === 0 && (
        <p className="text-[11px] text-gray-400">
          {t("execution.evidence.noDocs")}
        </p>
      )}
      {docs.map((d, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr_80px_24px] gap-1.5">
          <Input
            value={d.title}
            onChange={(e) => update(i, { title: e.target.value })}
            placeholder={t("execution.evidence.docTitlePlaceholder")}
          />
          <Input
            value={d.reference ?? ""}
            onChange={(e) => update(i, { reference: e.target.value })}
            placeholder={t("execution.evidence.docReferencePlaceholder")}
          />
          <Input
            value={d.version ?? ""}
            onChange={(e) => update(i, { version: e.target.value })}
            placeholder="v3.2"
          />
          <button
            type="button"
            onClick={() => removeAt(i)}
            className="text-gray-400 hover:text-red-600"
            aria-label={t("execution.evidence.removeDoc")}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={addDoc}
        className="text-xs text-blue-600 hover:text-blue-800 inline-flex items-center gap-1"
      >
        <Plus size={12} /> {t("execution.evidence.addDoc")}
      </button>
    </div>
  );
}

// ─── Checklists Tab ──────────────────────────────────────────

// Rating options of the evaluate dialog (ISO 19011 § 3.4), in display order.
// Labels and hints live in `auditMgmt.execution.evaluate.{options,hints}`.
const EVALUATION_OPTIONS = [
  { value: "positive", icon: "★" },
  { value: "conforming", icon: "✓" },
  { value: "opportunity_for_improvement", icon: "💡" },
  { value: "observation", icon: "⚠" },
  { value: "minor_nonconformity", icon: "◆" },
  { value: "major_nonconformity", icon: "✗" },
  { value: "not_applicable", icon: "—" },
] as const;

function ChecklistsTab({ auditId }: { auditId: string }) {
  // [OP-506] The export is written in the language of the UI.
  const locale = useLocale();
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control.
  const a11yId = useId();

  const t = useTranslations("auditMgmt");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDay } = useDateFormat();
  const queryClient = useQueryClient();
  // The user's explicit choice; the effective selection (with the first
  // checklist as default) is derived further below during render.
  const [selectedChecklistState, setSelectedChecklist] = useState<
    string | null
  >(null);
  const [generating, setGenerating] = useState(false);
  // [OP-498] Framework import and manual items run through their own dialogs.
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [addItemOpen, setAddItemOpen] = useState(false);
  const [importResult, setImportResult] =
    useState<ChecklistImportResult | null>(null);
  const [findingNotice, setFindingNotice] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const [evaluateItem, setEvaluateItem] = useState<AuditChecklistItem | null>(
    null,
  );
  // Evidence IDs currently being maintained in the evaluate dialog —
  // initially from item.evidenceIds, changed via add/remove buttons,
  // only sent as evidenceIds to PUT .../items/[itemId] on submit.
  const [evaluateEvidenceIds, setEvaluateEvidenceIds] = useState<string[]>([]);
  const [evidencePickerOpen, setEvidencePickerOpen] = useState(false);
  const [createFindingItem, setCreateFindingItem] =
    useState<AuditChecklistItem | null>(null);
  const [risks, setRisks] = useState<
    Array<{ id: string; title: string; riskCategory?: string | null }>
  >([]);
  // Fetch risks for the risk-picker in the create-finding dialog. The
  // catalogs for the framework import are loaded by ChecklistImportDialog.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // [ARCTOS-FULL-2026-08-31 · OP-050] `limit=200` ⇒ 422; the `catch`
        // next to it names the outcome itself ("UI falls back to
        // empty lists"). As a result the risk selection in the finding dialog
        // was permanently empty, and a finding could not be linked to the
        // risk that triggered it.
        const rows = await fetchAllPages<{
          id: string;
          title: string;
          riskCategory?: string | null;
        }>("/api/v1/risks");
        if (!cancelled) {
          setRisks(
            rows.map((x) => ({
              id: x.id,
              title: x.title,
              riskCategory: x.riskCategory,
            })),
          );
        }
      } catch (err) {
        console.error("audit/executions: risk list not loaded", err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // [OP-245 · Shape A] Checklists, items and evidence pool via
  // `@tanstack/react-query` instead of an effect plus mirrored loading and
  // data state (pattern from Wave 7b, `dashboard/page.tsx`). A
  // non-ok response yields an empty list as before.
  const {
    data: checklists = NO_CHECKLISTS,
    isPending: loading,
    refetch: refetchChecklists,
  } = useQuery<AuditChecklist[]>({
    queryKey: ["audit-mgmt", "audits", auditId, "checklists"],
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/audit-mgmt/audits/${auditId}/checklists?limit=100`,
      );
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as AuditChecklist[];
    },
  });

  const fetchChecklists = useCallback(async () => {
    await refetchChecklists();
  }, [refetchChecklists]);

  // [OP-245 · Shape E, move 3] Auto-select first checklist: derived during
  // render instead of being set in a trailing effect. The
  // user's explicit choice stays in state; without a choice the
  // first checklist applies.
  const selectedChecklist = selectedChecklistState ?? checklists[0]?.id ?? null;

  // The items hang off the selected checklist: it is part of the key,
  // and without a selection the query fetches nothing.
  const { data: items = NO_ITEMS } = useQuery<AuditChecklistItem[]>({
    queryKey: checklistItemsQueryKey(auditId, selectedChecklist ?? ""),
    enabled: selectedChecklist !== null,
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/audit-mgmt/audits/${auditId}/checklists/${selectedChecklist}/items`,
      );
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as AuditChecklistItem[];
    },
  });

  // Invalidates exactly the checklist that is passed — so the
  // call sites (after generate, duplicate, evaluate, import)
  // stay unchanged. For a checklist that has only just been selected, the
  // key change fetches the items anyway; the invalidation does no harm.
  const fetchItems = useCallback(
    async (checklistId: string) => {
      await queryClient.invalidateQueries({
        queryKey: checklistItemsQueryKey(auditId, checklistId),
      });
    },
    [queryClient, auditId],
  );

  // Load the evidence pool (scope: org-wide, so that the auditor can link everything
  // that makes sense in the audit context — control tests, existing audit
  // evidence, policy documents etc.)
  const { data: evidencePool = NO_EVIDENCE } = useQuery<EvidencePoolEntry[]>({
    queryKey: ["evidence", "pool", { limit: 100, sortDir: "desc" }],
    queryFn: async () => {
      try {
        const res = await fetch("/api/v1/evidence?limit=100&sortDir=desc");
        if (!res.ok) return [];
        const json = await res.json();
        return (json.data ?? []) as EvidencePoolEntry[];
      } catch {
        // still usable with empty pool
        return [];
      }
    },
  });

  // Task 13 filter over the items table.
  const [resultFilter, setResultFilter] = useState<string>("");
  const [methodFilter, setMethodFilter] = useState<string>("");

  // Selected result value + method entries list in the dialog.
  // methodEntries: each entry is a typed piece of evidence with its own
  // detail fields (ISO 19011 § 6.4.5/6.4.7).
  const [selectedResult, setSelectedResult] = useState<string>("");
  const [methodEntries, setMethodEntries] = useState<EditableMethodEntry[]>([]);

  // When the evaluate dialog opens: pull the evidence list + form state from the item,
  // so that the dialog shows the current state.
  // [OP-245 · Shape E, move 2] Prefilling and resetting belong in the
  // handlers that open or close the dialog — not in an effect
  // that trails the state change.
  const openEvaluateDialog = useCallback((target: AuditChecklistItem) => {
    const item = target as AuditChecklistItem & {
      methodEntries?: MethodEntry[] | null;
    };
    setEvaluateItem(target);
    setEvaluateEvidenceIds(item.evidenceIds ?? []);
    setSelectedResult(item.result ?? "");
    // Copy defensively — we do not mutate the entries list in place,
    // but the server response may be jsonb-frozen/flat.
    setMethodEntries(
      (item.methodEntries ?? []).map((e) => ({
        ...e,
      })) as EditableMethodEntry[],
    );
    setEvidencePickerOpen(false);
  }, []);

  const closeEvaluateDialog = useCallback(() => {
    setEvaluateItem(null);
    setEvaluateEvidenceIds([]);
    setSelectedResult("");
    setMethodEntries([]);
  }, []);

  // Auto-generate from the org's controls; picking a catalog is the
  // import dialog's job (OP-498).
  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const payload: Record<string, unknown> = {};
      const res = await fetch(
        `/api/v1/audit-mgmt/audits/${auditId}/checklists/generate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (res.ok) {
        // Select the newly generated checklist directly, so that the items
        // become visible immediately — otherwise the user would first have to click
        // the checklist button manually.
        const json = await res.json().catch(() => null);
        const newId: string | undefined = json?.data?.checklist?.id;
        await fetchChecklists();
        if (newId) {
          setSelectedChecklist(newId);
          void fetchItems(newId);
        }
      } else {
        alert(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("execution.errors.generate"),
          ),
        );
      }
    } finally {
      setGenerating(false);
    }
  };

  // [OP-498] After an import: show the checklist the items went into.
  const handleImported = async (result: ChecklistImportResult) => {
    setImportResult(result);
    await fetchChecklists();
    setSelectedChecklist(result.checklistId);
    void fetchItems(result.checklistId);
  };

  const handleEvaluate = async (
    itemId: string,
    formData: FormData,
    evidenceIds: string[],
    entries: EditableMethodEntry[],
  ) => {
    if (!selectedChecklist) return;

    // Only send fully filled entries to the server — empty shells
    // (entry with only method+id, not a single filled field) are filtered out
    // defensively because of the Zod validation. The user can create them anew
    // the next time the dialog is opened.
    const cleanedEntries = entries
      .map((e) => {
        // Basic cleanup: empty strings to undefined
        const cleaned: Record<string, unknown> = { id: e.id, method: e.method };
        for (const [k, v] of Object.entries(e)) {
          if (k === "id" || k === "method") continue;
          if (v === "" || v === null || v === undefined) continue;
          if (Array.isArray(v) && v.length === 0) continue;
          cleaned[k] = v;
        }
        return cleaned;
      })
      .filter((e) => Object.keys(e).length > 2 || entries.length > 0);
    // If entries exist, pass all of them on (empty shells are also
    // valid, because all detail fields are optional) — filtered above only
    // to normalise `""` → `undefined`.

    const body: Record<string, unknown> = {
      result: formData.get("result") as string,
      notes: (formData.get("notes") as string) || undefined,
      evidenceIds,
      criterionReference:
        (formData.get("criterionReference") as string) || undefined,
      methodEntries: cleanedEntries.length > 0 ? cleanedEntries : undefined,
      riskRating: (formData.get("riskRating") as string) || undefined,
      correctiveActionSuggestion:
        (formData.get("correctiveActionSuggestion") as string) || undefined,
      remediationDeadline:
        (formData.get("remediationDeadline") as string) || undefined,
    };

    const res = await fetch(
      `/api/v1/audit-mgmt/audits/${auditId}/checklists/${selectedChecklist}/items/${itemId}`,
      {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );

    if (res.ok) {
      closeEvaluateDialog();
      void fetchItems(selectedChecklist);
      void fetchChecklists();
    } else {
      alert(
        apiErrorMessage(
          await apiErrorFromResponse(res),
          t("execution.errors.save"),
        ),
      );
    }
  };

  const handleDuplicateChecklist = async (
    checklistId: string,
    name: string,
  ) => {
    if (!confirm(t("execution.checklists.confirmDuplicate", { name }))) return;
    const res = await fetch(
      `/api/v1/audit-mgmt/audits/${auditId}/checklists/${checklistId}/duplicate`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      },
    );
    if (res.ok) {
      const json = await res.json().catch(() => null);
      const newId: string | undefined = json?.data?.checklist?.id;
      await fetchChecklists();
      if (newId) {
        setSelectedChecklist(newId);
        void fetchItems(newId);
      }
    } else {
      alert(
        apiErrorMessage(
          await apiErrorFromResponse(res),
          t("execution.errors.duplicate"),
        ),
      );
    }
  };

  const handleDeleteChecklist = async (checklistId: string, name: string) => {
    if (!confirm(t("execution.checklists.confirmDelete", { name }))) return;
    const res = await fetch(
      `/api/v1/audit-mgmt/audits/${auditId}/checklists/${checklistId}`,
      { method: "DELETE" },
    );
    if (res.ok) {
      if (selectedChecklist === checklistId) {
        // Back to the derived default (first checklist); the items
        // follow the key of the selection.
        setSelectedChecklist(null);
      }
      void fetchChecklists();
    } else {
      alert(
        apiErrorMessage(
          await apiErrorFromResponse(res),
          t("execution.errors.delete"),
        ),
      );
    }
  };

  const handleCreateFinding = async (itemId: string, formData: FormData) => {
    if (!selectedChecklist) return;

    const riskIdRaw = formData.get("riskId") as string;
    const body: Record<string, unknown> = {
      title: formData.get("title") as string,
      description: (formData.get("description") as string) || undefined,
      severity: formData.get("severity") as string,
      remediationDueDate:
        (formData.get("remediationDueDate") as string) || undefined,
    };
    // Closes the Audit → ERM feedback loop (ISO 27001 9.2 / IIA 2120): when
    // the auditor picks a concrete risk, the finding is persisted with
    // finding.riskId → every downstream aggregation (affectedRisks, KRI,
    // risk audit-impact) picks it up automatically.
    if (riskIdRaw) body.riskId = riskIdRaw;

    const res = await fetch(
      `/api/v1/audit-mgmt/audits/${auditId}/checklists/${selectedChecklist}/items/${itemId}/create-finding`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      },
    );

    // [OP-498] The dialog used to close on success without a word and to
    // stay open without one on failure.
    const j = await res.json().catch(() => ({}));
    if (res.ok) {
      setCreateFindingItem(null);
      setFindingNotice({
        kind: "success",
        text: t("execution.createFinding.created", {
          title: String(j?.data?.title ?? body.title),
          elementId: String(j?.data?.elementId ?? ""),
        }),
      });
    } else {
      alert(
        apiErrorMessage(
          apiErrorFromBody(res.status, j),
          t("execution.errors.save"),
        ),
      );
    }
  };

  const resultIcon = (result: string | null | undefined) => {
    switch (result) {
      case "positive":
        return <CheckCircle2 className="h-4 w-4 text-emerald-700" />;
      case "conforming":
        return <CheckCircle2 className="h-4 w-4 text-green-600" />;
      case "opportunity_for_improvement":
        return <AlertTriangle className="h-4 w-4 text-blue-500" />;
      case "observation":
        return <AlertTriangle className="h-4 w-4 text-yellow-600" />;
      case "minor_nonconformity":
        return <AlertTriangle className="h-4 w-4 text-orange-600" />;
      case "major_nonconformity":
        return <XCircle className="h-4 w-4 text-red-700" />;
      case "nonconforming":
        // Legacy: mapped to minor_nonconformity after the migration, but can
        // still occur in old data.
        return <XCircle className="h-4 w-4 text-red-600" />;
      case "not_applicable":
        return <MinusCircle className="h-4 w-4 text-gray-400" />;
      default:
        return (
          <span className="h-4 w-4 rounded-full border-2 border-gray-300 inline-block" />
        );
    }
  };

  const selectedCl = checklists.find((c) => c.id === selectedChecklist);
  const completedCount = selectedCl?.completedItems ?? 0;
  const totalCount = selectedCl?.totalItems ?? items.length;
  const progressPct =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  // ── Client-side filters over the items table (Task 13) ──
  // Auditor workflow: show only open items, only NC items, or only interview items.
  // Filters are additive (AND combination).
  const filterOnlyOpen = resultFilter === "__open__";
  const filterOnlyNC = resultFilter === "__nc__";
  const displayItems = items.filter((item) => {
    if (filterOnlyOpen && item.result) return false;
    if (
      filterOnlyNC &&
      !(
        item.result === "major_nonconformity" ||
        item.result === "minor_nonconformity" ||
        item.result === "nonconforming"
      )
    )
      return false;
    if (
      resultFilter &&
      !filterOnlyOpen &&
      !filterOnlyNC &&
      item.result !== resultFilter
    )
      return false;
    if (methodFilter) {
      const methods = (
        (item as AuditChecklistItem & { methodEntries?: MethodEntry[] | null })
          .methodEntries ?? []
      ).map((e) => e.method);
      if (!methods.includes(methodFilter as MethodEntry["method"]))
        return false;
    }
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 flex-wrap">
          {checklists.map((cl) => (
            <div
              key={cl.id}
              className={`inline-flex items-stretch rounded-md border ${
                selectedChecklist === cl.id
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-gray-300 bg-white text-gray-700 hover:bg-gray-50"
              }`}
            >
              <button
                type="button"
                onClick={() => setSelectedChecklist(cl.id)}
                className="px-3 py-1.5 text-sm font-medium"
                title={cl.name}
              >
                {cl.name}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDuplicateChecklist(cl.id, cl.name);
                }}
                className={`border-l px-2 ${
                  selectedChecklist === cl.id
                    ? "border-blue-500 hover:bg-blue-700"
                    : "border-gray-300 hover:bg-blue-50 hover:text-blue-600"
                }`}
                title={t("execution.checklists.duplicateTitle")}
                aria-label={t("execution.checklists.duplicateAria", {
                  name: cl.name,
                })}
              >
                <Copy size={14} />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleDeleteChecklist(cl.id, cl.name);
                }}
                className={`border-l px-2 ${
                  selectedChecklist === cl.id
                    ? "border-blue-500 hover:bg-blue-700"
                    : "border-gray-300 hover:bg-red-50 hover:text-red-600"
                }`}
                title={t("execution.checklists.deleteTitle")}
                aria-label={t("execution.checklists.deleteAria", {
                  name: cl.name,
                })}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {checklists.length === 0 && !loading && (
            <span className="text-sm text-gray-400">
              {t("execution.checklists.empty")}
            </span>
          )}
        </div>
        <div className="flex gap-2">
          {/* [OP-498] Import from a framework: catalog, entries, language */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setImportDialogOpen(true)}
          >
            <BookOpen size={14} className="mr-1" />
            {t("importFromFramework")}
          </Button>

          {selectedChecklist && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAddItemOpen(true)}
            >
              <Plus size={14} className="mr-1" />
              {t("execution.addItem.button")}
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={() => handleGenerate()}
            disabled={generating}
          >
            <Sparkles
              size={14}
              className={`mr-1 ${generating ? "animate-spin" : ""}`}
            />
            {t("generateChecklist")}
          </Button>

          {/* CSV export of the currently selected checklist (ISO 17021-1 § 9.5
              working paper archiving) */}
          {selectedChecklist && (
            // [ARCTOS-FULL-2026-08-31 · OP-243] A download, not a
            // page navigation: `router.push` would be wrong here (it would
            // try to load the API route as a page), and
            // `window.location.href` leaves the application for a
            // moment entirely. An anchor with `download` is neither — the
            // browser fetches the file and leaves the page in place.
            <Button variant="outline" size="sm" asChild>
              <a
                href={`/api/v1/audit-mgmt/audits/${auditId}/checklists/${selectedChecklist}/export?format=csv&lang=${locale}`}
                download
                title={t("execution.checklists.csvTitle")}
              >
                <Download size={14} className="mr-1" />
                CSV
              </a>
            </Button>
          )}
        </div>
      </div>

      {/* Import Result */}
      {importResult && (
        <div
          role="status"
          className="rounded-lg border border-green-200 bg-green-50 p-3 flex items-center justify-between"
        >
          <p className="text-sm text-green-800">
            {t("execution.importDialog.result", {
              created: importResult.created,
              skipped: importResult.skipped,
              checklist: importResult.checklistName,
            })}
          </p>
          <button
            type="button"
            onClick={() => setImportResult(null)}
            className="text-green-600 hover:text-green-800 text-sm font-medium"
          >
            {t("dismiss")}
          </button>
        </div>
      )}

      {findingNotice && (
        <div
          role={findingNotice.kind === "error" ? "alert" : "status"}
          className={`rounded-lg border p-3 flex items-center justify-between ${
            findingNotice.kind === "error"
              ? "border-red-200 bg-red-50 text-red-800"
              : "border-green-200 bg-green-50 text-green-800"
          }`}
        >
          <p className="text-sm">{findingNotice.text}</p>
          <button
            type="button"
            onClick={() => setFindingNotice(null)}
            className="text-sm font-medium"
          >
            {t("dismiss")}
          </button>
        </div>
      )}

      {selectedChecklist && (
        <>
          {/* Progress */}
          <div className="rounded-lg border border-gray-200 bg-white p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-medium text-gray-700">
                {t("progress")}: {completedCount}/{totalCount} ({progressPct}%)
              </span>
            </div>
            <div className="w-full bg-gray-200 rounded-full h-2">
              <div
                className="bg-blue-600 rounded-full h-2 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Filter row (Task 13): result + method + shortcut "open/NC only" */}
          {items.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-xs font-semibold text-gray-600">
                {t("execution.checklists.filterLabel")}
              </span>
              <select
                value={resultFilter}
                onChange={(e) => setResultFilter(e.target.value)}
                className="rounded-md border border-gray-300 px-2 py-1 text-xs"
              >
                <option value="">{t("execution.checklists.allResults")}</option>
                <option value="__open__">
                  ↻ {t("execution.checklists.onlyOpen")}
                </option>
                <option value="__nc__">
                  ✗ {t("execution.checklists.onlyNonconformities")}
                </option>
                {(
                  [
                    "major_nonconformity",
                    "minor_nonconformity",
                    "opportunity_for_improvement",
                    "observation",
                    "conforming",
                    "positive",
                    "not_applicable",
                  ] as const
                ).map((r) => (
                  <option key={r} value={r}>
                    {resultLabel(r, t)}
                  </option>
                ))}
              </select>
              <select
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="rounded-md border border-gray-300 px-2 py-1 text-xs"
              >
                <option value="">{t("execution.checklists.allMethods")}</option>
                {(
                  [
                    "interview",
                    "document_review",
                    "observation",
                    "walkthrough",
                    "technical_test",
                    "sampling",
                    "reperformance",
                  ] as const
                ).map((m) => (
                  <option key={m} value={m}>
                    {methodIcon(m)} {methodLabel(m, t)}
                  </option>
                ))}
              </select>
              {(resultFilter || methodFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setResultFilter("");
                    setMethodFilter("");
                  }}
                  className="text-xs text-blue-600 hover:text-blue-800 inline-flex items-center gap-1"
                >
                  <X size={12} /> {t("execution.checklists.resetFilter")}
                </button>
              )}
              <span className="text-xs text-gray-500 ml-auto">
                {displayItems.length} / {items.length}
              </span>
            </div>
          )}

          {/* Items Table */}
          {items.length === 0 ? (
            <div className="text-center py-8 text-gray-400">
              {t("emptyChecklist")}
            </div>
          ) : displayItems.length === 0 ? (
            <div className="text-center py-8 text-gray-400 text-sm">
              {t("execution.checklists.noMatch")}{" "}
              <button
                type="button"
                onClick={() => {
                  setResultFilter("");
                  setMethodFilter("");
                }}
                className="text-blue-600 hover:text-blue-800 underline"
              >
                {t("execution.checklists.removeFilter")}
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-gray-200">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium text-gray-600 w-8">
                      #
                    </th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">
                      {t("question")}
                    </th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600 w-32">
                      {t("result")}
                    </th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600 w-40">
                      {t("actions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200">
                  {displayItems.map((item) => {
                    const extItem = item as AuditChecklistItem & {
                      criterionReference?: string | null;
                      methodEntries?: MethodEntry[] | null;
                      riskRating?: string | null;
                      remediationDeadline?: string | null;
                    };
                    const entries = extItem.methodEntries ?? [];
                    const canRaiseFinding =
                      item.result === "minor_nonconformity" ||
                      item.result === "major_nonconformity" ||
                      item.result === "nonconforming" ||
                      // [OP-498] Observations and improvement opportunities
                      // are findings too (ISO 19011 § 3.4); the dialog
                      // offers both severities but the button never showed.
                      item.result === "observation" ||
                      item.result === "opportunity_for_improvement";
                    return (
                      <tr key={item.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3 text-gray-500 align-top">
                          {item.sortOrder}
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-gray-900">{item.question}</p>
                          {extItem.criterionReference && (
                            <p className="text-[11px] text-gray-400 mt-0.5 font-mono">
                              {extItem.criterionReference}
                            </p>
                          )}
                          {item.notes && (
                            <p className="text-xs text-gray-500 mt-1 line-clamp-2">
                              {item.notes}
                            </p>
                          )}
                          {/* Audit evidence, compact — one badge per entry,
                            tooltip with the most important detail fields */}
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {entries.map((e) => {
                              const details: string[] = [];
                              if (e.method === "interview") {
                                const ie = e as MethodEntry & {
                                  interviewee?: string;
                                  intervieweeRole?: string;
                                };
                                if (ie.interviewee)
                                  details.push(
                                    ie.intervieweeRole
                                      ? `${ie.interviewee} (${ie.intervieweeRole})`
                                      : ie.interviewee,
                                  );
                              } else if (e.method === "document_review") {
                                const de = e as MethodEntry & {
                                  documents?: Array<{ title: string }>;
                                };
                                if (de.documents && de.documents.length > 0)
                                  details.push(
                                    t("execution.checklists.docCount", {
                                      count: de.documents.length,
                                    }),
                                  );
                              } else if (e.method === "sampling") {
                                const se = e as MethodEntry & {
                                  sampleSize?: number;
                                  populationSize?: number;
                                };
                                if (se.sampleSize != null)
                                  details.push(
                                    se.populationSize != null
                                      ? `n=${se.sampleSize}/N=${se.populationSize}`
                                      : `n=${se.sampleSize}`,
                                  );
                              } else if (e.method === "technical_test") {
                                const te = e as MethodEntry & {
                                  system?: string;
                                };
                                if (te.system) details.push(te.system);
                              } else if (e.method === "observation") {
                                const oe = e as MethodEntry & {
                                  location?: string;
                                };
                                if (oe.location) details.push(oe.location);
                              } else if (e.method === "walkthrough") {
                                const we = e as MethodEntry & {
                                  process?: string;
                                };
                                if (we.process) details.push(we.process);
                              }
                              return (
                                <span
                                  key={e.id}
                                  className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-700 inline-flex items-center gap-1"
                                  title={`${methodLabel(e.method, t)}${details.length > 0 ? " — " + details.join(" · ") : ""}`}
                                >
                                  <span>{methodIcon(e.method)}</span>
                                  <span>{methodLabel(e.method, t)}</span>
                                  {details.length > 0 && (
                                    <span className="text-gray-500">
                                      · {details[0]}
                                    </span>
                                  )}
                                </span>
                              );
                            })}
                            {extItem.riskRating && (
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded ${
                                  extItem.riskRating === "critical"
                                    ? "bg-red-100 text-red-800"
                                    : extItem.riskRating === "high"
                                      ? "bg-orange-100 text-orange-800"
                                      : extItem.riskRating === "medium"
                                        ? "bg-yellow-100 text-yellow-800"
                                        : "bg-green-100 text-green-800"
                                }`}
                              >
                                {t("execution.checklists.riskBadge", {
                                  rating: labelOr(
                                    t,
                                    `execution.riskRating.${extItem.riskRating}`,
                                    extItem.riskRating,
                                  ),
                                })}
                              </span>
                            )}
                            {extItem.remediationDeadline && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-50 text-blue-700">
                                {t("execution.checklists.deadlineBadge", {
                                  date: formatDay(extItem.remediationDeadline),
                                })}
                              </span>
                            )}
                            {item.evidenceIds &&
                              item.evidenceIds.length > 0 && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">
                                  {t("execution.checklists.evidenceCount", {
                                    count: item.evidenceIds.length,
                                  })}
                                </span>
                              )}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <div className="flex items-center gap-2">
                            {resultIcon(item.result)}
                            <span className="text-xs text-gray-700">
                              {resultLabel(item.result, t)}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 align-top">
                          <div className="flex gap-1 flex-wrap">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => openEvaluateDialog(item)}
                            >
                              {t("evaluate")}
                            </Button>
                            {canRaiseFinding && (
                              <Button
                                variant="destructive"
                                size="sm"
                                onClick={() => setCreateFindingItem(item)}
                              >
                                {t("createFinding")}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Evaluate Dialog — ISO 19011 § 6.4.5/6.4.7 konformes Arbeitspapier */}
      <Dialog open={!!evaluateItem} onOpenChange={() => closeEvaluateDialog()}>
        <DialogContent className="max-w-3xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("execution.evaluate.title")}</DialogTitle>
          </DialogHeader>
          {evaluateItem &&
            (() => {
              const item = evaluateItem as AuditChecklistItem & {
                criterionReference?: string | null;
                methodEntries?: MethodEntry[] | null;
                riskRating?: string | null;
                correctiveActionSuggestion?: string | null;
                remediationDeadline?: string | null;
              };
              const isNC =
                selectedResult === "minor_nonconformity" ||
                selectedResult === "major_nonconformity" ||
                selectedResult === "nonconforming";
              const isObs =
                selectedResult === "observation" ||
                selectedResult === "opportunity_for_improvement";
              return (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleEvaluate(
                      evaluateItem.id,
                      new FormData(e.currentTarget),
                      evaluateEvidenceIds,
                      methodEntries,
                    );
                  }}
                  className="space-y-4"
                >
                  {/* Header: Frage + erwartete Evidenz + Kriterium */}
                  <div className="rounded-md bg-gray-50 p-3 text-sm space-y-2">
                    <p className="text-gray-900 font-medium">
                      {evaluateItem.question}
                    </p>
                    {evaluateItem.expectedEvidence && (
                      <p className="text-xs text-gray-600">
                        <span className="font-medium">
                          {t("execution.evaluate.expectedEvidence")}
                        </span>{" "}
                        {evaluateItem.expectedEvidence}
                      </p>
                    )}
                  </div>

                  {/* Kriterium-Referenz */}
                  <div>
                    <label className="text-sm font-medium">
                      {t("execution.evaluate.criterion")}{" "}
                      <span className="text-xs font-normal text-gray-400">
                        {t("execution.evaluate.criterionHint")}
                      </span>
                    </label>
                    <Input
                      name="criterionReference"
                      defaultValue={item.criterionReference ?? ""}
                      placeholder={t("execution.evaluate.criterionPlaceholder")}
                    />
                  </div>

                  {/* Bewertung (ISO 19011 § 3.4) */}
                  <div>
                    <label className="text-sm font-medium">
                      {t("execution.evaluate.rating")}{" "}
                      <span className="text-xs font-normal text-gray-400">
                        (ISO 19011 § 3.4 · ISO 17021-1 § 9.4.8)
                      </span>
                    </label>
                    <select
                      name="result"
                      required
                      value={selectedResult}
                      onChange={(e) => setSelectedResult(e.target.value)}
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                    >
                      <option value="">
                        {t("execution.evaluate.chooseRating")}
                      </option>
                      {EVALUATION_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.icon} {t(`execution.evaluate.options.${o.value}`)}
                        </option>
                      ))}
                    </select>
                    {selectedResult &&
                      EVALUATION_OPTIONS.some(
                        (o) => o.value === selectedResult,
                      ) && (
                        <p className="mt-1 text-[11px] text-gray-500">
                          {t(`execution.evaluate.hints.${selectedResult}`)}
                        </p>
                      )}
                  </div>

                  {/* Audit evidence (ISO 19011 § 6.4.5/6.4.7) — per method
                  a typed card with its own detail fields */}
                  <div>
                    <label className="text-sm font-medium">
                      {t("execution.evaluate.evidenceEntries")}{" "}
                      <span className="text-xs font-normal text-gray-400">
                        {t("execution.evaluate.evidenceEntriesHint")}
                      </span>
                    </label>
                    <div className="mt-1">
                      <MethodEntriesEditor
                        value={methodEntries}
                        onChange={setMethodEntries}
                      />
                    </div>
                  </div>

                  {/* Beobachtungen / Auditor-Notizen */}
                  <div>
                    <label
                      htmlFor={`${a11yId}-field-2`}
                      className="text-sm font-medium"
                    >
                      {t("execution.evaluate.notes")}
                    </label>
                    <textarea
                      id={`${a11yId}-field-2`}
                      name="notes"
                      defaultValue={evaluateItem.notes ?? ""}
                      rows={4}
                      placeholder={t("execution.evaluate.notesPlaceholder")}
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>

                  {/* Risk + corrective action — only for NC/Observation/OFI */}
                  {(isNC || isObs) && (
                    <fieldset className="border border-orange-200 bg-orange-50/30 rounded-md p-3 space-y-3">
                      <legend className="text-xs font-semibold text-orange-700 px-1">
                        {isNC
                          ? t("execution.evaluate.ncLegend")
                          : t("execution.evaluate.obsLegend")}
                      </legend>

                      <div>
                        <label className="text-sm font-medium">
                          {t("execution.evaluate.riskRating")}{" "}
                          <span className="text-xs font-normal text-gray-400">
                            (ISO 31000 § 6.4.3)
                          </span>
                        </label>
                        <select
                          name="riskRating"
                          defaultValue={item.riskRating ?? ""}
                          className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                        >
                          <option value="">
                            {t("execution.evaluate.chooseRiskRating")}
                          </option>
                          {(["low", "medium", "high", "critical"] as const).map(
                            (r) => (
                              <option key={r} value={r}>
                                {t(`execution.riskRating.${r}`)}
                              </option>
                            ),
                          )}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor={`${a11yId}-field-3`}
                          className="text-sm font-medium"
                        >
                          {t("execution.evaluate.correctiveAction")}
                        </label>
                        <textarea
                          id={`${a11yId}-field-3`}
                          name="correctiveActionSuggestion"
                          defaultValue={item.correctiveActionSuggestion ?? ""}
                          rows={3}
                          placeholder={
                            isNC
                              ? t(
                                  "execution.evaluate.correctiveActionPlaceholderNc",
                                )
                              : t(
                                  "execution.evaluate.correctiveActionPlaceholderObs",
                                )
                          }
                          className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                        />
                      </div>

                      {isNC && (
                        <div>
                          <label className="text-sm font-medium">
                            {t("execution.evaluate.deadline")}{" "}
                            <span className="text-xs font-normal text-gray-400">
                              {t("execution.evaluate.deadlineHint")}
                            </span>
                          </label>
                          <Input
                            name="remediationDeadline"
                            type="date"
                            defaultValue={item.remediationDeadline ?? ""}
                          />
                        </div>
                      )}
                    </fieldset>
                  )}

                  {/* Evidence linking */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium">
                        {t("execution.evaluate.evidenceLinks")}{" "}
                        <span className="text-xs font-normal text-gray-500">
                          ({evaluateEvidenceIds.length})
                        </span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setEvidencePickerOpen((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800"
                      >
                        <Paperclip size={12} />
                        {evidencePickerOpen
                          ? t("execution.common.close")
                          : t("execution.evaluate.addEvidence")}
                      </button>
                    </div>

                    {/* Already linked evidence as chips with an X button */}
                    <div className="mt-2 flex flex-wrap gap-1.5 min-h-[32px] rounded-md border border-dashed border-gray-200 p-2">
                      {evaluateEvidenceIds.length === 0 && (
                        <span className="text-xs text-gray-400">
                          {t("execution.evaluate.noEvidenceLinked")}
                        </span>
                      )}
                      {evaluateEvidenceIds.map((id) => {
                        const ev = evidencePool.find((e) => e.id === id);
                        return (
                          <span
                            key={id}
                            className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700 border border-blue-200"
                          >
                            <Paperclip size={10} />
                            {/* [OP-495] opens the evidence (download or reference) */}
                            <a
                              href={`/controls/evidence/${id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="max-w-[180px] truncate hover:underline"
                              title={ev?.fileName ?? id}
                            >
                              {ev?.fileName ?? id.slice(0, 8)}
                            </a>
                            {ev?.category && (
                              <span className="text-[10px] text-blue-500">
                                ·{" "}
                                {labelOr(
                                  t,
                                  `execution.evidenceCategory.${ev.category}`,
                                  ev.category,
                                )}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setEvaluateEvidenceIds((ids) =>
                                  ids.filter((x) => x !== id),
                                )
                              }
                              className="ml-0.5 hover:text-red-600"
                              aria-label={t("execution.common.remove")}
                            >
                              <X size={11} />
                            </button>
                          </span>
                        );
                      })}
                    </div>

                    {/* Picker: scrollable excerpt from the pool */}
                    {evidencePickerOpen && (
                      <div className="mt-2 max-h-56 overflow-y-auto rounded-md border border-gray-200">
                        {evidencePool.length === 0 && (
                          <div className="p-3 text-xs text-gray-400">
                            {t.rich("execution.evaluate.emptyEvidencePool", {
                              em: (chunks) => <em>{chunks}</em>,
                            })}
                          </div>
                        )}
                        {evidencePool
                          .filter((e) => !evaluateEvidenceIds.includes(e.id))
                          .slice(0, 100)
                          .map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              onClick={() => {
                                setEvaluateEvidenceIds((ids) => [
                                  ...ids,
                                  ev.id,
                                ]);
                              }}
                              className="block w-full text-left px-3 py-2 text-xs border-b border-gray-100 last:border-0 hover:bg-blue-50"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-gray-900 truncate">
                                  {ev.fileName}
                                </span>
                                {ev.category && (
                                  <span className="text-[10px] text-gray-500 shrink-0">
                                    {labelOr(
                                      t,
                                      `execution.evidenceCategory.${ev.category}`,
                                      ev.category,
                                    )}
                                  </span>
                                )}
                              </div>
                              {ev.description && (
                                <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-1">
                                  {ev.description}
                                </p>
                              )}
                            </button>
                          ))}
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end gap-2 pt-2 border-t">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => closeEvaluateDialog()}
                    >
                      {t("execution.common.cancel")}
                    </Button>
                    <Button type="submit">{t("save")}</Button>
                  </div>
                </form>
              );
            })()}
        </DialogContent>
      </Dialog>

      {/* Create Finding Dialog */}
      <Dialog
        open={!!createFindingItem}
        onOpenChange={() => setCreateFindingItem(null)}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("createFinding")}</DialogTitle>
          </DialogHeader>
          {createFindingItem &&
            (() => {
              // Auto-prefill from the checklist item:
              //  • Severity via Result-Mapping (ISO 19011)
              //  • Title from criterion + short form of the question
              //  • Description from notes + suggested corrective action
              //  • Remediation-Due from remediationDeadline
              const cfItem = createFindingItem as AuditChecklistItem & {
                criterionReference?: string | null;
                correctiveActionSuggestion?: string | null;
                remediationDeadline?: string | null;
              };
              const prefillSeverity =
                checklistResultToFindingSeverity(cfItem.result) ??
                "minor_nonconformity";
              const prefillTitle = cfItem.criterionReference
                ? `${cfItem.criterionReference} — ${cfItem.question.slice(0, 120)}`
                : cfItem.question.slice(0, 160);
              const prefillDescription = [
                cfItem.notes,
                cfItem.correctiveActionSuggestion
                  ? `\n${t("execution.createFinding.correctiveSuggestionPrefix")}\n${cfItem.correctiveActionSuggestion}`
                  : "",
              ]
                .filter(Boolean)
                .join("");
              return (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleCreateFinding(
                      cfItem.id,
                      new FormData(e.currentTarget),
                    );
                  }}
                  className="space-y-4"
                >
                  {/* Context box: shows assessment + criterion from the checklist item */}
                  <div className="rounded-md bg-blue-50 border border-blue-200 p-3 text-xs text-blue-900">
                    <p className="font-semibold">
                      {t("execution.createFinding.prefillTitle")}
                    </p>
                    <p className="mt-1">
                      {t("execution.createFinding.ratingLabel")}{" "}
                      <strong>{resultLabel(cfItem.result, t)}</strong>
                      {cfItem.criterionReference && (
                        <>
                          {" · "}
                          {t("execution.createFinding.criterionLabel")}{" "}
                          <code className="font-mono">
                            {cfItem.criterionReference}
                          </code>
                        </>
                      )}
                    </p>
                  </div>

                  <div>
                    <label className="text-sm font-medium">
                      {t("findingTitle")}
                    </label>
                    <Input name="title" required defaultValue={prefillTitle} />
                  </div>
                  <div>
                    <label className="text-sm font-medium">
                      {t("description")}
                    </label>
                    <textarea
                      name="description"
                      rows={5}
                      defaultValue={prefillDescription}
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-sm font-medium">
                      {t("findingSeverity")}{" "}
                      <span className="text-xs font-normal text-gray-400">
                        (ISO 19011 § 3.4)
                      </span>
                    </label>
                    <select
                      name="severity"
                      required
                      defaultValue={prefillSeverity}
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                    >
                      <option value="major_nonconformity">
                        ✗ {t("execution.createFinding.severityMajor")}
                      </option>
                      <option value="minor_nonconformity">
                        ◆ {t("execution.createFinding.severityMinor")}
                      </option>
                      <option value="opportunity_for_improvement">
                        💡 {t("severity.opportunity_for_improvement")}
                      </option>
                      <option value="observation">
                        ⚠ {t("severity.observation")}
                      </option>
                      <option value="recommendation">
                        📌 {t("severity.recommendation")}
                      </option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor={`${a11yId}-field-4`}
                      className="text-sm font-medium"
                    >
                      {t("execution.common.riskLink")}
                      <span className="ml-1 text-xs text-gray-400">
                        {t("execution.createFinding.riskLinkHint")}
                      </span>
                    </label>
                    <select
                      id={`${a11yId}-field-4`}
                      name="riskId"
                      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                      defaultValue=""
                    >
                      <option value="">
                        {t("execution.common.noRiskLink")}
                      </option>
                      {risks.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.title}
                          {r.riskCategory
                            ? ` (${labelOr(
                                t,
                                `execution.riskCategory.${r.riskCategory}`,
                                r.riskCategory,
                              )})`
                            : ""}
                        </option>
                      ))}
                    </select>
                    <p className="text-xs text-gray-500 mt-1">
                      {t("execution.createFinding.riskLinkHelp")}
                    </p>
                  </div>
                  <div>
                    <label className="text-sm font-medium">
                      {t("remediationDueDate")}
                    </label>
                    <Input
                      name="remediationDueDate"
                      type="date"
                      defaultValue={cfItem.remediationDeadline ?? ""}
                    />
                  </div>
                  <div className="flex justify-end gap-2 pt-2 border-t">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setCreateFindingItem(null)}
                    >
                      {t("execution.common.cancel")}
                    </Button>
                    <Button type="submit">{t("save")}</Button>
                  </div>
                </form>
              );
            })()}
        </DialogContent>
      </Dialog>

      <ChecklistImportDialog
        auditId={auditId}
        open={importDialogOpen}
        onOpenChange={setImportDialogOpen}
        onImported={(r) => void handleImported(r)}
      />
      <ChecklistAddItemDialog
        auditId={auditId}
        checklistId={selectedChecklist}
        open={addItemOpen}
        onOpenChange={setAddItemOpen}
        onCreated={() => {
          if (selectedChecklist) void fetchItems(selectedChecklist);
          void fetchChecklists();
        }}
      />
    </div>
  );
}

// ─── Activities Tab ──────────────────────────────────────────

// Typed activity templates for typical audit phases per IIA 2330 /
// ISO 19011 § 6.4: opening/closing meeting + field work types. The dialog
// can be prefilled via a quick button — faster than doing everything manually.
type ActivityTemplate = {
  // Title and description live in
  // `auditMgmt.execution.activities.templates.<key>.{title,description}`.
  key:
    | "opening"
    | "closing"
    | "interview"
    | "docreview"
    | "walkthrough"
    | "testing";
  activityType: string;
  icon: string;
  defaultDurationMinutes?: number;
};
const ACTIVITY_TEMPLATES: ActivityTemplate[] = [
  {
    key: "opening",
    activityType: "meeting",
    icon: "🚪",
    defaultDurationMinutes: 60,
  },
  {
    key: "closing",
    activityType: "meeting",
    icon: "🏁",
    defaultDurationMinutes: 60,
  },
  {
    key: "interview",
    activityType: "interview",
    icon: "👤",
    defaultDurationMinutes: 45,
  },
  {
    key: "docreview",
    activityType: "document_review",
    icon: "📄",
    defaultDurationMinutes: 30,
  },
  {
    key: "walkthrough",
    activityType: "walkthrough",
    icon: "🚶",
    defaultDurationMinutes: 45,
  },
  {
    key: "testing",
    activityType: "testing",
    icon: "🔧",
    defaultDurationMinutes: 30,
  },
];

type ActivityWithUser = AuditActivity & { performedByName?: string | null };
const NO_ACTIVITIES: ActivityWithUser[] = [];

function ActivitiesTab({ auditId }: { auditId: string }) {
  const t = useTranslations("auditMgmt");
  const { formatDate, formatDateTime } = useDateFormat();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [filterType, setFilterType] = useState<string>("");
  const [presetValues, setPresetValues] = useState<ActivityTemplate | null>(
    null,
  );

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The error path stays: console
  // and empty list.
  const {
    data: activities = NO_ACTIVITIES,
    isPending: loading,
    refetch: refetchActivities,
  } = useQuery<ActivityWithUser[]>({
    queryKey: ["audit-mgmt", "audits", auditId, "activities"],
    queryFn: async () => {
      try {
        // [ARCTOS-FULL-2026-08-31 · OP-050] `limit=200` ⇒ 422 ⇒ the
        // audit programme was empty. For an audit record that is the
        // worst possible display: "no audit procedures performed".
        return await fetchAllPages<ActivityWithUser>(
          `/api/v1/audit-mgmt/audits/${auditId}/activities`,
        );
      } catch (err) {
        console.error("audit/executions: activities not loaded", err);
        return [];
      }
    },
  });

  const fetchActivities = useCallback(async () => {
    await refetchActivities();
  }, [refetchActivities]);

  const handleCreate = async (formData: FormData) => {
    const body = {
      activityType: formData.get("activityType") as string,
      title: formData.get("title") as string,
      description: (formData.get("description") as string) || undefined,
      duration: formData.get("duration")
        ? Number(formData.get("duration"))
        : undefined,
      notes: (formData.get("notes") as string) || undefined,
    };

    const res = await fetch(`/api/v1/audit-mgmt/audits/${auditId}/activities`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (res.ok) {
      setDialogOpen(false);
      setPresetValues(null);
      void fetchActivities();
    }
  };

  const openWithPreset = (tpl: ActivityTemplate) => {
    setPresetValues(tpl);
    setDialogOpen(true);
  };

  // Summary-Statistiken
  const totalActivities = activities.length;
  const totalDurationMin = activities.reduce(
    (sum, a) => sum + (a.duration ?? 0),
    0,
  );
  const byType: Record<string, number> = {};
  for (const a of activities) {
    byType[a.activityType] = (byType[a.activityType] ?? 0) + 1;
  }

  const filteredActivities = filterType
    ? activities.filter((a) => a.activityType === filterType)
    : activities;

  // Nach Datum gruppieren (Key: YYYY-MM-DD)
  const byDay = new Map<string, ActivityWithUser[]>();
  for (const a of filteredActivities) {
    const day = new Date(a.performedAt).toISOString().slice(0, 10);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)!.push(a);
  }
  const sortedDays = Array.from(byDay.keys()).sort().reverse();

  const templateTitle = (tpl: ActivityTemplate) =>
    t(`execution.activities.templates.${tpl.key}.title`);
  const templateDescription = (tpl: ActivityTemplate) =>
    t(`execution.activities.templates.${tpl.key}.description`);
  const activityTypeLabel = (k: string) =>
    labelOr(
      t,
      `activityTypes.${k === "document_review" ? "documentReview" : k}`,
      k,
    );
  const durationLabel = (minutes: number) =>
    t("execution.activities.duration", {
      hours: Math.floor(minutes / 60),
      minutes: minutes % 60,
    });

  const iconForType = (t: string): string => {
    switch (t) {
      case "meeting":
        return "🗓";
      case "interview":
        return "👤";
      case "document_review":
        return "📄";
      case "walkthrough":
        return "🚶";
      case "testing":
        return "🔧";
      default:
        return "•";
    }
  };

  return (
    <div className="space-y-4">
      {/* Header + Quick-Actions */}
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-base font-semibold text-gray-900">
          {t("activityLog")}
        </h2>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="text-sm rounded-md border border-gray-300 px-2 py-1"
          >
            <option value="">{t("allTypes")}</option>
            {Object.keys(byType).map((k) => (
              <option key={k} value={k}>
                {activityTypeLabel(k)} ({byType[k]})
              </option>
            ))}
          </select>
          <Button
            size="sm"
            onClick={() => {
              setPresetValues(null);
              setDialogOpen(true);
            }}
          >
            <Plus size={14} className="mr-1" />
            {t("addActivity")}
          </Button>
        </div>
      </div>

      {/* Summary-Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <StatCard
          label={t("execution.activities.statActivities")}
          value={totalActivities}
        />
        <StatCard
          label={t("execution.activities.statDuration")}
          value={totalDurationMin > 0 ? durationLabel(totalDurationMin) : "—"}
        />
        <StatCard
          label={t("execution.activities.statMeetings")}
          value={byType.meeting ?? 0}
          color="bg-purple-50 text-purple-900"
        />
        <StatCard
          label={t("execution.activities.statInterviews")}
          value={byType.interview ?? 0}
          color="bg-indigo-50 text-indigo-900"
        />
      </div>

      {/* Quick-Templates (IIA 2330 / ISO 19011 § 6.4) */}
      <div className="rounded-lg border border-gray-200 bg-white p-3">
        <p className="text-xs font-semibold text-gray-600 mb-2">
          {t("execution.activities.quickTemplates")}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {ACTIVITY_TEMPLATES.map((tpl) => (
            <button
              key={tpl.key}
              type="button"
              onClick={() => openWithPreset(tpl)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-gray-200 text-xs hover:bg-blue-50 hover:border-blue-400 hover:text-blue-700"
              title={templateDescription(tpl)}
            >
              <span>{tpl.icon}</span>
              <span>{templateTitle(tpl)}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Dialog — with preset support */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(o) => {
          setDialogOpen(o);
          if (!o) setPresetValues(null);
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {presetValues
                ? `${presetValues.icon} ${templateTitle(presetValues)}`
                : t("addActivity")}
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreate(new FormData(e.currentTarget));
            }}
            className="space-y-4"
          >
            <div>
              <label className="text-sm font-medium">{t("activityType")}</label>
              <select
                name="activityType"
                required
                defaultValue={presetValues?.activityType ?? "interview"}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="interview">
                  {t("activityTypes.interview")}
                </option>
                <option value="document_review">
                  {t("activityTypes.documentReview")}
                </option>
                <option value="walkthrough">
                  {t("activityTypes.walkthrough")}
                </option>
                <option value="testing">{t("activityTypes.testing")}</option>
                <option value="meeting">{t("activityTypes.meeting")}</option>
                <option value="other">{t("activityTypes.other")}</option>
              </select>
            </div>
            <div>
              <label className="text-sm font-medium">
                {t("activityTitle")}
              </label>
              <Input
                name="title"
                required
                defaultValue={presetValues ? templateTitle(presetValues) : ""}
              />
            </div>
            <div>
              <label className="text-sm font-medium">{t("description")}</label>
              <Input
                name="description"
                defaultValue={
                  presetValues ? templateDescription(presetValues) : ""
                }
              />
            </div>
            <div>
              <label className="text-sm font-medium">
                {t("durationMinutes")}
              </label>
              <Input
                name="duration"
                type="number"
                min="1"
                defaultValue={presetValues?.defaultDurationMinutes ?? ""}
              />
            </div>
            <div>
              <label className="text-sm font-medium">{t("notes")}</label>
              <textarea
                name="notes"
                rows={3}
                placeholder={t("execution.activities.notesPlaceholder")}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
              >
                {t("execution.common.cancel")}
              </Button>
              <Button type="submit">{t("save")}</Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Timeline (grouped by day) */}
      {loading ? (
        <div className="flex items-center justify-center h-32">
          <Loader2 size={24} className="animate-spin text-gray-400" />
        </div>
      ) : filteredActivities.length === 0 ? (
        <div className="text-center py-8 text-gray-400">
          {filterType
            ? t("execution.activities.emptyForType", {
                type: activityTypeLabel(filterType),
              })
            : t("emptyActivities")}
        </div>
      ) : (
        <div className="space-y-4">
          {sortedDays.map((day) => {
            const dayActivities = byDay.get(day)!;
            const dayDuration = dayActivities.reduce(
              (sum, a) => sum + (a.duration ?? 0),
              0,
            );
            return (
              <div key={day} className="space-y-2">
                <div className="flex items-center gap-2 sticky top-0 bg-gray-50 -mx-1 px-2 py-1 rounded border-l-4 border-blue-500">
                  <span className="text-xs font-semibold text-gray-700">
                    {/* `day` is a UTC calendar day (see the grouping above),
                        so it is shown in UTC as well. */}
                    {formatDate(day, {
                      weekday: "long",
                      day: "2-digit",
                      month: "2-digit",
                      year: "numeric",
                      timeZone: "UTC",
                    })}
                  </span>
                  <span className="text-[11px] text-gray-500">
                    {t("execution.activities.dayCount", {
                      count: dayActivities.length,
                    })}
                    {dayDuration > 0 && (
                      <>
                        {" · "}
                        {durationLabel(dayDuration)}
                      </>
                    )}
                  </span>
                </div>
                <div className="space-y-2 pl-2">
                  {dayActivities.map((activity) => (
                    <div
                      key={activity.id}
                      className="rounded-md border border-gray-200 bg-white p-3"
                    >
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <span aria-hidden className="text-base">
                            {iconForType(activity.activityType)}
                          </span>
                          <Badge variant="outline" className="text-[10px]">
                            {activityTypeLabel(activity.activityType)}
                          </Badge>
                          <span className="font-medium text-gray-900 text-sm">
                            {activity.title}
                          </span>
                        </div>
                        <span className="text-[11px] text-gray-500">
                          {formatDateTime(activity.performedAt, {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                          {activity.duration
                            ? ` · ${t("execution.activities.minutes", { count: activity.duration })}`
                            : ""}
                          {activity.performedByName && (
                            <> · {activity.performedByName}</>
                          )}
                        </span>
                      </div>
                      {activity.description && (
                        <p className="text-xs text-gray-600 mt-1">
                          {activity.description}
                        </p>
                      )}
                      {activity.notes && (
                        <p className="text-xs text-gray-400 mt-1 whitespace-pre-wrap">
                          {activity.notes}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ─── Findings Tab ────────────────────────────────────────────

function FindingsTab({ auditId }: { auditId: string }) {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control.
  const a11yId = useId();

  const t = useTranslations("auditMgmt");
  const apiErrorMessage = useApiErrorMessage();
  const tFindings = useTranslations("findings");
  const { formatDate } = useDateFormat();
  const [addOpen, setAddOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // [OP-245 · Shape A] Both fetches via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `dashboard/page.tsx`). The Wave 7a remark about the dependencies
  // is thus moot: there is no longer an effect whose list
  // would have to be maintained by hand — the key carries `auditId`.
  const {
    data: findings = NO_FINDINGS,
    isPending: loading,
    refetch: refetchFindings,
  } = useQuery<Finding[]>({
    queryKey: ["findings", "by-audit", auditId, { limit: 100 }],
    queryFn: async () => {
      // F-14: proper server-side filter (auditId was client-side filtered
      // before -> UI showed ALL org audit findings, misleading).
      const res = await fetch(`/api/v1/findings?auditId=${auditId}&limit=100`);
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as Finding[];
    },
  });

  const fetchFindings = useCallback(async () => {
    await refetchFindings();
  }, [refetchFindings]);

  // Load risks for the optional risk-link picker
  const { data: risks = NO_RISK_OPTIONS } = useQuery<
    Array<{ id: string; title: string }>
  >({
    queryKey: ["risks", "picker", "all"],
    queryFn: async () => {
      try {
        // [ARCTOS-FULL-2026-08-31 · OP-050] siehe oben — zweite Aufrufstelle
        // desselben Musters in derselben Datei.
        const rows = await fetchAllPages<{ id: string; title: string }>(
          "/api/v1/risks",
        );
        return rows.map((x) => ({ id: x.id, title: x.title }));
      } catch (err) {
        console.error("audit/executions: risk list not loaded", err);
        return [];
      }
    },
  });

  const handleAdd = async (formData: FormData) => {
    setSaving(true);
    try {
      const riskIdRaw = formData.get("riskId") as string;
      const body: Record<string, unknown> = {
        title: formData.get("title") as string,
        description: (formData.get("description") as string) || undefined,
        severity: formData.get("severity") as string,
        source: "audit",
        auditId,
      };
      if (riskIdRaw) body.riskId = riskIdRaw;
      const remDue = formData.get("remediationDueDate") as string;
      if (remDue) body.remediationDueDate = remDue;

      const res = await fetch("/api/v1/findings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        setAddOpen(false);
        await fetchFindings();
      }
    } finally {
      setSaving(false);
    }
  };

  const severityBadge = (severity: string) => {
    // [OP-509] the ISO 19011 grades, which the form now offers, and their
    // legacy synonyms
    const map: Record<string, string> = {
      major_nonconformity: "bg-red-100 text-red-900",
      minor_nonconformity: "bg-orange-100 text-orange-900",
      opportunity_for_improvement: "bg-yellow-100 text-yellow-900",
      significant_nonconformity: "bg-red-100 text-red-900",
      insignificant_nonconformity: "bg-orange-100 text-orange-900",
      improvement_requirement: "bg-yellow-100 text-yellow-900",
      recommendation: "bg-blue-100 text-blue-900",
      observation: "bg-gray-100 text-gray-700",
    };
    return (
      <Badge className={map[severity] ?? "bg-gray-100 text-gray-700"}>
        {enumLabel(tFindings, "severity", severity)}
      </Badge>
    );
  };

  const [bulkCreating, setBulkCreating] = useState(false);
  const handleBulkCreate = async () => {
    if (!confirm(t("execution.findingsTab.confirmBulk"))) return;
    setBulkCreating(true);
    try {
      const res = await fetch(
        `/api/v1/audit-mgmt/audits/${auditId}/bulk-create-findings`,
        { method: "POST" },
      );
      if (res.ok) {
        const j = await res.json();
        alert(
          t("execution.findingsTab.bulkDone", {
            created: j.data.created,
            skipped: j.data.skipped,
            total: j.data.total,
          }),
        );
        await fetchFindings();
      } else {
        alert(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("execution.errors.generic"),
          ),
        );
      }
    } finally {
      setBulkCreating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-base font-semibold text-gray-900">
          {t("findingsForAudit")}
        </h2>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleBulkCreate}
            disabled={bulkCreating}
            title={t("execution.findingsTab.bulkTitle")}
          >
            {bulkCreating ? (
              <Loader2 size={14} className="mr-1 animate-spin" />
            ) : (
              <Sparkles size={14} className="mr-1" />
            )}
            {t("execution.findingsTab.bulkButton")}
          </Button>
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus size={14} className="mr-1" />
                {t("execution.findingsTab.add")}
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{t("execution.findingsTab.add")}</DialogTitle>
              </DialogHeader>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAdd(new FormData(e.currentTarget));
                }}
                className="space-y-4"
              >
                <div>
                  <label
                    htmlFor={`${a11yId}-title`}
                    className="text-sm font-medium"
                  >
                    {t("findingTitle")}
                  </label>
                  <Input id={`${a11yId}-title`} name="title" required />
                </div>
                <div>
                  <label
                    htmlFor={`${a11yId}-description`}
                    className="text-sm font-medium"
                  >
                    {t("description")}
                  </label>
                  <textarea
                    id={`${a11yId}-description`}
                    name="description"
                    rows={3}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${a11yId}-severity`}
                    className="text-sm font-medium"
                  >
                    {t("findingSeverity")}
                  </label>
                  <select
                    id={`${a11yId}-severity`}
                    name="severity"
                    required
                    defaultValue="observation"
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  >
                    {/* [OP-509] ISO 19011 grades; the legacy ones stay valid
                        in the data but are no longer offered */}
                    <option value="major_nonconformity">
                      {t("severity.major_nonconformity")}
                    </option>
                    <option value="minor_nonconformity">
                      {t("severity.minor_nonconformity")}
                    </option>
                    <option value="opportunity_for_improvement">
                      {t("severity.opportunity_for_improvement")}
                    </option>
                    <option value="recommendation">
                      {t("severity.recommendation")}
                    </option>
                    <option value="observation">
                      {t("execution.findingsTab.severityObservation")}
                    </option>
                  </select>
                </div>
                <div>
                  <label
                    htmlFor={`${a11yId}-risk-link`}
                    className="text-sm font-medium"
                  >
                    {t("execution.common.riskLink")}
                    <span className="ml-1 text-xs text-gray-400">
                      {t("execution.findingsTab.riskLinkHint")}
                    </span>
                  </label>
                  <select
                    id={`${a11yId}-risk-link`}
                    name="riskId"
                    defaultValue=""
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  >
                    <option value="">{t("execution.common.noRiskLink")}</option>
                    {risks.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor={`${a11yId}-due`}
                    className="text-sm font-medium"
                  >
                    {t("execution.findingsTab.dueDate")}
                  </label>
                  <Input
                    id={`${a11yId}-due`}
                    name="remediationDueDate"
                    type="date"
                  />
                </div>
                <Button type="submit" className="w-full" disabled={saving}>
                  {saving ? (
                    <Loader2 size={12} className="animate-spin mr-1" />
                  ) : null}
                  {t("save")}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-32">
          <Loader2 size={24} className="animate-spin text-gray-400" />
        </div>
      ) : findings.length === 0 ? (
        <div className="text-center py-8 text-gray-400">
          <p>{t("emptyFindings")}</p>
          <p className="text-xs mt-2">{t("execution.findingsTab.emptyHint")}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {findings.map((f) => (
            <div
              key={f.id}
              className="rounded-lg border border-gray-200 bg-white p-4"
            >
              <div className="flex items-center justify-between">
                <span className="font-medium text-gray-900">{f.title}</span>
                <div className="flex items-center gap-2">
                  {severityBadge(f.severity)}
                  <Badge variant="outline">
                    {labelOr(
                      t,
                      `execution.findingStatus.${f.status}`,
                      f.status,
                    )}
                  </Badge>
                </div>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                {formatDate(f.createdAt)}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Report Tab ──────────────────────────────────────────────

interface ReportData {
  audit: AuditDetail & {
    leadAuditorEmail?: string | null;
    scopeProcesses?: string[] | null;
    scopeDepartments?: string[] | null;
    scopeFrameworks?: string[] | null;
  };
  checklists: Array<{
    id: string;
    name: string;
    sourceType: string | null;
    totalItems: number;
    completedItems: number;
  }>;
  breakdown: Array<{
    checklistId: string;
    positive: number;
    conforming: number;
    opportunity_for_improvement: number;
    observation: number;
    minor_nonconformity: number;
    major_nonconformity: number;
    nonconforming: number;
    not_applicable: number;
    unevaluated: number;
  }>;
  remediationTimeline?: {
    overdue: number;
    dueSoon: number;
    onTrack: number;
    noDeadline: number;
  };
  findings: Array<{
    id: string;
    title: string;
    description: string | null;
    severity: string;
    status: string;
    elementId: string | null;
    remediationPlan: string | null;
    remediationDueDate: string | null;
    createdAt: string;
    riskId?: string | null;
  }>;
  findingsBySeverity: Record<string, number>;
  nonconformingItems: Array<{
    id: string;
    question: string;
    result?: string | null;
    notes: string | null;
    criterionReference?: string | null;
    riskRating?: string | null;
    correctiveActionSuggestion?: string | null;
    remediationDeadline?: string | null;
    methodEntries?: MethodEntry[] | null;
    completedAt: string | null;
  }>;
  affectedRisks: Array<{
    riskId: string;
    title: string | null;
    category: string | null;
    status: string | null;
    riskScoreResidual: number | null;
    linkedFindingCount: number;
    maxSeverity: string | null;
    openFindingCount: number;
    needsReassessment: boolean;
    hasTreatmentFromAudit: boolean;
  }>;
  affectedControls: Array<{
    controlId: string;
    title: string | null;
    controlType: string | null;
    openFindingCount: number;
    maxSeverity: string | null;
  }>;
  generatedAt: string;
}

function ReportTab({ audit }: { audit: AuditDetail }) {
  const t = useTranslations("auditMgmt");
  const { formatDateTime, formatDay } = useDateFormat();
  const params = useParams<{ id: string }>();
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `/api/v1/audit-mgmt/audits/${params.id}/report`,
        );
        if (!res.ok) {
          setLoading(false);
          return;
        }
        const json = await res.json();
        if (!cancelled) setReport(json.data);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.id]);

  if (loading) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <Loader2 size={16} className="animate-spin text-gray-400" />
      </div>
    );
  }
  if (!report) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <p className="text-sm text-gray-400">
          {t("execution.report.loadFailed")}
        </p>
      </div>
    );
  }

  // ISO 19011 § 3.4 Farbskala inkl. Legacy-Synonymen.
  const sevColors: Record<string, string> = {
    major_nonconformity: "bg-red-100 text-red-900 border-red-200",
    significant_nonconformity: "bg-red-100 text-red-900 border-red-200",
    minor_nonconformity: "bg-orange-100 text-orange-900 border-orange-200",
    insignificant_nonconformity:
      "bg-orange-100 text-orange-900 border-orange-200",
    opportunity_for_improvement:
      "bg-yellow-100 text-yellow-900 border-yellow-200",
    improvement_requirement: "bg-yellow-100 text-yellow-900 border-yellow-200",
    observation: "bg-blue-100 text-blue-900 border-blue-200",
    recommendation: "bg-gray-100 text-gray-800 border-gray-200",
    positive: "bg-emerald-100 text-emerald-900 border-emerald-200",
    conforming: "bg-green-100 text-green-900 border-green-200",
  };
  const sevLabels: Record<string, string> = Object.fromEntries(
    [
      "major_nonconformity",
      "significant_nonconformity",
      "minor_nonconformity",
      "insignificant_nonconformity",
      "opportunity_for_improvement",
      "improvement_requirement",
      "observation",
      "recommendation",
      "positive",
      "conforming",
    ].map((sev) => [sev, t(`execution.report.severity.${sev}`)]),
  );

  const sumBreakdown = (key: keyof ReportData["breakdown"][number]): number =>
    report.breakdown.reduce(
      (sum, b) => sum + (typeof b[key] === "number" ? (b[key] as number) : 0),
      0,
    );

  const totalMajor = sumBreakdown("major_nonconformity");
  const totalMinor = sumBreakdown("minor_nonconformity");
  const totalOfi = sumBreakdown("opportunity_for_improvement");
  const totalObservation = sumBreakdown("observation");
  const totalPositive = sumBreakdown("positive");
  const totalConforming = sumBreakdown("conforming");
  const totalNA = sumBreakdown("not_applicable");
  const totalUnevaluated = sumBreakdown("unevaluated");
  // Legacy nonconforming: in the report as "deviation" — in addition to major/minor.
  const totalLegacyNonconforming = sumBreakdown("nonconforming");

  const totalEvaluated =
    totalPositive +
    totalConforming +
    totalOfi +
    totalObservation +
    totalMinor +
    totalMajor +
    totalLegacyNonconforming +
    totalNA;
  const totalItems = totalEvaluated + totalUnevaluated;
  const conformanceRate =
    totalEvaluated > 0
      ? Math.round(((totalPositive + totalConforming) / totalEvaluated) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Actions */}
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-gray-900">{t("report")}</h2>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            {t("execution.report.print")}
          </Button>
        </div>
      </div>

      {/* Executive Summary */}
      <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-3 print:border-0">
        <h3 className="text-sm font-semibold text-gray-900">
          {t("execution.report.executiveSummary")}
        </h3>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <InfoRow
            label={t("execution.report.audit")}
            value={report.audit.title}
          />
          <InfoRow
            label={t("status")}
            value={labelOr(
              t,
              `auditStatus.${report.audit.status}`,
              report.audit.status,
            )}
          />
          <InfoRow
            label={t("conclusion")}
            value={
              report.audit.conclusion
                ? t(`conclusions.${report.audit.conclusion}`)
                : "-"
            }
          />
          <InfoRow
            label={t("auditType")}
            value={labelOr(
              t,
              `auditTypes.${report.audit.auditType === "follow_up" ? "followUp" : report.audit.auditType}`,
              report.audit.auditType,
            )}
          />
          <InfoRow
            label={t("lead")}
            value={report.audit.leadAuditorName ?? "-"}
          />
          <InfoRow
            label={t("execution.report.email")}
            value={(report.audit as UnvalidatedJson).leadAuditorEmail ?? "-"}
          />
          <InfoRow
            label={t("actualStart")}
            value={
              report.audit.actualStart
                ? formatDay(report.audit.actualStart)
                : "-"
            }
          />
          <InfoRow
            label={t("actualEnd")}
            value={
              report.audit.actualEnd ? formatDay(report.audit.actualEnd) : "-"
            }
          />
        </div>
        {report.audit.description && (
          <div className="pt-2 border-t">
            <p className="text-xs font-medium text-gray-500 mb-1">
              {t("description")}
            </p>
            <p className="text-sm text-gray-700">{report.audit.description}</p>
          </div>
        )}
      </div>

      {/* Scope */}
      {(report.audit.scopeDescription ||
        report.audit.scopeFrameworks?.length ||
        report.audit.scopeDepartments?.length ||
        report.audit.scopeProcesses?.length) && (
        <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-3">
          <h3 className="text-sm font-semibold text-gray-900">
            {t("execution.report.scope")}
          </h3>
          {report.audit.scopeDescription && (
            <p className="text-sm text-gray-700">
              {report.audit.scopeDescription}
            </p>
          )}
          {report.audit.scopeFrameworks?.length ? (
            <InfoRow
              label={t("execution.report.frameworks")}
              value={report.audit.scopeFrameworks.join(", ")}
            />
          ) : null}
          {report.audit.scopeDepartments?.length ? (
            <InfoRow
              label={t("execution.report.departments")}
              value={report.audit.scopeDepartments.join(", ")}
            />
          ) : null}
          {report.audit.scopeProcesses?.length ? (
            <InfoRow
              label={t("execution.report.processes")}
              value={report.audit.scopeProcesses.join(", ")}
            />
          ) : null}
        </div>
      )}

      {/* Checklist conformance — 7-level ISO 19011 breakdown */}
      <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-3">
        <h3 className="text-sm font-semibold text-gray-900">
          {t("execution.report.checklistEvaluation")}{" "}
          <span className="text-xs font-normal text-gray-500">
            (ISO 19011 § 3.4)
          </span>
        </h3>
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2">
          {totalMajor > 0 && (
            <StatCard
              label={t("results.major_nonconformity")}
              value={totalMajor}
              color="bg-red-50 text-red-900 border border-red-200"
            />
          )}
          {totalMinor > 0 && (
            <StatCard
              label={t("results.minor_nonconformity")}
              value={totalMinor}
              color="bg-orange-50 text-orange-900 border border-orange-200"
            />
          )}
          {totalOfi > 0 && (
            <StatCard
              label={t("results.opportunity_for_improvement")}
              value={totalOfi}
              color="bg-yellow-50 text-yellow-900 border border-yellow-200"
            />
          )}
          {totalObservation > 0 && (
            <StatCard
              label={t("results.observation")}
              value={totalObservation}
              color="bg-blue-50 text-blue-900 border border-blue-200"
            />
          )}
          {totalPositive > 0 && (
            <StatCard
              label={t("execution.report.statPositive")}
              value={totalPositive}
              color="bg-emerald-50 text-emerald-900 border border-emerald-200"
            />
          )}
          <StatCard
            label={t("results.conforming")}
            value={totalConforming}
            color="bg-green-50 text-green-900"
          />
          {totalLegacyNonconforming > 0 && (
            <StatCard
              label={t("results.nonconforming")}
              value={totalLegacyNonconforming}
              color="bg-red-50/60 text-red-800 border border-dashed border-red-200"
            />
          )}
          <StatCard
            label={t("results.not_applicable")}
            value={totalNA}
            color="bg-gray-50 text-gray-800"
          />
          {totalUnevaluated > 0 && (
            <StatCard
              label={t("execution.report.statUnevaluated")}
              value={totalUnevaluated}
              color="bg-yellow-50 text-yellow-900"
            />
          )}
        </div>
        <div className="pt-2 text-xs text-gray-500">
          {t("execution.report.conformanceRate")}{" "}
          <span className="font-semibold text-gray-900">
            {conformanceRate}%
          </span>{" "}
          ·{" "}
          {t("execution.report.evaluatedCount", {
            evaluated: totalEvaluated,
            total: totalItems,
          })}
        </div>
        {report.checklists.length > 0 && (
          <div className="text-xs text-gray-500 pt-1">
            {t("execution.report.checklistsLabel")}{" "}
            {report.checklists
              .map((cl) => `${cl.name} (${cl.completedItems}/${cl.totalItems})`)
              .join(" · ")}
          </div>
        )}

        {/* Remediation timeline — from the API since 0293 */}
        {report.remediationTimeline && (
          <div className="mt-4 pt-4 border-t border-gray-100">
            <h4 className="text-xs font-semibold text-gray-700 mb-2">
              {t("execution.report.remediationTimeline")}
            </h4>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <StatCard
                label={t("overdue")}
                value={report.remediationTimeline.overdue}
                color="bg-red-100 text-red-900 border border-red-200"
              />
              <StatCard
                label={t("execution.report.dueWithin30")}
                value={report.remediationTimeline.dueSoon}
                color="bg-orange-50 text-orange-900 border border-orange-200"
              />
              <StatCard
                label={t("execution.report.onTrack")}
                value={report.remediationTimeline.onTrack}
                color="bg-green-50 text-green-900"
              />
              <StatCard
                label={t("execution.report.noDeadline")}
                value={report.remediationTimeline.noDeadline}
                color="bg-gray-50 text-gray-700"
              />
            </div>
          </div>
        )}
      </div>

      {/* Findings */}
      <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-gray-900">
            {t("execution.report.findingsHeading", {
              count: report.findings.length,
            })}
          </h3>
        </div>
        {Object.keys(report.findingsBySeverity).length > 0 && (
          <div className="flex flex-wrap gap-2 text-xs">
            {Object.entries(report.findingsBySeverity).map(([sev, cnt]) => (
              <span
                key={sev}
                className={`px-2 py-1 rounded-full border ${sevColors[sev] ?? "bg-gray-100 text-gray-800 border-gray-200"}`}
              >
                {sevLabels[sev] ?? sev}: <strong>{cnt}</strong>
              </span>
            ))}
          </div>
        )}
        {report.findings.length === 0 ? (
          <p className="text-sm text-gray-400">
            {t("execution.report.noFindings")}
          </p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {report.findings.map((f) => (
              <FindingRow
                key={f.id}
                finding={f}
                sevColors={sevColors}
                sevLabels={sevLabels}
                onUpdated={() => {
                  // Refetch the report data after saving
                  fetch(`/api/v1/audit-mgmt/audits/${params.id}/report`)
                    .then((r) => r.json())
                    .then((json) => setReport(json.data))
                    .catch(() => {});
                }}
              />
            ))}
          </ul>
        )}
      </div>

      {/* Betroffene Risiken (Audit → ERM Feedback-Loop) */}
      {report.affectedRisks && report.affectedRisks.length > 0 && (
        <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-900">
              {t("execution.report.affectedRisks", {
                count: report.affectedRisks.length,
              })}
            </h3>
            <span className="text-xs text-gray-500">
              ISO 27001 9.2 · ISO 31000 6.6
            </span>
          </div>
          <ul className="divide-y divide-gray-100">
            {report.affectedRisks.map((r) => (
              <li
                key={r.riskId}
                className="py-3 flex items-start justify-between gap-3"
              >
                <div className="flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    {r.needsReassessment && (
                      <span className="inline-block text-[10px] px-2 py-0.5 rounded-full border bg-red-100 text-red-900 border-red-200 font-medium">
                        {t("execution.report.needsReassessment")}
                      </span>
                    )}
                    {r.hasTreatmentFromAudit && (
                      <span className="inline-block text-[10px] px-2 py-0.5 rounded-full border bg-green-100 text-green-900 border-green-200">
                        {t("execution.report.treatmentFromAudit")}
                      </span>
                    )}
                    {r.maxSeverity && (
                      <span
                        className={`inline-block text-[10px] px-2 py-0.5 rounded-full border ${sevColors[r.maxSeverity] ?? "bg-gray-100 border-gray-200"}`}
                      >
                        {t("execution.report.maxSeverity", {
                          label: sevLabels[r.maxSeverity] ?? r.maxSeverity,
                        })}
                      </span>
                    )}
                    <span className="text-xs text-gray-400">
                      ·{" "}
                      {t("execution.common.statusValue", {
                        status: r.status
                          ? labelOr(
                              t,
                              `execution.riskStatus.${r.status}`,
                              r.status,
                            )
                          : "-",
                      })}
                    </span>
                    {r.category && (
                      <span className="text-xs text-gray-400">
                        ·{" "}
                        {labelOr(
                          t,
                          `execution.riskCategory.${r.category}`,
                          r.category,
                        )}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-medium text-gray-900 mt-1">
                    {r.title ?? t("execution.common.untitled")}
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {t("execution.report.linkedFindings", {
                      count: r.linkedFindingCount,
                    })}
                    {r.openFindingCount > 0 &&
                      ` · ${t("execution.report.openCount", { count: r.openFindingCount })}`}
                    {r.riskScoreResidual != null &&
                      ` · ${t("execution.report.residualRisk", { score: r.riskScoreResidual })}`}
                  </p>
                </div>
                <Link
                  href={`/risks/${r.riskId}`}
                  className="text-xs text-blue-600 hover:text-blue-800 whitespace-nowrap print:hidden"
                >
                  {t("execution.report.viewRisk")}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Betroffene Kontrollen (Audit → ISMS Feedback-Loop) */}
      {report.affectedControls && report.affectedControls.length > 0 && (
        <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-900">
              {t("execution.report.affectedControls", {
                count: report.affectedControls.length,
              })}
            </h3>
            <span className="text-xs text-gray-500">
              {t("execution.report.controlsEffectiveness")}
            </span>
          </div>
          <ul className="divide-y divide-gray-100">
            {report.affectedControls.map((c) => (
              <li
                key={c.controlId}
                className="py-2 flex items-start justify-between gap-3"
              >
                <div className="flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    {c.maxSeverity && (
                      <span
                        className={`inline-block text-[10px] px-2 py-0.5 rounded-full border ${sevColors[c.maxSeverity] ?? "bg-gray-100 border-gray-200"}`}
                      >
                        {t("execution.report.maxSeverity", {
                          label: sevLabels[c.maxSeverity] ?? c.maxSeverity,
                        })}
                      </span>
                    )}
                    {c.controlType && (
                      <span className="text-xs text-gray-400">
                        {labelOr(
                          t,
                          `execution.controlType.${c.controlType}`,
                          c.controlType,
                        )}
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-medium text-gray-900 mt-1">
                    {c.title ?? t("execution.common.untitled")}
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {t("execution.report.openFindings", {
                      count: c.openFindingCount,
                    })}
                  </p>
                </div>
                <Link
                  href={`/controls/${c.controlId}`}
                  className="text-xs text-blue-600 hover:text-blue-800 whitespace-nowrap print:hidden"
                >
                  {t("execution.report.viewControl")}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Nonconforming items (source of findings) */}
      {report.nonconformingItems.length > 0 && (
        <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-3">
          <h3 className="text-sm font-semibold text-gray-900">
            {t("execution.report.nonconformingItems")}
          </h3>
          <ul className="divide-y divide-gray-100">
            {report.nonconformingItems.map((it) => (
              <li key={it.id} className="py-2">
                <p className="text-sm text-gray-800">{it.question}</p>
                {it.notes && (
                  <p className="text-xs text-gray-500 mt-1">
                    {t("execution.report.note", { notes: it.notes })}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="text-xs text-gray-400 text-right">
        {t("execution.report.generatedAt", {
          date: formatDateTime(report.generatedAt),
        })}
      </p>

      {audit.reportDocumentId && (
        <Link
          href={`/documents/${audit.reportDocumentId}`}
          className="text-sm text-blue-600 hover:text-blue-800"
        >
          {t("viewReport")}
        </Link>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  color = "bg-gray-50 text-gray-800",
}: {
  label: string;
  value: number | string;
  color?: string;
}) {
  return (
    <div className={`rounded-md p-3 ${color}`}>
      <p className="text-xs font-medium opacity-80">{label}</p>
      <p className="text-xl font-bold">{value}</p>
    </div>
  );
}

// ─── Finding Row (with inline Treatment Plan editor) ─────────

// ISO-compliant status transitions per VALID_FINDING_TRANSITIONS from
// @grc/shared. Locally we only mirror the "forward" + "backward" ones for the
// UI buttons — the server validates the full transition matrix.
// Button labels live in `auditMgmt.execution.findingRow.actions.<labelKey>`.
const FINDING_NEXT_STATUS: Record<
  string,
  Array<{
    status: string;
    labelKey: string;
    variant: "primary" | "secondary" | "danger";
  }>
> = {
  identified: [
    {
      status: "in_remediation",
      labelKey: "startRemediation",
      variant: "primary",
    },
    { status: "accepted", labelKey: "accept", variant: "secondary" },
    { status: "closed", labelKey: "close", variant: "secondary" },
  ],
  in_remediation: [
    { status: "remediated", labelKey: "markRemediated", variant: "primary" },
  ],
  remediated: [
    { status: "verified", labelKey: "markVerified", variant: "primary" },
    {
      status: "in_remediation",
      labelKey: "backToRemediation",
      variant: "secondary",
    },
  ],
  verified: [{ status: "closed", labelKey: "close", variant: "primary" }],
  accepted: [{ status: "closed", labelKey: "close", variant: "primary" }],
  closed: [],
};

function FindingRow({
  finding,
  sevColors,
  sevLabels,
  onUpdated,
}: {
  finding: ReportData["findings"][number];
  sevColors: Record<string, string>;
  sevLabels: Record<string, string>;
  onUpdated: () => void;
}) {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control.
  const a11yId = useId();
  const t = useTranslations("auditMgmt");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDay } = useDateFormat();

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [transitioning, setTransitioning] = useState(false);
  const [plan, setPlan] = useState(finding.remediationPlan ?? "");
  const [due, setDue] = useState(finding.remediationDueDate ?? "");

  const nextStatuses = FINDING_NEXT_STATUS[finding.status] ?? [];

  const transitionTo = async (newStatus: string) => {
    setTransitioning(true);
    try {
      const res = await fetch(`/api/v1/findings/${finding.id}/status`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      if (res.ok) {
        onUpdated();
      } else {
        alert(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("execution.errors.statusChangeShort"),
          ),
        );
      }
    } finally {
      setTransitioning(false);
    }
  };
  // Default to syncing when the finding is already linked to a risk —
  // skipping sync on a risk-linked finding is the exception, not the rule.
  const hasRiskLink = !!finding.riskId;
  const [syncToRiskTreatment, setSyncToRiskTreatment] = useState(hasRiskLink);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/findings/${finding.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          remediationPlan: plan.trim() || null,
          remediationDueDate: due || null,
        }),
      });
      if (!res.ok) return;

      // Propagate to risk_treatment when the user opted in (and a risk is
      // linked + a plan text exists). The endpoint is idempotent, so a
      // second save updates the existing treatment instead of duplicating.
      if (syncToRiskTreatment && hasRiskLink && plan.trim()) {
        await fetch(`/api/v1/findings/${finding.id}/sync-treatment`, {
          method: "POST",
        }).catch(() => {});
      }

      setEditing(false);
      onUpdated();
    } finally {
      setSaving(false);
    }
  };

  // Overdue marker: the finding has a deadline that lies in the past
  // AND the status is still open. Red pill in the header.
  const today = new Date().toISOString().slice(0, 10);
  const isOverdue =
    finding.remediationDueDate != null &&
    finding.remediationDueDate < today &&
    (finding.status === "identified" || finding.status === "in_remediation");
  const isDueSoon =
    !isOverdue &&
    finding.remediationDueDate != null &&
    (finding.status === "identified" || finding.status === "in_remediation") &&
    (() => {
      const delta =
        (new Date(finding.remediationDueDate).getTime() -
          new Date(today).getTime()) /
        86400000;
      return delta >= 0 && delta <= 14;
    })();

  return (
    <li className="py-3 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`inline-block text-[10px] px-2 py-0.5 rounded-full border ${sevColors[finding.severity] ?? "bg-gray-100 border-gray-200"}`}
            >
              {sevLabels[finding.severity] ?? finding.severity}
            </span>
            {finding.elementId && (
              <span className="text-xs text-gray-400">{finding.elementId}</span>
            )}
            <span className="text-xs text-gray-400">
              ·{" "}
              {t("execution.common.statusValue", {
                status: labelOr(
                  t,
                  `execution.findingStatus.${finding.status}`,
                  finding.status,
                ),
              })}
            </span>
            {isOverdue && (
              <span
                className="inline-block text-[10px] px-2 py-0.5 rounded-full border bg-red-100 border-red-300 text-red-900 animate-pulse"
                title={t("execution.findingRow.overdueTitle", {
                  date: formatDay(finding.remediationDueDate),
                })}
              >
                ⚠ {t("execution.findingRow.overdue")}
              </span>
            )}
            {isDueSoon && (
              <span
                className="inline-block text-[10px] px-2 py-0.5 rounded-full border bg-amber-50 border-amber-300 text-amber-900"
                title={t("execution.findingRow.dueSoonTitle", {
                  date: formatDay(finding.remediationDueDate),
                })}
              >
                ⏰ {t("execution.findingRow.dueSoon")}
              </span>
            )}
          </div>
          <p className="text-sm font-medium text-gray-900 mt-1">
            {finding.title}
          </p>
          {finding.description && (
            <p className="text-sm text-gray-600 mt-0.5">
              {finding.description}
            </p>
          )}
        </div>
        {!editing && (
          <div className="flex flex-wrap items-center gap-1.5 print:hidden">
            {/* Status transition buttons per ISO 19011 follow-up */}
            {nextStatuses.map((next) => (
              <Button
                key={next.status}
                size="sm"
                variant={next.variant === "primary" ? "default" : "outline"}
                disabled={transitioning}
                onClick={() => void transitionTo(next.status)}
                title={t("execution.findingRow.transitionTitle", {
                  label: t(`execution.findingRow.actions.${next.labelKey}`),
                })}
              >
                {t(`execution.findingRow.actions.${next.labelKey}`)}
              </Button>
            ))}
            <Button
              size="sm"
              variant="outline"
              onClick={() => setEditing(true)}
            >
              {finding.remediationPlan
                ? t("execution.findingRow.editPlan")
                : t("execution.findingRow.addPlan")}
            </Button>
          </div>
        )}
      </div>

      {editing ? (
        <div className="rounded-md border border-blue-200 bg-blue-50/50 p-3 space-y-2 print:hidden">
          <div>
            <label
              htmlFor={`${a11yId}-action-plan`}
              className="text-xs font-medium text-gray-700 block mb-1"
            >
              {t("execution.findingRow.plan")}
            </label>
            <textarea
              id={`${a11yId}-action-plan`}
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              rows={3}
              className="w-full rounded-md border border-gray-300 px-2 py-1.5 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
              placeholder={t("execution.findingRow.planPlaceholder")}
            />
          </div>
          <div>
            <label
              htmlFor={`${a11yId}-due-date`}
              className="text-xs font-medium text-gray-700 block mb-1"
            >
              {t("execution.findingRow.dueDate")}
            </label>
            <input
              id={`${a11yId}-due-date`}
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className="rounded-md border border-gray-300 px-2 py-1.5 text-sm"
            />
          </div>
          {hasRiskLink && (
            <label className="flex items-start gap-2 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={syncToRiskTreatment}
                onChange={(e) => setSyncToRiskTreatment(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded text-blue-600"
              />
              <span className="text-xs text-gray-700">
                {t.rich("execution.findingRow.syncToRisk", {
                  strong: (chunks) => <strong>{chunks}</strong>,
                })}
              </span>
            </label>
          )}
          <div className="flex gap-2 pt-1">
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? (
                <Loader2 size={12} className="animate-spin mr-1" />
              ) : null}
              {t("save")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditing(false);
                setPlan(finding.remediationPlan ?? "");
                setDue(finding.remediationDueDate ?? "");
                setSyncToRiskTreatment(hasRiskLink);
              }}
            >
              {t("execution.common.cancel")}
            </Button>
          </div>
        </div>
      ) : (
        (finding.remediationPlan || finding.remediationDueDate) && (
          <div className="rounded-md bg-gray-50 px-3 py-2 text-xs text-gray-700 space-y-0.5">
            {finding.remediationPlan && (
              <p>
                <strong>{t("execution.findingRow.planLabel")}</strong>{" "}
                {finding.remediationPlan}
              </p>
            )}
            {finding.remediationDueDate && (
              <p>
                <strong>{t("execution.findingRow.dueLabel")}</strong>{" "}
                {formatDay(finding.remediationDueDate)}
              </p>
            )}
          </div>
        )
      )}
    </li>
  );
}
