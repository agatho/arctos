"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  RefreshCcw,
  Bell,
  Mail,
  MessageSquare,
  BellOff,
  Hash,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
import { fetchAllPages } from "@/lib/api-client";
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
 * [ARCTOS-FULL-2026-08-31 · OP-070] Wave 6b. Hard-wired German.
 *
 * A side finding that became visible during the switch: the plural was
 * hand-built — `Regel{rules.length !== 1 ? "n" : ""}`. That is exactly the
 * rule that ICU knows and that reads differently in other languages; it now
 * lives in the catalogue as a `plural` expression.
 *
 * [OP-470] Rules can now be created, switched on and off and deleted, and
 * they fire: the worker job `reminder-rules` evaluates every active rule
 * once a day.
 */

// ── Types ─────────────────────────────────────────────────────

type ConditionType = "days_before_due" | "days_overdue" | "no_activity";
type Channel = "in_app" | "email" | "slack" | "teams";

interface ReminderRule {
  id: string;
  name: string;
  entityType: string;
  conditionType: ConditionType;
  conditionField: string;
  conditionValue: number;
  channel: Channel;
  template: string | null;
  isActive: boolean;
  lastExecuted: string | null;
  createdAt: string;
}

interface RuleForm {
  name: string;
  entityType: string;
  conditionType: ConditionType;
  conditionField: string;
  conditionValue: string;
  channel: Channel;
  template: string;
}

const CONDITION_TYPES: readonly ConditionType[] = [
  "days_before_due",
  "days_overdue",
  "no_activity",
];
const CHANNELS: readonly Channel[] = ["in_app", "email", "slack", "teams"];

// ── Helpers ───────────────────────────────────────────────────

const CHANNEL_CONFIG: Record<
  string,
  { key: string; icon: typeof Bell; className: string }
> = {
  in_app: {
    key: "in_app",
    icon: Bell,
    className: "bg-blue-100 text-blue-800 border-blue-200",
  },
  email: {
    key: "email",
    icon: Mail,
    className: "bg-purple-100 text-purple-800 border-purple-200",
  },
  slack: {
    key: "slack",
    icon: MessageSquare,
    className: "bg-green-100 text-green-800 border-green-200",
  },
  teams: {
    key: "teams",
    icon: Hash,
    className: "bg-indigo-100 text-indigo-800 border-indigo-200",
  },
};

// ── Component ─────────────────────────────────────────────────

export default function RemindersPage() {
  const apiErrorMessage = useApiErrorMessage();
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const { formatDateTime } = useDateFormat();
  const typeLabel = useEntityTypeLabel();
  const fieldLabel = useWorkflowFieldLabel();
  const { data: entities = [] } = useWorkflowEntities();
  const [form, setForm] = useState<RuleForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query`.
  const {
    data: rules = [],
    isPending: loading,
    isError: error,
    isFetching,
    refetch,
  } = useQuery<ReminderRule[]>({
    queryKey: ["reminders", "rules"],
    queryFn: () => fetchAllPages<ReminderRule>("/api/v1/reminders/rules"),
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const conditionText = (rule: {
    conditionType: string;
    conditionField: string;
    conditionValue: number;
  }) =>
    CONDITION_TYPES.includes(rule.conditionType as ConditionType)
      ? t(`reminders.condition.${rule.conditionType}`, {
          days: rule.conditionValue,
          field: fieldLabel(rule.conditionField),
        })
      : rule.conditionType;

  const dateFields = (entityType: string) =>
    (entities.find((e) => e.type === entityType)?.fields ?? []).filter(
      (f) => f.kind === "date",
    );
  const selectedEntity = entities.find((e) => e.type === form?.entityType);

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setFormError(null);
    const result = await sendJson("/api/v1/reminders/rules", "POST", {
      name: form.name,
      entityType: form.entityType,
      conditionType: form.conditionType,
      conditionField:
        form.conditionType === "no_activity"
          ? "updated_at"
          : form.conditionField,
      conditionValue: Number(form.conditionValue),
      channel: form.channel,
      ...(form.template ? { template: form.template } : {}),
    });
    setSaving(false);
    if (!result.ok) {
      setFormError(
        apiErrorMessage(result.error, t("workflowForms.saveFailed")),
      );
      return;
    }
    setForm(null);
    await refetch();
  };

  const rowAction = async (call: Promise<{ ok: boolean; error: unknown }>) => {
    setActionError(null);
    const result = await call;
    if (!result.ok)
      setActionError(
        apiErrorMessage(result.error, t("workflowForms.actionFailed")),
      );
    await refetch();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {t("reminders.title")}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {t("reminders.description")}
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
              size={14}
              className={isFetching ? "animate-spin" : ""}
            />
            <span className="sr-only">{tCommon("actions.refresh")}</span>
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setFormError(null);
              setForm({
                name: "",
                entityType: "",
                conditionType: "days_before_due",
                conditionField: "",
                conditionValue: "7",
                channel: "in_app",
                template: "",
              });
            }}
          >
            <Plus size={16} className="mr-1" />
            {t("reminders.create")}
          </Button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {t("reminders.loadError")}
        </div>
      )}
      <FormError message={actionError} />

      {/* Table */}
      {rules.length === 0 && !error ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <BellOff size={48} className="text-gray-500 mb-4" />
            <p className="text-sm font-medium text-gray-500">
              {t("reminders.empty")}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              {t("reminders.emptyHint")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>{t("reminders.allRules")}</CardTitle>
            <CardDescription>
              {t("reminders.ruleCount", { count: rules.length })}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200">
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("reminders.column.name")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("reminders.column.entityType")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("reminders.column.condition")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("reminders.column.channel")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium text-gray-600">
                      {t("reminders.column.status")}
                    </th>
                    <th className="text-right py-2 px-3 font-medium text-gray-600">
                      {t("workflowForms.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((rule) => {
                    const channelCfg =
                      CHANNEL_CONFIG[rule.channel] ?? CHANNEL_CONFIG.in_app;
                    const ChannelIcon = channelCfg.icon;

                    return (
                      <tr
                        key={rule.id}
                        className="border-b border-gray-100 hover:bg-gray-50"
                      >
                        <td className="py-3 px-3 font-medium text-gray-900">
                          {rule.name}
                          <span className="block text-xs font-normal text-gray-500">
                            {rule.lastExecuted
                              ? t("reminders.lastRun", {
                                  value: formatDateTime(rule.lastExecuted),
                                })
                              : t("reminders.neverRun")}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-gray-600">
                          {typeLabel(rule.entityType)}
                        </td>
                        <td className="py-3 px-3 text-gray-600">
                          {conditionText(rule)}
                        </td>
                        <td className="py-3 px-3">
                          <Badge
                            variant="outline"
                            className={channelCfg.className}
                          >
                            <ChannelIcon size={12} className="mr-1" />
                            {t(`reminders.channel.${channelCfg.key}`)}
                          </Badge>
                        </td>
                        <td className="py-3 px-3">
                          {rule.isActive ? (
                            <Badge
                              variant="outline"
                              className="bg-green-100 text-green-800 border-green-200"
                            >
                              {tCommon("status.active")}
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-gray-100 text-gray-500 border-gray-200"
                            >
                              {tCommon("status.inactive")}
                            </Badge>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <Switch
                            checked={rule.isActive}
                            aria-label={t("workflowForms.activeToggle")}
                            onCheckedChange={() =>
                              void rowAction(
                                sendJson(
                                  `/api/v1/reminders/rules/${rule.id}`,
                                  "PATCH",
                                  { isActive: !rule.isActive },
                                ),
                              )
                            }
                          />
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={tCommon("actions.delete")}
                            onClick={() => {
                              if (
                                !confirm(
                                  t("reminders.confirmDelete", {
                                    name: rule.name,
                                  }),
                                )
                              )
                                return;
                              void rowAction(
                                sendJson(
                                  `/api/v1/reminders/rules/${rule.id}`,
                                  "DELETE",
                                ),
                              );
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <Dialog
        open={form !== null}
        onOpenChange={(open) => !open && setForm(null)}
      >
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("reminders.create")}</DialogTitle>
            <DialogDescription>{t("reminders.createHint")}</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <Field label={t("reminders.column.name")} htmlFor="rr-name">
                <Input
                  id="rr-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label={t("workflowForms.entityType")}
                  htmlFor="rr-entity"
                >
                  <NativeSelect
                    id="rr-entity"
                    value={form.entityType}
                    placeholder={t("workflowForms.select")}
                    onChange={(v) =>
                      setForm({ ...form, entityType: v, conditionField: "" })
                    }
                    options={entities.map((e) => ({
                      value: e.type,
                      label: typeLabel(e.type),
                    }))}
                  />
                </Field>
                <Field
                  label={t("reminders.column.channel")}
                  htmlFor="rr-channel"
                >
                  <NativeSelect
                    id="rr-channel"
                    value={form.channel}
                    onChange={(v) =>
                      setForm({ ...form, channel: v as Channel })
                    }
                    options={CHANNELS.map((c) => ({
                      value: c,
                      label: t(`reminders.channel.${c}`),
                    }))}
                  />
                </Field>
                <Field
                  label={t("reminders.column.condition")}
                  htmlFor="rr-cond"
                >
                  <NativeSelect
                    id="rr-cond"
                    value={form.conditionType}
                    onChange={(v) =>
                      setForm({ ...form, conditionType: v as ConditionType })
                    }
                    options={CONDITION_TYPES.map((c) => ({
                      value: c,
                      label: t(`reminders.conditionType.${c}`),
                    }))}
                  />
                </Field>
                <Field label={t("reminders.days")} htmlFor="rr-days">
                  <Input
                    id="rr-days"
                    type="number"
                    min={0}
                    max={365}
                    value={form.conditionValue}
                    onChange={(e) =>
                      setForm({ ...form, conditionValue: e.target.value })
                    }
                  />
                </Field>
              </div>
              {form.conditionType !== "no_activity" && (
                <Field label={t("reminders.dateField")} htmlFor="rr-field">
                  <NativeSelect
                    id="rr-field"
                    value={form.conditionField}
                    placeholder={t("workflowForms.select")}
                    disabled={!form.entityType}
                    onChange={(v) => setForm({ ...form, conditionField: v })}
                    options={dateFields(form.entityType).map((f) => ({
                      value: f.name,
                      label: fieldLabel(f.name),
                    }))}
                  />
                </Field>
              )}
              {selectedEntity &&
                !selectedEntity.hasOwner &&
                (form.channel === "in_app" || form.channel === "email") && (
                  <p className="text-xs text-orange-700">
                    {t("reminders.noOwnerHint")}
                  </p>
                )}
              <Field
                label={t("reminders.template")}
                htmlFor="rr-template"
                hint={t("reminders.templateHint")}
              >
                <Textarea
                  id="rr-template"
                  value={form.template}
                  onChange={(e) =>
                    setForm({ ...form, template: e.target.value })
                  }
                />
              </Field>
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
                saving ||
                !form?.name ||
                !form?.entityType ||
                (form?.conditionType !== "no_activity" && !form?.conditionField)
              }
            >
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {tCommon("actions.create")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
