"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `reporting.consolidationPage` now.
// [OP-474] Reads and writes /api/v1/financial-reporting/consolidation-groups:
// groups of the active organisation and its subsidiaries, their entries
// (draft -> posted) and the consolidated totals per reporting period.

import { useCallback, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Loader2,
  Plus,
  RefreshCcw,
  Building2,
  GitMerge,
  Percent,
  Globe,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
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
import {
  CONSOLIDATION_ELIMINATION_TYPES,
  CONSOLIDATION_ENTRY_TYPES,
  CONSOLIDATION_METHODS,
} from "@grc/shared";

type Method = (typeof CONSOLIDATION_METHODS)[number];

interface ConsolidationGroup {
  id: string;
  name: string;
  description: string | null;
  method: Method;
  ownershipPercentage: number;
  currency: string;
  fiscalYearEnd: string;
  entityCount: number;
  status: "active" | "archived";
  createdAt: string;
}

interface GroupDetail extends ConsolidationGroup {
  entities: Array<{ id: string; name: string; entryCount: number }>;
  totals: Array<{
    reportingPeriod: string;
    reported: number;
    adjustments: number;
    eliminations: number;
    consolidated: number;
  }>;
}

interface Entry {
  id: string;
  entityName: string | null;
  reportingPeriod: string;
  entryType: string;
  accountCode: string | null;
  accountName: string | null;
  amount: number | null;
  currency: string;
  amountEur: number | null;
  status: "draft" | "posted";
}

const API = "/api/v1/financial-reporting/consolidation-groups";
const METHODS: readonly Method[] = CONSOLIDATION_METHODS;
const ENTRY_TYPES: readonly string[] = CONSOLIDATION_ENTRY_TYPES;
const ELIMINATION_TYPES: readonly string[] = CONSOLIDATION_ELIMINATION_TYPES;

export default function ConsolidationPage() {
  return (
    <ModuleGate moduleKey="reporting">
      <ConsolidationInner />
    </ModuleGate>
  );
}

function ConsolidationInner() {
  const t = useTranslations("reporting.consolidationPage");
  const sendJson = useSendJson();
  const ta = useTranslations("actions");
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The refresh button is tied to
  // `isFetching`.
  const {
    data: groups = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<ConsolidationGroup[]>({
    queryKey: ["financial-reporting", "consolidation-groups"],
    queryFn: () => fetchAllPages<ConsolidationGroup>(API),
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: ["financial-reporting", "consolidation-groups"],
    });

  const methodLabel = (method: Method) =>
    METHODS.includes(method) ? t(`method.${method}`) : method;

  const methodBadge = (method: Method) => {
    const color: Record<Method, string> = {
      full: "bg-blue-100 text-blue-800 border-blue-300",
      equity: "bg-purple-100 text-purple-800 border-purple-300",
      proportional: "bg-teal-100 text-teal-800 border-teal-300",
      cost: "bg-gray-100 text-gray-700 border-gray-300",
    };
    return (
      <Badge className={color[method] ?? ""} variant="outline">
        {methodLabel(method)}
      </Badge>
    );
  };

  const statusBadge = (status: ConsolidationGroup["status"]) =>
    status === "active" ? (
      <Badge className="bg-green-100 text-green-800 border-green-300">
        {t("status.active")}
      </Badge>
    ) : (
      <Badge className="bg-gray-100 text-gray-600 border-gray-300">
        {t("status.archived")}
      </Badge>
    );

  const groupFields: FormFieldSpec[] = [
    { name: "name", label: t("form.name"), type: "text", required: true },
    { name: "description", label: t("form.description"), type: "textarea" },
    {
      name: "consolidationMethod",
      label: t("form.method"),
      type: "select",
      required: true,
      options: METHODS.map((m) => ({ value: m, label: methodLabel(m) })),
    },
    {
      name: "ownershipPct",
      label: t("form.ownership"),
      type: "number",
      required: true,
    },
    {
      name: "currency",
      label: t("form.currency"),
      type: "text",
      required: true,
    },
    {
      name: "fiscalYearEnd",
      label: t("form.fiscalYearEnd"),
      type: "text",
      required: true,
      hint: t("form.fiscalYearEndHint"),
    },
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
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus size={14} className="mr-1" />
            {t("createGroup")}
          </Button>
        </div>
      </div>

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center h-32">
          <Loader2 size={24} className="animate-spin text-gray-400" />
        </div>
      ) : groups.length === 0 ? (
        <div className="flex items-center justify-center rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 p-12">
          <div className="text-center">
            <GitMerge className="mx-auto h-10 w-10 text-gray-400" />
            <p className="mt-3 text-sm font-medium text-gray-500">
              {t("empty.title")}
            </p>
            <p className="mt-1 text-xs text-gray-400">{t("empty.hint")}</p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {groups.map((group) => (
            <Card key={group.id} className="hover:shadow-sm transition-shadow">
              <CardContent className="p-5">
                <div className="flex items-start justify-between mb-3">
                  <h3 className="text-base font-semibold text-gray-900">
                    {group.name}
                  </h3>
                  {statusBadge(group.status)}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm text-gray-600">
                    <GitMerge size={14} className="text-gray-400" />
                    <span>{t("fields.method")}</span>
                    {methodBadge(group.method)}
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-600">
                    <Percent size={14} className="text-gray-400" />
                    <span>{t("fields.ownership")}</span>
                    <span className="font-medium text-gray-900">
                      {group.ownershipPercentage}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-600">
                    <Globe size={14} className="text-gray-400" />
                    <span>{t("fields.currency")}</span>
                    <span className="font-medium text-gray-900">
                      {group.currency}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-sm text-gray-600">
                    <Building2 size={14} className="text-gray-400" />
                    <span>{t("fields.entities")}</span>
                    <span className="font-medium text-gray-900">
                      {group.entityCount}
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setOpenGroupId(group.id)}
                  >
                    {t("actions.open")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const problem = await sendJson(
                        `${API}/${group.id}`,
                        "PUT",
                        { isActive: group.status !== "active" },
                        t("errors.generic"),
                      );
                      if (problem) toast.error(problem);
                      await invalidate();
                    }}
                  >
                    {group.status === "active"
                      ? t("actions.archive")
                      : t("actions.reactivate")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-red-600"
                    onClick={async () => {
                      if (!window.confirm(t("confirmDelete"))) return;
                      const problem = await sendJson(
                        `${API}/${group.id}`,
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
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <RecordFormDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        title={t("createGroup")}
        description={t("form.scopeHint")}
        fields={groupFields}
        initial={{
          consolidationMethod: "full",
          ownershipPct: "100",
          currency: "EUR",
          fiscalYearEnd: "12-31",
        }}
        submitLabel={ta("create")}
        cancelLabel={ta("cancel")}
        onSubmit={async (v) => {
          const problem = await sendJson(
            API,
            "POST",
            {
              name: v.name,
              description: v.description || null,
              consolidationMethod: v.consolidationMethod,
              ownershipPct: Number(v.ownershipPct),
              currency: (v.currency ?? "").toUpperCase(),
              fiscalYearEnd: v.fiscalYearEnd,
            },
            t("errors.generic"),
          );
          if (!problem) await invalidate();
          return problem;
        }}
      />

      {openGroupId && (
        <GroupDetailDialog
          groupId={openGroupId}
          onClose={() => {
            setOpenGroupId(null);
            void invalidate();
          }}
        />
      )}
    </div>
  );
}

function GroupDetailDialog({
  groupId,
  onClose,
}: {
  groupId: string;
  onClose: () => void;
}) {
  const t = useTranslations("reporting.consolidationPage");
  const sendJson = useSendJson();
  const ta = useTranslations("actions");
  const { formatCurrency } = useDateFormat();
  const queryClient = useQueryClient();
  const [entryOpen, setEntryOpen] = useState(false);
  const key = ["financial-reporting", "consolidation-groups", groupId];

  const { data, isPending } = useQuery<{
    group: GroupDetail;
    entries: Entry[];
  }>({
    queryKey: key,
    queryFn: async () => {
      const [g, e] = await Promise.all([
        fetchJson<{ data: GroupDetail }>(`${API}/${groupId}`),
        fetchJson<{ data: Entry[] }>(`${API}/${groupId}/entries`),
      ]);
      return { group: g.data, entries: e.data };
    },
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });

  const entryFields: FormFieldSpec[] = [
    {
      name: "entityId",
      label: t("entry.entity"),
      type: "select",
      required: true,
      options: (data?.group.entities ?? []).map((o) => ({
        value: o.id,
        label: o.name,
      })),
    },
    {
      name: "reportingPeriod",
      label: t("entry.period"),
      type: "text",
      required: true,
      hint: t("entry.periodHint"),
    },
    {
      name: "entryType",
      label: t("entry.type"),
      type: "select",
      required: true,
      options: ENTRY_TYPES.map((v) => ({
        value: v,
        label: t(`entryType.${v}`),
      })),
    },
    {
      name: "eliminationType",
      label: t("entry.eliminationType"),
      type: "select",
      options: ELIMINATION_TYPES.map((v) => ({
        value: v,
        label: t(`eliminationType.${v}`),
      })),
      visible: (v) => v.entryType === "eliminated",
    },
    { name: "accountCode", label: t("entry.accountCode"), type: "text" },
    { name: "accountName", label: t("entry.accountName"), type: "text" },
    {
      name: "amount",
      label: t("entry.amount"),
      type: "number",
      required: true,
    },
    { name: "currency", label: t("entry.currency"), type: "text" },
    {
      name: "fxRate",
      label: t("entry.fxRate"),
      type: "number",
      hint: t("entry.fxRateHint"),
      visible: (v) => !!v.currency && v.currency.toUpperCase() !== "EUR",
    },
    { name: "notes", label: t("entry.notes"), type: "textarea" },
  ];

  const g = data?.group;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{g?.name ?? t("title")}</DialogTitle>
        </DialogHeader>
        {isPending || !g ? (
          <div className="flex justify-center py-8">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        ) : (
          <div className="space-y-6">
            <section>
              <h3 className="mb-2 text-sm font-semibold">
                {t("detail.entities")}
              </h3>
              <ul className="grid gap-1 text-sm sm:grid-cols-2">
                {g.entities.map((o) => (
                  <li key={o.id} className="flex justify-between">
                    <span>{o.name}</span>
                    <span className="text-gray-500">
                      {t("detail.entryCount", { count: o.entryCount })}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-semibold">
                {t("detail.totals")}
              </h3>
              {g.totals.length === 0 ? (
                <p className="text-sm text-gray-500">{t("detail.noTotals")}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500">
                      <th className="py-1">{t("entry.period")}</th>
                      <th className="py-1 text-right">
                        {t("detail.reported")}
                      </th>
                      <th className="py-1 text-right">
                        {t("detail.adjustments")}
                      </th>
                      <th className="py-1 text-right">
                        {t("detail.eliminations")}
                      </th>
                      <th className="py-1 text-right">
                        {t("detail.consolidated")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.totals.map((p) => (
                      <tr key={p.reportingPeriod}>
                        <td className="py-1">{p.reportingPeriod}</td>
                        <td className="py-1 text-right">
                          {formatCurrency(p.reported, "EUR")}
                        </td>
                        <td className="py-1 text-right">
                          {formatCurrency(p.adjustments, "EUR")}
                        </td>
                        <td className="py-1 text-right">
                          {formatCurrency(p.eliminations, "EUR")}
                        </td>
                        <td className="py-1 text-right font-semibold">
                          {formatCurrency(p.consolidated, "EUR")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold">{t("detail.entries")}</h3>
                {g.status === "active" && (
                  <Button size="sm" onClick={() => setEntryOpen(true)}>
                    <Plus size={14} className="mr-1" />
                    {t("actions.addEntry")}
                  </Button>
                )}
              </div>
              {data.entries.length === 0 ? (
                <p className="text-sm text-gray-500">{t("detail.noEntries")}</p>
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-gray-500">
                      <th className="py-1">{t("entry.entity")}</th>
                      <th className="py-1">{t("entry.period")}</th>
                      <th className="py-1">{t("entry.type")}</th>
                      <th className="py-1">{t("entry.accountName")}</th>
                      <th className="py-1 text-right">{t("entry.amount")}</th>
                      <th className="py-1">{t("entry.status")}</th>
                      <th className="py-1" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.entries.map((e) => (
                      <tr key={e.id}>
                        <td className="py-1">{e.entityName ?? "-"}</td>
                        <td className="py-1">{e.reportingPeriod}</td>
                        <td className="py-1">
                          {ENTRY_TYPES.includes(e.entryType)
                            ? t(`entryType.${e.entryType}`)
                            : e.entryType}
                        </td>
                        <td className="py-1">
                          {[e.accountCode, e.accountName]
                            .filter(Boolean)
                            .join(" ") || "-"}
                        </td>
                        <td className="py-1 text-right">
                          {e.amount === null
                            ? "-"
                            : formatCurrency(e.amount, e.currency)}
                        </td>
                        <td className="py-1">
                          <Badge variant="outline">
                            {t(`entryStatus.${e.status}`)}
                          </Badge>
                        </td>
                        <td className="py-1 text-right">
                          {e.status === "draft" && (
                            <div className="flex justify-end gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={async () => {
                                  const problem = await sendJson(
                                    `${API}/${groupId}/entries/${e.id}`,
                                    "PATCH",
                                    { status: "posted" },
                                    t("errors.generic"),
                                  );
                                  if (problem) toast.error(problem);
                                  await refresh();
                                }}
                              >
                                {t("actions.post")}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-red-600"
                                onClick={async () => {
                                  const problem = await sendJson(
                                    `${API}/${groupId}/entries/${e.id}`,
                                    "DELETE",
                                    undefined,
                                    t("errors.generic"),
                                  );
                                  if (problem) toast.error(problem);
                                  await refresh();
                                }}
                              >
                                {ta("delete")}
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
        )}

        <RecordFormDialog
          open={entryOpen}
          onOpenChange={setEntryOpen}
          title={t("actions.addEntry")}
          fields={entryFields}
          initial={{ entryType: "reported", currency: g?.currency ?? "EUR" }}
          submitLabel={ta("create")}
          cancelLabel={ta("cancel")}
          onSubmit={async (v) => {
            const currency = (v.currency || "EUR").toUpperCase();
            const problem = await sendJson(
              `${API}/${groupId}/entries`,
              "POST",
              {
                entityId: v.entityId,
                reportingPeriod: v.reportingPeriod,
                entryType: v.entryType,
                ...(v.entryType === "eliminated" && v.eliminationType
                  ? { eliminationType: v.eliminationType }
                  : {}),
                ...(v.accountCode ? { accountCode: v.accountCode } : {}),
                ...(v.accountName ? { accountName: v.accountName } : {}),
                amount: Number(v.amount),
                currency,
                ...(currency !== "EUR" && v.fxRate
                  ? { fxRate: Number(v.fxRate) }
                  : {}),
                ...(v.notes ? { notes: v.notes } : {}),
              },
              t("errors.generic"),
            );
            if (!problem) await refresh();
            return problem;
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
