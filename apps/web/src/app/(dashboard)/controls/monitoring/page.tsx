"use client";

// [OP-421] Texts were hard-coded (the default locale is English); they come from `icsAdvanced.controlMonitoringPage` now.
// [OP-472] Rules are created, paused, re-activated and deleted here; the
// worker job `control-monitoring-evaluator` runs them.

import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  Activity,
  Clock,
  AlertTriangle,
  XCircle,
  CheckCircle2,
  Pause,
  Play,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDateFormat } from "@/lib/format-date";
import { sendJson } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { usePickerOptions } from "@/hooks/use-picker-options";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface MonitoringRule {
  id: string;
  name: string;
  controlRef: string;
  frequency: string;
  lastResult: "pass" | "fail" | "error" | "pending";
  lastRunAt: string | null;
  status: "active" | "paused" | "disabled";
  consecutiveFailures: number;
}

interface MonitoringDashboard {
  activeRules: number;
  lastCheckAt: string | null;
  errorRate: number;
  maxConsecutiveFailures: number;
  rules: MonitoringRule[];
}

const QUERY_KEY = ["controls", "monitoring", "rules"];

const RULE_TYPES = [
  "threshold",
  "time_since",
  "trend",
  "anomaly",
  "ratio",
] as const;
type RuleType = (typeof RULE_TYPES)[number];
const FREQUENCIES = ["hourly", "daily", "weekly", "monthly"] as const;
const METRICS = [
  "ccm_score_latest",
  "test_effectiveness_rate",
  "open_findings",
] as const;
const OPERATORS = ["gte", "gt", "lte", "lt"] as const;
const EVENTS = ["control_test", "evidence", "ccm_evidence"] as const;

const SELECT_CLASS =
  "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function ControlMonitoringPage() {
  return (
    <ModuleGate moduleKey="ics">
      <ControlMonitoringInner />
    </ModuleGate>
  );
}

function ControlMonitoringInner() {
  const t = useTranslations("icsAdvanced.controlMonitoringPage");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDateTime, formatNumber } = useDateFormat();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). A non-ok response yields `null` as
  // before.
  const { data = null, isPending: loading } =
    useQuery<MonitoringDashboard | null>({
      queryKey: QUERY_KEY,
      queryFn: async () => {
        const res = await fetch("/api/v1/controls/monitoring/rules");
        if (!res.ok) return null;
        const json = await res.json();
        return (json.data ?? null) as MonitoringDashboard | null;
      },
    });

  async function act(ruleId: string, action: () => Promise<unknown>) {
    setBusyId(ruleId);
    setActionError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    } catch (err) {
      setActionError(apiErrorMessage(err, t("form.error")));
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const rules = data?.rules ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-sm text-muted-foreground mt-1">{t("subtitle")}</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-2 h-4 w-4" />
          {t("createRule")}
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-600" />
              {t("kpi.activeRules")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{data?.activeRules ?? 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Clock className="h-4 w-4 text-gray-600" />
              {t("kpi.lastCheck")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-lg font-bold">
              {data?.lastCheckAt ? formatDateTime(data.lastCheckAt) : "--"}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-yellow-600" />
              {t("kpi.errorRate")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {data?.errorRate != null
                ? formatNumber(data.errorRate, {
                    style: "percent",
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 1,
                  })
                : "0%"}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <XCircle className="h-4 w-4 text-red-600" />
              {t("kpi.consecutiveFailures")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-red-600">
              {data?.maxConsecutiveFailures ?? 0}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Rules List */}
      <Card>
        <CardHeader>
          <CardTitle>{t("listTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {actionError && (
            <p className="mb-3 text-sm text-red-600">{actionError}</p>
          )}
          {rules.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">
              {t("empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                      {t("columns.name")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                      {t("columns.controlRef")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500">
                      {t("columns.frequency")}
                    </th>
                    <th className="px-4 py-3 text-center text-xs font-medium text-gray-500">
                      {t("columns.lastResult")}
                    </th>
                    <th className="px-4 py-3 text-center text-xs font-medium text-gray-500">
                      {t("columns.status")}
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500">
                      {t("columns.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rules.map((rule) => (
                    <tr key={rule.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium">{rule.name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-gray-600">
                        {rule.controlRef}
                      </td>
                      <td className="px-4 py-3 text-gray-600">
                        {(FREQUENCIES as readonly string[]).includes(
                          rule.frequency,
                        )
                          ? t(`frequencies.${rule.frequency}`)
                          : rule.frequency}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <ResultBadge result={rule.lastResult} />
                      </td>
                      <td className="px-4 py-3 text-center">
                        <StatusBadge status={rule.status} />
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === rule.id}
                          aria-label={
                            rule.status === "active"
                              ? t("actions.pause")
                              : t("actions.activate")
                          }
                          title={
                            rule.status === "active"
                              ? t("actions.pause")
                              : t("actions.activate")
                          }
                          onClick={() =>
                            void act(rule.id, () =>
                              sendJson(
                                `/api/v1/controls/monitoring/rules/${rule.id}/status`,
                                "PUT",
                                {
                                  status:
                                    rule.status === "active"
                                      ? "paused"
                                      : "active",
                                },
                              ),
                            )
                          }
                        >
                          {rule.status === "active" ? (
                            <Pause className="h-4 w-4" />
                          ) : (
                            <Play className="h-4 w-4" />
                          )}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busyId === rule.id}
                          aria-label={t("actions.delete")}
                          title={t("actions.delete")}
                          onClick={() => {
                            if (!window.confirm(t("actions.confirmDelete")))
                              return;
                            void act(rule.id, () =>
                              sendJson(
                                `/api/v1/controls/monitoring/rules/${rule.id}`,
                                "DELETE",
                              ),
                            );
                          }}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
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

      <CreateRuleDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// [OP-472] Create dialog
// ---------------------------------------------------------------------------

function CreateRuleDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("icsAdvanced.controlMonitoringPage");
  const apiErrorMessage = useApiErrorMessage();
  const id = useId();
  const queryClient = useQueryClient();
  const controls = usePickerOptions("controls", open);
  const [ruleType, setRuleType] = useState<RuleType>("threshold");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function configuration(form: FormData): Record<string, unknown> {
    const num = (k: string) => {
      const v = String(form.get(k) ?? "").trim();
      return v === "" ? undefined : Number(v);
    };
    switch (ruleType) {
      case "threshold":
        return {
          metric: form.get("metric"),
          operator: form.get("operator"),
          value: num("value"),
          warningValue: num("warningValue"),
          windowDays: num("windowDays"),
        };
      case "time_since":
        return {
          event: form.get("event"),
          maxDays: num("maxDays"),
          warningDays: num("warningDays"),
        };
      case "trend":
        return {
          windowDays: num("windowDays"),
          maxDecline: num("maxDecline"),
          warningDecline: num("warningDecline"),
        };
      case "anomaly":
        return { windowDays: num("windowDays"), zScore: num("zScore") };
      case "ratio":
        return {
          windowDays: num("windowDays"),
          minRatio: num("minRatio"),
          warningRatio: num("warningRatio"),
        };
    }
  }

  async function submit(form: FormData) {
    setBusy(true);
    setError(null);
    try {
      await sendJson("/api/v1/controls/monitoring/rules", "POST", {
        name: String(form.get("name") ?? "").trim(),
        controlId: form.get("controlId") || undefined,
        ruleType,
        checkFrequency: form.get("checkFrequency"),
        alertThreshold: Number(form.get("alertThreshold") ?? 3),
        // JSON drops the optional bounds left empty (undefined).
        configuration: configuration(form),
      });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, t("form.error")));
    } finally {
      setBusy(false);
    }
  }

  const numberField = (
    name: string,
    opts: { required?: boolean; step?: string; defaultValue?: string } = {},
  ) => (
    <div>
      <label htmlFor={`${id}-${name}`} className="text-sm font-medium">
        {t(`form.fields.${name}`)}
      </label>
      <Input
        id={`${id}-${name}`}
        name={name}
        type="number"
        step={opts.step ?? "any"}
        required={opts.required}
        defaultValue={opts.defaultValue}
      />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("createRule")}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(new FormData(e.currentTarget));
          }}
        >
          <div>
            <label htmlFor={`${id}-name`} className="text-sm font-medium">
              {t("columns.name")}
            </label>
            <Input id={`${id}-name`} name="name" required maxLength={255} />
          </div>
          <div>
            <label htmlFor={`${id}-control`} className="text-sm font-medium">
              {t("form.control")}
            </label>
            <select
              id={`${id}-control`}
              name="controlId"
              required
              className={SELECT_CLASS}
            >
              <option value="">{t("form.choose")}</option>
              {(controls.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            {controls.isError && (
              <p className="text-sm text-red-600">{t("form.optionsError")}</p>
            )}
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor={`${id}-type`} className="text-sm font-medium">
                {t("form.ruleType")}
              </label>
              <select
                id={`${id}-type`}
                value={ruleType}
                onChange={(e) => setRuleType(e.target.value as RuleType)}
                className={SELECT_CLASS}
              >
                {RULE_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {t(`ruleTypes.${rt}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor={`${id}-freq`} className="text-sm font-medium">
                {t("columns.frequency")}
              </label>
              <select
                id={`${id}-freq`}
                name="checkFrequency"
                defaultValue="daily"
                className={SELECT_CLASS}
              >
                {FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {t(`frequencies.${f}`)}
                  </option>
                ))}
              </select>
            </div>
            {numberField("alertThreshold", {
              required: true,
              step: "1",
              defaultValue: "3",
            })}
          </div>
          <p className="text-xs text-muted-foreground">
            {t(`ruleTypeHints.${ruleType}`)}
          </p>

          {ruleType === "threshold" && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${id}-metric`} className="text-sm font-medium">
                  {t("form.fields.metric")}
                </label>
                <select
                  id={`${id}-metric`}
                  name="metric"
                  className={SELECT_CLASS}
                >
                  {METRICS.map((m) => (
                    <option key={m} value={m}>
                      {t(`metrics.${m}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor={`${id}-operator`}
                  className="text-sm font-medium"
                >
                  {t("form.fields.operator")}
                </label>
                <select
                  id={`${id}-operator`}
                  name="operator"
                  className={SELECT_CLASS}
                >
                  {OPERATORS.map((o) => (
                    <option key={o} value={o}>
                      {t(`operators.${o}`)}
                    </option>
                  ))}
                </select>
              </div>
              {numberField("value", { required: true })}
              {numberField("warningValue")}
              {numberField("windowDays", { step: "1", defaultValue: "90" })}
            </div>
          )}
          {ruleType === "time_since" && (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor={`${id}-event`} className="text-sm font-medium">
                  {t("form.fields.event")}
                </label>
                <select
                  id={`${id}-event`}
                  name="event"
                  className={SELECT_CLASS}
                >
                  {EVENTS.map((ev) => (
                    <option key={ev} value={ev}>
                      {t(`events.${ev}`)}
                    </option>
                  ))}
                </select>
              </div>
              {numberField("maxDays", { required: true, step: "1" })}
              {numberField("warningDays", { step: "1" })}
            </div>
          )}
          {ruleType === "trend" && (
            <div className="grid grid-cols-3 gap-3">
              {numberField("windowDays", { step: "1", defaultValue: "30" })}
              {numberField("maxDecline", { required: true })}
              {numberField("warningDecline")}
            </div>
          )}
          {ruleType === "anomaly" && (
            <div className="grid grid-cols-2 gap-3">
              {numberField("windowDays", { step: "1", defaultValue: "30" })}
              {numberField("zScore", { defaultValue: "3" })}
            </div>
          )}
          {ruleType === "ratio" && (
            <div className="grid grid-cols-3 gap-3">
              {numberField("windowDays", { step: "1", defaultValue: "30" })}
              {numberField("minRatio", { required: true })}
              {numberField("warningRatio")}
            </div>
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

const RULE_STATUSES = ["active", "paused", "disabled"] as const;

function ResultBadge({ result }: { result: string }) {
  const t = useTranslations("icsAdvanced.controlMonitoringPage");
  switch (result) {
    case "pass":
      return (
        <Badge
          variant="default"
          className="bg-green-100 text-green-800 border-green-300"
        >
          <CheckCircle2 className="h-3 w-3 mr-1" />
          {t("result.pass")}
        </Badge>
      );
    case "fail":
      return (
        <Badge variant="destructive">
          <XCircle className="h-3 w-3 mr-1" />
          {t("result.fail")}
        </Badge>
      );
    case "error":
      return (
        <Badge variant="secondary">
          <AlertTriangle className="h-3 w-3 mr-1" />
          {t("result.error")}
        </Badge>
      );
    default:
      return <Badge variant="outline">{t("result.pending")}</Badge>;
  }
}

function StatusBadge({ status }: { status: string }) {
  const t = useTranslations("icsAdvanced.controlMonitoringPage");
  const label = (RULE_STATUSES as readonly string[]).includes(status)
    ? t(`status.${status}`)
    : status;
  switch (status) {
    case "active":
      return <Badge variant="default">{label}</Badge>;
    case "paused":
      return <Badge variant="secondary">{label}</Badge>;
    case "disabled":
      return <Badge variant="outline">{label}</Badge>;
    default:
      return <Badge variant="outline">{label}</Badge>;
  }
}
