"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  RefreshCcw,
  Link2,
  ArrowRightLeft,
  Layers,
  Clock,
  Unlink,
  ShieldCheck,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { DATA_LINK_CHECK_CODES } from "@grc/shared";
import { useDateFormat } from "@/lib/format-date";
import { fetchAllPages, fetchJson } from "@/lib/api-client";
import {
  sendJson,
  useWorkflowEntities,
} from "@/components/admin-workflows/api";
import {
  EntityPicker,
  Field,
  FormError,
  NativeSelect,
  useEntityTypeLabel,
  useWorkflowFieldLabel,
  type EntityRef,
} from "@/components/admin-workflows/form-controls";
import { useApiErrorMessage } from "@/lib/api-error-message";

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] Wave 6b. Hard-wired German, here
 * additionally written with HTML entities (`Verkn&uuml;pfung`) — a
 * spelling that no translation loop and no tool finds.
 *
 * [OP-470] Links can now be created between a field of one record and a
 * field of another, checked (both records exist, mirrored values agree),
 * switched off and deleted. "Last synchronisation" is the time of the most
 * recent check.
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface DataLinkStats {
  activeLinks: number;
  bidirectional: number;
  modulesLinked: number;
  lastSync: string | null;
}

interface DataLink {
  id: string;
  sourceType: string;
  sourceName: string | null;
  sourceField: string;
  targetType: string;
  targetName: string | null;
  targetField: string;
  linkType: "reference" | "aggregate" | "mirror";
  bidirectional: boolean;
  isActive: boolean;
  status: "active" | "inactive" | "error";
  lastCheckedAt: string | null;
  lastCheckMessage: string | null;
  updatedAt: string;
}

interface LinkForm {
  source: EntityRef;
  sourceField: string;
  target: EntityRef;
  targetField: string;
  linkType: DataLink["linkType"];
  bidirectional: boolean;
}

const LINK_TYPES = ["reference", "aggregate", "mirror"] as const;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const statusColors: Record<string, string> = {
  active: "bg-green-100 text-green-800",
  inactive: "bg-gray-100 text-gray-800",
  error: "bg-red-100 text-red-800",
};

const linkTypeColors: Record<string, string> = {
  reference: "bg-blue-100 text-blue-800",
  aggregate: "bg-purple-100 text-purple-800",
  mirror: "bg-indigo-100 text-indigo-800",
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function DataLinksPage() {
  const apiErrorMessage = useApiErrorMessage();
  const t = useTranslations("admin");
  const tCommon = useTranslations("common");
  const { formatDate } = useDateFormat();
  const typeLabel = useEntityTypeLabel();
  const fieldLabel = useWorkflowFieldLabel();
  // [OP-478] Stored as a code; rows checked before carry an English text.
  const checkMessage = (code: string) =>
    (DATA_LINK_CHECK_CODES as readonly string[]).includes(code)
      ? t(`dataLinks.checkResult.${code}`)
      : code;
  const { data: entities = [] } = useWorkflowEntities();
  const [form, setForm] = useState<LinkForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query`.
  const {
    data,
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<{ links: DataLink[]; stats: DataLinkStats | null }>({
    queryKey: ["data-links", "list"],
    queryFn: async () => {
      // The KPIs come with every page; one row is enough to read them.
      const [links, first] = await Promise.all([
        fetchAllPages<DataLink>("/api/v1/data-links"),
        fetchJson<{ stats?: DataLinkStats }>("/api/v1/data-links?limit=1"),
      ]);
      return { links, stats: first.stats ?? null };
    },
  });
  const links = data?.links ?? [];
  const stats = data?.stats ?? null;

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const fieldsOf = (type: string) =>
    entities.find((e) => e.type === type)?.fields ?? [];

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

  const save = async () => {
    if (!form) return;
    setBusy(true);
    setFormError(null);
    const result = await sendJson("/api/v1/data-links", "POST", {
      sourceType: form.source.entityType,
      sourceId: form.source.entityId,
      sourceField: form.sourceField,
      targetType: form.target.entityType,
      targetId: form.target.entityId,
      targetField: form.targetField,
      linkType: form.linkType,
      isBidirectional: form.bidirectional,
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
            {t("dataLinks.title")}
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {t("dataLinks.description")}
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
            disabled={busy || links.length === 0}
            onClick={() =>
              void rowAction(sendJson("/api/v1/data-links/check", "POST"))
            }
          >
            <ShieldCheck className="h-4 w-4 mr-2" />
            {t("dataLinks.checkAll")}
          </Button>
          <Button
            onClick={() => {
              setFormError(null);
              setForm({
                source: { entityType: "", entityId: "" },
                sourceField: "",
                target: { entityType: "", entityId: "" },
                targetField: "",
                linkType: "reference",
                bidirectional: false,
              });
            }}
          >
            <Plus className="mr-2 h-4 w-4" />
            {t("dataLinks.create")}
          </Button>
        </div>
      </div>

      <FormError message={actionError} />

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <Link2 className="h-8 w-8 text-blue-500" />
              <div>
                <p className="text-2xl font-bold">{stats?.activeLinks ?? 0}</p>
                <p className="text-xs text-gray-500">
                  {t("dataLinks.kpi.activeLinks")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <ArrowRightLeft className="h-8 w-8 text-green-500" />
              <div>
                <p className="text-2xl font-bold">
                  {stats?.bidirectional ?? 0}
                </p>
                <p className="text-xs text-gray-500">
                  {t("dataLinks.bidirectional")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <Layers className="h-8 w-8 text-purple-500" />
              <div>
                <p className="text-2xl font-bold">
                  {stats?.modulesLinked ?? 0}
                </p>
                <p className="text-xs text-gray-500">
                  {t("dataLinks.kpi.modulesLinked")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-center gap-3">
              <Clock className="h-8 w-8 text-orange-500" />
              <div>
                <p className="text-2xl font-bold">
                  {stats?.lastSync ? formatDate(stats.lastSync) : "—"}
                </p>
                <p className="text-xs text-gray-500">
                  {t("dataLinks.kpi.lastSync")}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Links Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("dataLinks.tableTitle", { count: links.length })}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {links.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-sm text-gray-400">
              <Unlink className="mb-3 h-10 w-10" />
              <p className="font-medium text-gray-500">
                {t("dataLinks.empty")}
              </p>
              <p className="mt-1 text-gray-400">{t("dataLinks.emptyHint")}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead>
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("dataLinks.column.source")}
                    </th>
                    <th className="px-4 py-3 text-center text-xs font-medium uppercase text-gray-500">
                      &nbsp;
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("dataLinks.column.target")}
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase text-gray-500">
                      {t("dataLinks.column.type")}
                    </th>
                    <th className="px-4 py-3 text-center text-xs font-medium uppercase text-gray-500">
                      {t("dataLinks.column.direction")}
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
                  {links.map((link) => (
                    <tr key={link.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="text-sm font-medium text-gray-900">
                          {typeLabel(link.sourceType)}
                          {link.sourceName && (
                            <span className="font-normal text-gray-600">
                              {" "}
                              · {link.sourceName}
                            </span>
                          )}
                        </div>
                        <code className="text-xs font-mono text-gray-500">
                          {fieldLabel(link.sourceField)}
                        </code>
                      </td>
                      <td className="px-4 py-3 text-center text-gray-400">
                        &rarr;
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-sm font-medium text-gray-900">
                          {typeLabel(link.targetType)}
                          {link.targetName && (
                            <span className="font-normal text-gray-600">
                              {" "}
                              · {link.targetName}
                            </span>
                          )}
                        </div>
                        <code className="text-xs font-mono text-gray-500">
                          {fieldLabel(link.targetField)}
                        </code>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          className={`text-xs ${linkTypeColors[link.linkType] ?? ""}`}
                        >
                          {LINK_TYPES.includes(link.linkType)
                            ? t(`dataLinks.linkType.${link.linkType}`)
                            : link.linkType}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-center">
                        {link.bidirectional ? (
                          <Badge className="bg-indigo-100 text-indigo-800 text-xs">
                            <ArrowRightLeft className="mr-1 h-3 w-3" />
                            {t("dataLinks.bidirectional")}
                          </Badge>
                        ) : (
                          <span className="text-xs text-gray-400">
                            {t("dataLinks.unidirectional")}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Badge
                          className={
                            statusColors[link.status] ??
                            "bg-gray-100 text-gray-800"
                          }
                          title={
                            link.lastCheckMessage
                              ? checkMessage(link.lastCheckMessage)
                              : undefined
                          }
                        >
                          {t(`dataLinks.status.${link.status}`)}
                        </Badge>
                        {link.lastCheckMessage && (
                          <p className="mt-1 text-xs text-red-600">
                            {checkMessage(link.lastCheckMessage)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <Switch
                          checked={link.isActive}
                          aria-label={t("workflowForms.activeToggle")}
                          onCheckedChange={() =>
                            void rowAction(
                              sendJson(
                                `/api/v1/data-links/${link.id}`,
                                "PATCH",
                                {
                                  isActive: !link.isActive,
                                },
                              ),
                            )
                          }
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t("dataLinks.check")}
                          disabled={busy}
                          onClick={() =>
                            void rowAction(
                              sendJson(
                                `/api/v1/data-links/${link.id}/check`,
                                "POST",
                              ),
                            )
                          }
                        >
                          <ShieldCheck className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={tCommon("actions.delete")}
                          onClick={() => {
                            if (!confirm(t("dataLinks.confirmDelete"))) return;
                            void rowAction(
                              sendJson(
                                `/api/v1/data-links/${link.id}`,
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
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("dataLinks.create")}</DialogTitle>
            <DialogDescription>{t("dataLinks.createHint")}</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <p className="text-sm font-medium">
                {t("dataLinks.column.source")}
              </p>
              <EntityPicker
                value={form.source}
                onChange={(source) =>
                  setForm((f) =>
                    f
                      ? {
                          ...f,
                          source,
                          sourceField:
                            source.entityType === f.source.entityType
                              ? f.sourceField
                              : "",
                        }
                      : f,
                  )
                }
              />
              <Field
                label={t("dataQuality.column.field")}
                htmlFor="dl-source-field"
              >
                <NativeSelect
                  id="dl-source-field"
                  value={form.sourceField}
                  placeholder={t("workflowForms.select")}
                  disabled={!form.source.entityType}
                  onChange={(v) => setForm({ ...form, sourceField: v })}
                  options={fieldsOf(form.source.entityType).map((f) => ({
                    value: f.name,
                    label: fieldLabel(f.name),
                  }))}
                />
              </Field>
              <p className="text-sm font-medium">
                {t("dataLinks.column.target")}
              </p>
              <EntityPicker
                value={form.target}
                onChange={(target) =>
                  setForm((f) =>
                    f
                      ? {
                          ...f,
                          target,
                          targetField:
                            target.entityType === f.target.entityType
                              ? f.targetField
                              : "",
                        }
                      : f,
                  )
                }
              />
              <Field
                label={t("dataQuality.column.field")}
                htmlFor="dl-target-field"
              >
                <NativeSelect
                  id="dl-target-field"
                  value={form.targetField}
                  placeholder={t("workflowForms.select")}
                  disabled={!form.target.entityType}
                  onChange={(v) => setForm({ ...form, targetField: v })}
                  options={fieldsOf(form.target.entityType).map((f) => ({
                    value: f.name,
                    label: fieldLabel(f.name),
                  }))}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t("dataLinks.column.type")} htmlFor="dl-type">
                  <NativeSelect
                    id="dl-type"
                    value={form.linkType}
                    onChange={(v) =>
                      setForm({ ...form, linkType: v as LinkForm["linkType"] })
                    }
                    options={LINK_TYPES.map((lt) => ({
                      value: lt,
                      label: t(`dataLinks.linkType.${lt}`),
                    }))}
                  />
                </Field>
                <label
                  htmlFor="dl-bidi"
                  className="flex items-center gap-2 self-end pb-2 text-sm"
                >
                  <input
                    id="dl-bidi"
                    type="checkbox"
                    checked={form.bidirectional}
                    onChange={(e) =>
                      setForm({ ...form, bidirectional: e.target.checked })
                    }
                  />
                  {t("dataLinks.bidirectional")}
                </label>
              </div>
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
                busy ||
                !form?.source.entityId ||
                !form?.target.entityId ||
                !form?.sourceField ||
                !form?.targetField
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
