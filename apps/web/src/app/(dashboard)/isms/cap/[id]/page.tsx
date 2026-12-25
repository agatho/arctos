"use client";

// [OP-419] Texts were hard-coded German (the default locale is English);
// they come from `isms.capPage` now.

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useParams, useRouter } from "next/navigation";
import {
  Loader2,
  ArrowLeft,
  AlertTriangle,
  CheckCircle,
  Clock,
  ClipboardList,
  Wrench,
  ShieldCheck,
  FileSearch,
} from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

/* ── Types ── */

interface CorrectiveAction {
  id: string;
  title: string;
  description: string | null;
  action_type: string;
  assigned_to_name: string | null;
  due_date: string | null;
  completed_at: string | null;
  verification_required: boolean;
  verified_by_name: string | null;
  verified_at: string | null;
  verification_result: string | null;
  verification_notes: string | null;
  effectiveness_review_date: string | null;
  effectiveness_rating: string | null;
  effectiveness_notes: string | null;
  status: string;
}

interface NonconformityDetail {
  id: string;
  nc_code: string;
  title: string;
  description: string | null;
  source_type: string;
  severity: string;
  category: string | null;
  iso_clause: string | null;
  identified_at: string;
  due_date: string | null;
  closed_at: string | null;
  identified_by_name: string | null;
  assigned_to_name: string | null;
  root_cause: string | null;
  root_cause_method: string | null;
  status: string;
  tags: string[];
  corrective_actions: CorrectiveAction[];
}

/* ── Status colours and known values (labels in isms.capPage) ── */

const STATUS_COLORS: Record<string, string> = {
  open: "bg-red-100 text-red-900",
  analysis: "bg-orange-100 text-orange-900",
  action_planned: "bg-yellow-100 text-yellow-900",
  in_progress: "bg-blue-100 text-blue-900",
  verification: "bg-purple-100 text-purple-900",
  closed: "bg-green-100 text-green-900",
  reopened: "bg-red-100 text-red-900",
};

const STATUSES = [
  "open",
  "analysis",
  "action_planned",
  "in_progress",
  "verification",
  "closed",
  "reopened",
];

const SEVERITY_COLORS: Record<string, string> = {
  major: "bg-red-100 text-red-900",
  minor: "bg-yellow-100 text-yellow-900",
  observation: "bg-blue-100 text-blue-900",
};

const SEVERITIES = ["major", "minor", "observation"];
const SOURCES = [
  "internal_audit",
  "management_review",
  "incident",
  "assessment",
  "external_audit",
  "complaint",
];
const ROOT_CAUSE_METHODS = ["five_why", "ishikawa", "fault_tree", "pareto"];
const ACTION_TYPES = ["corrective", "preventive", "containment"];

const CA_STATUS_COLORS: Record<string, string> = {
  planned: "bg-gray-100 text-gray-700",
  in_progress: "bg-blue-100 text-blue-900",
  completed: "bg-green-100 text-green-900",
  verified: "bg-teal-100 text-teal-900",
  ineffective: "bg-red-100 text-red-900",
};

const ACTION_STATUSES = [
  "planned",
  "in_progress",
  "completed",
  "verified",
  "ineffective",
];

/* ── Helpers ── */

function isOverdue(dueDate: string | null, status: string): boolean {
  if (!dueDate || status === "closed") return false;
  return new Date(dueDate) < new Date();
}

/* ── Component ── */

export default function IsmsCapDetailPage() {
  return (
    <ModuleGate moduleKey="isms">
      <ModuleTabNav />
      <CapDetailInner />
    </ModuleGate>
  );
}

function CapDetailInner() {
  const t = useTranslations("isms.capPage");
  const label = (group: string, key: string | null, known: string[]) =>
    key && known.includes(key) ? t(`${group}.${key}`) : (key ?? "—");
  const { formatDate: fmtDate } = useDateFormat();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields `null` as before
  // ("not found").
  const { data = null, isPending: loading } =
    useQuery<NonconformityDetail | null>({
      queryKey: ["isms", "nonconformities", id],
      queryFn: async () => {
        const res = await fetch(`/api/v1/isms/nonconformities/${id}`);
        if (!res.ok) return null;
        const json = await res.json();
        return (json.data ?? null) as NonconformityDetail | null;
      },
    });

  if (loading && !data) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (!data) {
    return (
      <p className="text-center text-gray-500 py-12">{t("detail.notFound")}</p>
    );
  }

  const actions = data.corrective_actions ?? [];
  const completedActions = actions.filter(
    (a) => a.status === "completed" || a.status === "verified",
  );
  const overdue = isOverdue(data.due_date, data.status);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push("/isms/cap")}
            aria-label={t("detail.back")}
          >
            <ArrowLeft size={16} />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm text-gray-500">
                {data.nc_code}
              </span>
              <h1 className="text-2xl font-bold text-gray-900">{data.title}</h1>
            </div>
            <div className="flex items-center gap-2 mt-1">
              <Badge
                className={SEVERITY_COLORS[data.severity] ?? "bg-gray-100"}
              >
                {label("severities", data.severity, SEVERITIES)}
              </Badge>
              <Badge className={STATUS_COLORS[data.status] ?? "bg-gray-100"}>
                {label("statuses", data.status, STATUSES)}
              </Badge>
              {overdue && (
                <Badge className="bg-red-600 text-white">
                  <Clock size={10} className="mr-1" /> {t("overdue")}
                </Badge>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Description */}
      {data.description && (
        <div className="rounded-lg border border-gray-200 bg-white p-6">
          <h2 className="text-sm font-semibold text-gray-600 uppercase tracking-wide mb-2 flex items-center gap-2">
            <FileSearch size={14} /> {t("description")}
          </h2>
          <p className="text-sm text-gray-800 whitespace-pre-wrap">
            {data.description}
          </p>
        </div>
      )}

      {/* Master data */}
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <h2 className="text-sm font-semibold text-gray-600 uppercase tracking-wide mb-4 flex items-center gap-2">
          <ClipboardList size={14} /> {t("detail.masterData")}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <FieldRow
            label={t("source")}
            value={label("sources", data.source_type, SOURCES)}
          />
          <FieldRow
            label={t("severity")}
            value={label("severities", data.severity, SEVERITIES)}
          />
          <FieldRow
            label={t("detail.isoClause")}
            value={data.iso_clause ?? "—"}
          />
          <FieldRow
            label={t("detail.identifiedAt")}
            value={fmtDate(data.identified_at)}
          />
          <FieldRow
            label={t("dueDate")}
            value={fmtDate(data.due_date)}
            highlight={overdue}
          />
          <FieldRow
            label={t("detail.closedAt")}
            value={fmtDate(data.closed_at)}
          />
          <FieldRow
            label={t("detail.identifiedBy")}
            value={data.identified_by_name ?? "—"}
          />
          <FieldRow
            label={t("detail.assignedTo")}
            value={data.assigned_to_name ?? "—"}
          />
          <FieldRow label={t("detail.category")} value={data.category ?? "—"} />
        </div>
      </div>

      {/* Root cause analysis */}
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <h2 className="text-sm font-semibold text-gray-600 uppercase tracking-wide mb-4 flex items-center gap-2">
          <AlertTriangle size={14} /> {t("detail.rootCauseSection")}
        </h2>
        {data.root_cause ? (
          <div className="space-y-3">
            <div>
              <dt className="text-xs font-medium text-gray-500">
                {t("detail.method")}
              </dt>
              <dd className="text-sm text-gray-900 mt-0.5">
                {label("methods", data.root_cause_method, ROOT_CAUSE_METHODS)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-gray-500">
                {t("detail.rootCause")}
              </dt>
              <dd className="text-sm text-gray-800 whitespace-pre-wrap mt-0.5">
                {data.root_cause}
              </dd>
            </div>
          </div>
        ) : (
          <p className="text-sm text-gray-400 italic">
            {t("detail.noRootCause")}
          </p>
        )}
      </div>

      {/* Corrective actions */}
      <div className="rounded-lg border border-gray-200 bg-white p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-gray-600 uppercase tracking-wide flex items-center gap-2">
            <Wrench size={14} /> {t("detail.actions")}
          </h2>
          <span className="text-sm text-gray-500">
            {t("detail.actionsDone", {
              done: completedActions.length,
              total: actions.length,
            })}
          </span>
        </div>

        {actions.length === 0 ? (
          <p className="text-sm text-gray-400 italic">
            {t("detail.noActions")}
          </p>
        ) : (
          <div className="space-y-4">
            {actions.map((action) => {
              const caOverdue = isOverdue(action.due_date, action.status);
              return (
                <div
                  key={action.id}
                  className="rounded-lg border border-gray-100 bg-gray-50 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm text-gray-900">
                        {action.title}
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {label("actionTypes", action.action_type, ACTION_TYPES)}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2">
                      {caOverdue && (
                        <Badge className="bg-red-600 text-white text-[10px]">
                          <Clock size={8} className="mr-0.5" /> {t("overdue")}
                        </Badge>
                      )}
                      <Badge
                        className={
                          CA_STATUS_COLORS[action.status] ?? "bg-gray-100"
                        }
                      >
                        {label(
                          "actionStatuses",
                          action.status,
                          ACTION_STATUSES,
                        )}
                      </Badge>
                    </div>
                  </div>

                  {action.description && (
                    <p className="text-sm text-gray-600">
                      {action.description}
                    </p>
                  )}

                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-gray-500">
                        {t("detail.assignedTo")}
                      </span>
                      <p className="text-gray-800 font-medium">
                        {action.assigned_to_name ?? "—"}
                      </p>
                    </div>
                    <div>
                      <span className="text-gray-500">{t("dueDate")}</span>
                      <p
                        className={`font-medium ${caOverdue ? "text-red-600" : "text-gray-800"}`}
                      >
                        {fmtDate(action.due_date)}
                      </p>
                    </div>
                    <div>
                      <span className="text-gray-500">
                        {t("detail.completed")}
                      </span>
                      <p className="text-gray-800 font-medium">
                        {fmtDate(action.completed_at)}
                      </p>
                    </div>
                    <div>
                      <span className="text-gray-500">
                        {t("detail.verified")}
                      </span>
                      <p className="text-gray-800 font-medium">
                        {action.verified_at ? (
                          <span className="flex items-center gap-1">
                            <CheckCircle size={10} className="text-green-600" />
                            {fmtDate(action.verified_at)}
                          </span>
                        ) : action.verification_required ? (
                          t("detail.verificationPending")
                        ) : (
                          t("detail.verificationNotRequired")
                        )}
                      </p>
                    </div>
                  </div>

                  {/* Verification details */}
                  {action.verified_at && (
                    <div className="rounded-md bg-green-50 border border-green-200 p-3 text-xs space-y-1">
                      <div className="flex items-center gap-2">
                        <ShieldCheck size={12} className="text-green-600" />
                        <span className="font-medium text-green-800">
                          {t("detail.verifiedBy", {
                            name: action.verified_by_name ?? "—",
                            date: fmtDate(action.verified_at),
                          })}
                        </span>
                      </div>
                      {action.verification_result && (
                        <p className="text-green-700">
                          {t("detail.result", {
                            result: action.verification_result,
                          })}
                        </p>
                      )}
                      {action.verification_notes && (
                        <p className="text-green-700">
                          {action.verification_notes}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Effectiveness review */}
                  {action.effectiveness_rating && (
                    <div className="rounded-md bg-blue-50 border border-blue-200 p-3 text-xs space-y-1">
                      <span className="font-medium text-blue-800">
                        {t("detail.effectiveness", {
                          rating: action.effectiveness_rating,
                        })}
                      </span>
                      {action.effectiveness_review_date && (
                        <p className="text-blue-700">
                          {t("detail.date", {
                            date: fmtDate(action.effectiveness_review_date),
                          })}
                        </p>
                      )}
                      {action.effectiveness_notes && (
                        <p className="text-blue-700">
                          {action.effectiveness_notes}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Field Row ── */

function FieldRow({
  label,
  value,
  highlight,
}: {
  label: string;
  value: string;
  highlight?: boolean;
}) {
  return (
    <div>
      <dt className="text-xs font-medium text-gray-500">{label}</dt>
      <dd
        className={`text-sm mt-0.5 ${highlight ? "text-red-600 font-semibold" : "text-gray-900"}`}
      >
        {value}
      </dd>
    </div>
  );
}
