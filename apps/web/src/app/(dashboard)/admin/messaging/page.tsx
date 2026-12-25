"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  RefreshCcw,
  MessageSquare,
  Hash,
  Webhook,
  Unplug,
  AlertCircle,
  Send,
  Pencil,
  Trash2,
} from "lucide-react";
import { MESSAGING_EVENT_TYPES } from "@grc/shared";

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
import { sendJson } from "@/components/admin-workflows/api";
import {
  Field,
  FormError,
  NativeSelect,
} from "@/components/admin-workflows/form-controls";
import { useApiErrorMessage } from "@/lib/api-error-message";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] Wave 6b. Hard-wired German.
 * The provider names (Slack, Microsoft Teams, Webhook) are proper names and
 * stay the same in both catalogues — they are there nonetheless, so that the
 * table carries only keys.
 *
 * [OP-470] Integrations can now be added, edited, tested (one real request
 * to the configured URL), switched on and off and deleted. The webhook URL
 * is write-only: the server stores it sealed and shows only a mask.
 */

// ── Types ─────────────────────────────────────────────────────

type Provider = "slack" | "teams" | "webhook";

interface MessagingIntegration {
  id: string;
  provider: Provider;
  name: string;
  channel: string;
  webhookUrlMasked: string | null;
  eventTypes: string[];
  lastSentAt: string | null;
  errorCount: number;
  isActive: boolean;
  createdAt: string;
}

interface IntegrationForm {
  id: string | null;
  provider: Provider;
  name: string;
  webhookUrl: string;
  channel: string;
  eventTypes: string[];
}

interface TestResult {
  id: string;
  success: boolean;
  statusCode: number | null;
  responseTimeMs: number;
  error: string | null;
}

// ── Helpers ───────────────────────────────────────────────────

const PROVIDER_CONFIG: Record<
  string,
  { key: string; icon: typeof MessageSquare; className: string }
> = {
  slack: {
    key: "slack",
    icon: Hash,
    className: "bg-purple-100 text-purple-800 border-purple-200",
  },
  teams: {
    key: "teams",
    icon: MessageSquare,
    className: "bg-blue-100 text-blue-800 border-blue-200",
  },
  webhook: {
    key: "webhook",
    icon: Webhook,
    className: "bg-gray-100 text-gray-800 border-gray-200",
  },
};

/** Catalogue key of an event type (no dots in next-intl keys). */
function eventKey(event: string): string {
  return event.replace(/\./g, "_");
}

// ── Component ─────────────────────────────────────────────────

export default function MessagingIntegrationsPage() {
  const apiErrorMessage = useApiErrorMessage();
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const { formatDateTime: formatDate } = useDateFormat();
  const [form, setForm] = useState<IntegrationForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query`.
  const {
    data: integrations = [],
    isPending: loading,
    isError: error,
    isFetching,
    refetch,
  } = useQuery<MessagingIntegration[]>({
    queryKey: ["messaging", "integrations"],
    queryFn: () =>
      fetchAllPages<MessagingIntegration>("/api/v1/messaging/integrations"),
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const eventLabel = (event: string) =>
    t.has(`messaging.event.${eventKey(event)}`)
      ? t(`messaging.event.${eventKey(event)}`)
      : event;

  const save = async () => {
    if (!form) return;
    setSaving(true);
    setFormError(null);
    const result = form.id
      ? await sendJson(`/api/v1/messaging/integrations/${form.id}`, "PATCH", {
          name: form.name,
          channel: form.channel || null,
          eventTypes: form.eventTypes,
          ...(form.webhookUrl ? { webhookUrl: form.webhookUrl } : {}),
        })
      : await sendJson("/api/v1/messaging/integrations", "POST", {
          provider: form.provider,
          name: form.name,
          webhookUrl: form.webhookUrl,
          ...(form.channel ? { channel: form.channel } : {}),
          eventTypes: form.eventTypes,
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

  const test = async (integration: MessagingIntegration) => {
    setTestingId(integration.id);
    setTestResult(null);
    setActionError(null);
    const result = await sendJson<Omit<TestResult, "id">>(
      `/api/v1/messaging/integrations/${integration.id}/test`,
      "POST",
    );
    setTestingId(null);
    if (result.ok && result.data) {
      setTestResult({ id: integration.id, ...result.data });
    } else {
      setActionError(
        apiErrorMessage(result.error, t("workflowForms.actionFailed")),
      );
    }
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
            {t("messaging.title")}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {t("messaging.description")}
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
                id: null,
                provider: "slack",
                name: "",
                webhookUrl: "",
                channel: "",
                eventTypes: [...MESSAGING_EVENT_TYPES],
              });
            }}
          >
            <Plus size={16} className="mr-1" />
            {t("messaging.add")}
          </Button>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {t("messaging.loadError")}
        </div>
      )}
      <FormError message={actionError} />

      {/* Empty State */}
      {integrations.length === 0 && !error ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <Unplug size={48} className="text-gray-500 mb-4" />
            <p className="text-sm font-medium text-gray-500">
              {t("messaging.empty")}
            </p>
            <p className="text-xs text-gray-400 mt-1">
              {t("messaging.emptyHint")}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {integrations.map((integration) => {
            const providerCfg =
              PROVIDER_CONFIG[integration.provider] ?? PROVIDER_CONFIG.webhook;
            const ProviderIcon = providerCfg.icon;
            const result =
              testResult?.id === integration.id ? testResult : null;

            return (
              <Card key={integration.id} className="relative">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div
                        className={`rounded-md p-2 ${providerCfg.className}`}
                      >
                        <ProviderIcon size={18} />
                      </div>
                      <div>
                        <CardTitle className="text-base">
                          {integration.name}
                        </CardTitle>
                        <CardDescription>
                          {t(`messaging.provider.${providerCfg.key}`)}
                        </CardDescription>
                      </div>
                    </div>
                    {integration.isActive ? (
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
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {/* Webhook (masked) */}
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="text-gray-500">
                      {t("messaging.webhookUrl")}
                    </span>
                    <code className="truncate font-mono text-xs text-gray-700">
                      {integration.webhookUrlMasked ?? "—"}
                    </code>
                  </div>

                  {/* Channel */}
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-gray-500">
                      {t("reminders.column.channel")}
                    </span>
                    <span className="font-medium text-gray-900">
                      {integration.channel || "—"}
                    </span>
                  </div>

                  {/* Event Types */}
                  <div>
                    <span className="text-sm text-gray-500 block mb-1">
                      {t("messaging.eventTypes")}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {integration.eventTypes.map((evt) => (
                        <Badge
                          key={evt}
                          variant="secondary"
                          className="text-xs"
                        >
                          {eventLabel(evt)}
                        </Badge>
                      ))}
                      {integration.eventTypes.length === 0 && (
                        <span className="text-xs text-gray-400">
                          {t("messaging.noEvents")}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Last Sent */}
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-gray-500">
                      {t("messaging.lastSent")}
                    </span>
                    <span className="text-gray-600">
                      {formatDate(integration.lastSentAt)}
                    </span>
                  </div>

                  {/* Error Count */}
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-gray-500">
                      {t("messaging.errorCount")}
                    </span>
                    <span
                      className={`font-medium ${
                        integration.errorCount > 0
                          ? "text-red-600"
                          : "text-gray-600"
                      }`}
                    >
                      {integration.errorCount > 0 && (
                        <AlertCircle
                          size={14}
                          className="inline mr-1 text-red-500"
                        />
                      )}
                      {integration.errorCount}
                    </span>
                  </div>

                  {result && (
                    <p
                      role="status"
                      className={`rounded-md p-2 text-xs ${
                        result.success
                          ? "bg-green-50 text-green-800"
                          : "bg-red-50 text-red-700"
                      }`}
                    >
                      {result.success
                        ? t("messaging.testOk", {
                            status: result.statusCode ?? 0,
                            ms: result.responseTimeMs,
                          })
                        : t("messaging.testFailed", {
                            reason: result.error ?? "",
                          })}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-1 border-t pt-2">
                    <Switch
                      checked={integration.isActive}
                      aria-label={t("workflowForms.activeToggle")}
                      onCheckedChange={() =>
                        void rowAction(
                          sendJson(
                            `/api/v1/messaging/integrations/${integration.id}`,
                            "PATCH",
                            { isActive: !integration.isActive },
                          ),
                        )
                      }
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={t("messaging.test")}
                      disabled={testingId === integration.id}
                      onClick={() => void test(integration)}
                    >
                      {testingId === integration.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Send className="h-4 w-4" />
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={tCommon("actions.edit")}
                      onClick={() => {
                        setFormError(null);
                        setForm({
                          id: integration.id,
                          provider: integration.provider,
                          name: integration.name,
                          webhookUrl: "",
                          channel: integration.channel,
                          eventTypes: [...integration.eventTypes],
                        });
                      }}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={tCommon("actions.delete")}
                      onClick={() => {
                        if (
                          !confirm(
                            t("messaging.confirmDelete", {
                              name: integration.name,
                            }),
                          )
                        )
                          return;
                        void rowAction(
                          sendJson(
                            `/api/v1/messaging/integrations/${integration.id}`,
                            "DELETE",
                          ),
                        );
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={form !== null}
        onOpenChange={(open) => !open && setForm(null)}
      >
        <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {form?.id ? t("messaging.edit") : t("messaging.add")}
            </DialogTitle>
            <DialogDescription>{t("messaging.formHint")}</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <Field label={t("messaging.providerLabel")} htmlFor="mi-provider">
                <NativeSelect
                  id="mi-provider"
                  value={form.provider}
                  disabled={!!form.id}
                  onChange={(v) =>
                    setForm({ ...form, provider: v as Provider })
                  }
                  options={(["slack", "teams", "webhook"] as const).map(
                    (p) => ({
                      value: p,
                      label: t(`messaging.provider.${p}`),
                    }),
                  )}
                />
              </Field>
              <Field label={t("workflowForms.name")} htmlFor="mi-name">
                <Input
                  id="mi-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </Field>
              <Field
                label={t("messaging.webhookUrl")}
                htmlFor="mi-url"
                hint={
                  form.id
                    ? t("messaging.webhookUrlKeep")
                    : t("messaging.webhookUrlHint")
                }
              >
                <Input
                  id="mi-url"
                  type="password"
                  autoComplete="off"
                  value={form.webhookUrl}
                  onChange={(e) =>
                    setForm({ ...form, webhookUrl: e.target.value })
                  }
                />
              </Field>
              <Field label={t("reminders.column.channel")} htmlFor="mi-channel">
                <Input
                  id="mi-channel"
                  value={form.channel}
                  onChange={(e) =>
                    setForm({ ...form, channel: e.target.value })
                  }
                />
              </Field>
              <fieldset className="space-y-1">
                <legend className="text-sm font-medium">
                  {t("messaging.eventTypes")}
                </legend>
                {MESSAGING_EVENT_TYPES.map((evt) => (
                  <label
                    key={evt}
                    htmlFor={`mi-evt-${eventKey(evt)}`}
                    className="flex items-center gap-2 text-sm"
                  >
                    <input
                      id={`mi-evt-${eventKey(evt)}`}
                      type="checkbox"
                      checked={form.eventTypes.includes(evt)}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          eventTypes: e.target.checked
                            ? [...form.eventTypes, evt]
                            : form.eventTypes.filter((x) => x !== evt),
                        })
                      }
                    />
                    {eventLabel(evt)}
                  </label>
                ))}
              </fieldset>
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
                saving || !form?.name || (!form?.id && !form?.webhookUrl)
              }
            >
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {tCommon("actions.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
