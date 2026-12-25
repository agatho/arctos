"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  RefreshCcw,
  ShieldCheck,
  Clock,
  AlertTriangle,
  XCircle,
  CheckCircle2,
  Play,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { fetchAllPages, fetchJson } from "@/lib/api-client";
import {
  sendJson,
  useWorkflowEntities,
} from "@/components/admin-workflows/api";
import {
  Field,
  FormError,
  NativeSelect,
  useEntityTypeLabel,
  useWorkflowFieldLabel,
} from "@/components/admin-workflows/form-controls";
import { useApiErrorMessage } from "@/lib/api-error-message";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] Wave 6b. Hard-wired German, written in
 * HTML entities (`Datenqualit&auml;tsregeln`,
 * `Verst&ouml;&szlig;e`).
 *
 * A side finding of the same class as OP-190: the error rate was built with
 * `toFixed(1)` — that is locale-blind and ALWAYS yields a
 * decimal point. `formatNumber` from `lib/format-date.ts` exists exactly for that.
 * The percent sign lives in the catalogue and not in `Intl.NumberFormat`: the
 * value already arrives as a percentage (12.5 = 12.5 %).
 *
 * [OP-470] Rules can now be defined, run (one, or all active ones), switched
 * on and off and deleted. Each run counts the live records of the entity
 * type and the ones that break the rule; the worker job
 * `data-quality-check` repeats that every night.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DataQualityStats {
  activeRules: number;
  lastCheck: string | null;
  errorRate: number | null;
  openViolations: number;
}

type RuleType = "range" | "pattern" | "required" | "unique";
type Severity = "low" | "medium" | "high" | "critical";

interface DataQualityRule {
  id: string;
  name: string;
  entityType: string;
  field: string;
  ruleType: RuleType;
  severity: Severity;
  status: "active" | "inactive";
  isActive: boolean;
  violationCount: number;
  checkedCount: number;
  lastRunAt: string | null;
  lastRunStatus: "ok" | "error" | null;
  lastRunError: string | null;
  updatedAt: string;
}

interface RuleForm {
  name: string;
  description: string;
  entityType: string;
  fieldName: string;
  ruleType: RuleType;
  severity: Severity;
  min: string;
  max: string;
  pattern: string;
}

const RULE_TYPES: readonly RuleType[] = [
  "range",
  "pattern",
  "required",
  "unique",
];
const SEVERITIES: readonly Severity[] = ["low", "medium", "high", "critical"];

/** Field kinds each rule type can check (mirrors the server's rule). */
const RULE_FIELD_KINDS: Record<RuleType, readonly string[]> = {
  range: ["number"],
  pattern: ["text", "enum"],
  required: ["text", "enum", "number", "date", "uuid"],
  unique: ["text", "number", "uuid"],
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const statusColors: Record<string, string> = {
  active: "bg-green-100 text-green-800",
  inactive: "bg-gray-100 text-gray-800",
};

const severityColors: Record<string, string> = {
  low: "bg-blue-100 text-blue-800",
  medium: "bg-yellow-100 text-yellow-800",
  high: "bg-orange-100 text-orange-800",
  critical: "bg-red-100 text-red-800",
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DataQualityPage() {
  const apiErrorMessage = useApiErrorMessage();
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const { formatDate, formatNumber } = useDateFormat();
  const typeLabel = useEntityTypeLabel();
  const fieldLabel = useWorkflowFieldLabel();
  const { data: entities = [] } = useWorkflowEntities();
  const [form, setForm] = useState<RuleForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query`.
  const {
    data,
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<{ rules: DataQualityRule[]; stats: DataQualityStats | null }>({
    queryKey: ["data-quality", "rules"],
    queryFn: async () => {
      // The KPIs come with every page; one row is enough to read them.
      const [rules, first] = await Promise.all([
        fetchAllPages<DataQualityRule>("/api/v1/data-quality/rules"),
        fetchJson<{ stats?: DataQualityStats }>(
          "/api/v1/data-quality/rules?limit=1",
        ),
      ]);
      return { rules, stats: first.stats ?? null };
    },
  });
  const rules = data?.rules ?? [];
  const stats = data?.stats ?? null;

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const rowAction = async (call: Promise<{ ok: boolean; error: unknown }>) => {
    setActionError(null);
    setBusy(true);
    const result = await call;
    setBusy(false);
    if (!result.ok)
      setActionError(
        apiErrorMessage(result.error, t("workflowForms.actionFailed")),
      );
    await refetch();
  };

  const fieldOptions = (entityType: string, ruleType: RuleType) =>
    (entities.find((e) => e.type === entityType)?.fields ?? [])
      .filter((f) => RULE_FIELD_KINDS[ruleType].includes(f.kind))
      .map((f) => ({ value: f.name, label: fieldLabel(f.name) }));

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setFormError(null);
    const configuration =
      form.ruleType === "range"
        ? {
            ...(form.min !== "" ? { min: Number(form.min) } : {}),
            ...(form.max !== "" ? { max: Number(form.max) } : {}),
          }
        : form.ruleType === "pattern"
          ? { pattern: form.pattern }
          : {};
    const result = await sendJson("/api/v1/data-quality/rules", "POST", {
      name: form.name,
      ...(form.description ? { description: form.description } : {}),
      entityType: form.entityType,
      fieldName: form.fieldName,
      ruleType: form.ruleType,
      severity: form.severity,
      configuration,
    });
    setBusy(false);
    if (!result.ok) {
      setFormError(
        apiErrorMessage(result.error, t("workflowForms.saveFailed")),
      );
      return;
    }
    setForm(null);
    await refetch();
  };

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
          <h1 className="text-2xl font-bold text-gray-900">
            {t("dataQuality.title")}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {t("dataQuality.description")}
          </p>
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
            {tCommon("actions.refresh")}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={busy || rules.length === 0}
            onClick={() =>
              void rowAction(sendJson("/api/v1/data-quality/run", "POST"))
            }
          >
            <Play className="h-4 w-4 mr-2" />
            {t("dataQuality.runAll")}
          </Button>
          <Button
            onClick={() => {
              setFormError(null);
              setForm({
                name: "",
                description: "",
                entityType: "",
                fieldName: "",
                ruleType: "required",
                severity: "medium",
                min: "",
                max: "",
                pattern: "",
              });
            }}
          >
            <Plus className="mr-2 h-4 w-4" />
            {t("reminders.create")}
          </Button>
        </div>
      </div>

      <FormError message={actionError} />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <ShieldCheck className="h-8 w-8 text-blue-500" />
              <div>
                <p className="text-2xl font-bold">{stats?.activeRules ?? 0}</p>
                <p className="text-xs text-gray-500">
                  {t("dataQuality.kpi.activeRules")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <Clock className="h-8 w-8 text-green-500" />
              <div>
                <p className="text-2xl font-bold">
                  {stats?.lastCheck ? formatDate(stats.lastCheck) : "—"}
                </p>
                <p className="text-xs text-gray-500">
                  {t("dataQuality.kpi.lastCheck")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <AlertTriangle className="h-8 w-8 text-orange-500" />
              <div>
                <p className="text-2xl font-bold">
                  {stats?.errorRate != null
                    ? t("dataQuality.percent", {
                        value: formatNumber(stats.errorRate, {
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        }),
                      })
                    : "—"}
                </p>
                <p className="text-xs text-gray-500">
                  {t("dataQuality.kpi.errorRate")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <XCircle className="h-8 w-8 text-red-500" />
              <div>
                <p className="text-2xl font-bold">
                  {stats?.openViolations ?? 0}
                </p>
                <p className="text-xs text-gray-500">
                  {t("dataQuality.kpi.openViolations")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Rules Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("dataQuality.tableTitle", { count: rules.length })}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {rules.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-sm text-gray-400">
              <CheckCircle2 className="mb-3 h-10 w-10" />
              <p className="font-medium text-gray-500">
                {t("dataQuality.empty")}
              </p>
              <p className="mt-1 text-gray-400">{t("dataQuality.emptyHint")}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead>
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("reminders.column.name")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("reminders.column.entityType")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("dataQuality.column.field")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("dataQuality.column.ruleType")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("dataQuality.column.severity")}
                    </th>
                    <th className="px-4 py-3 text-center text-xs font-medium uppercase text-gray-500">
                      {t("dataQuality.column.violations")}
                    </th>
                    <th className="px-4 py-3 text-center text-xs font-medium uppercase text-gray-500">
                      {t("reminders.column.status")}
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-medium uppercase text-gray-500">
                      {t("workflowForms.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rules.map((rule) => (
                    <tr key={rule.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 text-sm font-medium text-gray-900">
                        {rule.name}
                        <span className="block text-xs font-normal text-gray-500">
                          {rule.lastRunAt
                            ? t("dataQuality.lastRun", {
                                value: formatDate(rule.lastRunAt),
                                checked: rule.checkedCount,
                              })
                            : t("dataQuality.neverRun")}
                        </span>
                        {rule.lastRunStatus === "error" &&
                          rule.lastRunError && (
                            <span className="block text-xs font-normal text-red-600">
                              {t("dataQuality.runFailed", {
                                reason: rule.lastRunError,
                              })}
                            </span>
                          )}
                      </td>
                      <td className="px-4 py-3 text-sm text-gray-600">
                        {typeLabel(rule.entityType)}
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-sm text-gray-700">
                          {fieldLabel(rule.field)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className="text-xs">
                          {RULE_TYPES.includes(rule.ruleType)
                            ? t(`dataQuality.ruleType.${rule.ruleType}`)
                            : rule.ruleType}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          className={`text-xs ${severityColors[rule.severity] ?? ""}`}
                        >
                          {SEVERITIES.includes(rule.severity)
                            ? t(`dataQuality.severity.${rule.severity}`)
                            : rule.severity}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-center text-sm">
                        {rule.violationCount > 0 ? (
                          <span className="font-medium text-red-600">
                            {rule.violationCount}
                          </span>
                        ) : (
                          <span className="text-gray-400">0</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Badge
                          className={
                            statusColors[rule.status] ??
                            "bg-gray-100 text-gray-800"
                          }
                        >
                          {t(`dataLinks.status.${rule.status}`)}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Switch
                          checked={rule.isActive}
                          aria-label={t("workflowForms.activeToggle")}
                          onCheckedChange={() =>
                            void rowAction(
                              sendJson(
                                `/api/v1/data-quality/rules/${rule.id}`,
                                "PATCH",
                                { isActive: !rule.isActive },
                              ),
                            )
                          }
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t("dataQuality.run")}
                          disabled={busy}
                          onClick={() =>
                            void rowAction(
                              sendJson(
                                `/api/v1/data-quality/rules/${rule.id}/run`,
                                "POST",
                              ),
                            )
                          }
                        >
                          <Play className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={tCommon("actions.delete")}
                          onClick={() => {
                            if (
                              !confirm(
                                t("dataQuality.confirmDelete", {
                                  name: rule.name,
                                }),
                              )
                            )
                              return;
                            void rowAction(
                              sendJson(
                                `/api/v1/data-quality/rules/${rule.id}`,
                                "DELETE",
                              ),
                            );
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={form !== null}
        onOpenChange={(open) => !open && setForm(null)}
      >
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("reminders.create")}</DialogTitle>
            <DialogDescription>{t("dataQuality.createHint")}</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <Field label={t("workflowForms.name")} htmlFor="dq-name">
                <Input
                  id="dq-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </Field>
              <Field
                label={t("workflowForms.descriptionLabel")}
                htmlFor="dq-desc"
              >
                <Textarea
                  id="dq-desc"
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label={t("dataQuality.column.ruleType")}
                  htmlFor="dq-type"
                >
                  <NativeSelect
                    id="dq-type"
                    value={form.ruleType}
                    onChange={(v) =>
                      setForm({
                        ...form,
                        ruleType: v as RuleType,
                        fieldName: "",
                      })
                    }
                    options={RULE_TYPES.map((r) => ({
                      value: r,
                      label: t(`dataQuality.ruleType.${r}`),
                    }))}
                  />
                </Field>
                <Field
                  label={t("dataQuality.column.severity")}
                  htmlFor="dq-sev"
                >
                  <NativeSelect
                    id="dq-sev"
                    value={form.severity}
                    onChange={(v) =>
                      setForm({ ...form, severity: v as Severity })
                    }
                    options={SEVERITIES.map((s) => ({
                      value: s,
                      label: t(`dataQuality.severity.${s}`),
                    }))}
                  />
                </Field>
                <Field
                  label={t("workflowForms.entityType")}
                  htmlFor="dq-entity"
                >
                  <NativeSelect
                    id="dq-entity"
                    value={form.entityType}
                    placeholder={t("workflowForms.select")}
                    onChange={(v) =>
                      setForm({ ...form, entityType: v, fieldName: "" })
                    }
                    options={entities.map((e) => ({
                      value: e.type,
                      label: typeLabel(e.type),
                    }))}
                  />
                </Field>
                <Field label={t("dataQuality.column.field")} htmlFor="dq-field">
                  <NativeSelect
                    id="dq-field"
                    value={form.fieldName}
                    placeholder={t("workflowForms.select")}
                    disabled={!form.entityType}
                    onChange={(v) => setForm({ ...form, fieldName: v })}
                    options={fieldOptions(form.entityType, form.ruleType)}
                  />
                </Field>
              </div>
              {form.ruleType === "range" && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label={t("dataQuality.min")} htmlFor="dq-min">
                    <Input
                      id="dq-min"
                      type="number"
                      value={form.min}
                      onChange={(e) =>
                        setForm({ ...form, min: e.target.value })
                      }
                    />
                  </Field>
                  <Field label={t("dataQuality.max")} htmlFor="dq-max">
                    <Input
                      id="dq-max"
                      type="number"
                      value={form.max}
                      onChange={(e) =>
                        setForm({ ...form, max: e.target.value })
                      }
                    />
                  </Field>
                </div>
              )}
              {form.ruleType === "pattern" && (
                <Field
                  label={t("dataQuality.pattern")}
                  htmlFor="dq-pattern"
                  hint={t("dataQuality.patternHint")}
                >
                  <Input
                    id="dq-pattern"
                    value={form.pattern}
                    className="font-mono"
                    onChange={(e) =>
                      setForm({ ...form, pattern: e.target.value })
                    }
                  />
                </Field>
              )}
              <FormError message={formError} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              {tCommon("actions.cancel")}
            </Button>
            <Button
              onClick={() => void save()}
              disabled={
                busy || !form?.name || !form?.entityType || !form?.fieldName
              }
            >
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {tCommon("actions.create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
