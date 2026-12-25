"use client";

// [OP-520] Executive summaries (board reports). The overview's board-report
// card linked here, and the page did not exist. A summary is written as a
// draft, finalised, and later archived; only a draft is edited. The PDF
// export is the one the overview offers for the latest summary.
//
// [OP-521] The server enforces that rule now (rqSummaryNextStatuses in
// @grc/shared, 409 from PATCH); the status buttons are derived from the
// same table, so the page offers exactly the changes the route accepts.

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Loader2, Plus, Trash2 } from "lucide-react";
import { rqSummaryNextStatuses, rqSummaryStatusValues } from "@grc/shared";

import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ErrorRetry } from "@/components/ui/error-retry";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  RQ_SELECT_CLASS,
  RqPageHeader,
  RqPager,
  useRqConfig,
  type RqListResponse,
} from "@/components/risk-quantification/rq-shared";
import { fetchJson, apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// Mirrors withAuth("admin", "risk_manager") on POST /executive-summaries,
// PATCH /executive-summaries/[id] and POST /export.
const EDIT_ROLES = ["admin", "risk_manager"] as const;

const PAGE_SIZE = 20;
// createRiskExecutiveSummarySchema caps both lists at 20.
const MAX_ITEMS = 20;
const TRENDS = ["up", "down", "stable"] as const;
const PRIORITIES = ["critical", "high", "medium", "low"] as const;

const QUERY_KEY = ["risk-quantification", "executive-summaries"] as const;

interface TopRisk {
  riskId: string;
  title: string;
  exposure: number;
  trend: string;
}

interface Recommendation {
  title: string;
  description: string;
  priority: string;
}

interface SummaryRow {
  id: string;
  title: string;
  periodLabel: string | null;
  status: string;
  executiveSummary: string | null;
  topRisks: TopRisk[] | null;
  keyMetrics: Record<string, unknown> | null;
  recommendations: Recommendation[] | null;
  createdAt: string;
  updatedAt: string;
}

interface RiskOption {
  id: string;
  title: string;
}

const STATUS_VARIANT: Record<string, "default" | "secondary" | "outline"> = {
  final: "default",
  archived: "outline",
};

export default function ExecutiveSummariesPage() {
  return (
    <ModuleGate moduleKey="erm">
      <ExecutiveSummariesInner />
    </ModuleGate>
  );
}

function ExecutiveSummariesInner() {
  const t = useTranslations("riskQuantification");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate, formatNumber } = useDateFormat();
  const canEdit = useHasOrgRole(EDIT_ROLES);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // `null`: closed; "new": create; a row: edit that draft.
  const [form, setForm] = useState<SummaryRow | "new" | null>(null);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: [...QUERY_KEY, page, status],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
      });
      if (status) params.set("status", status);
      return fetchJson<RqListResponse<SummaryRow>>(
        `/api/v1/risk-quantification/executive-summaries?${params}`,
      );
    },
  });
  const rows = data?.data ?? [];
  const selected = rows.find((r) => r.id === selectedId) ?? null;

  return (
    <div className="space-y-6">
      <RqPageHeader
        title={t("summaries.title")}
        description={t("summaries.description")}
        actions={
          canEdit ? (
            <Button onClick={() => setForm("new")}>
              <Plus className="mr-2 h-4 w-4" />
              {t("summaries.create")}
            </Button>
          ) : null
        }
      />

      <label className="flex items-center gap-2 text-sm">
        {t("summaries.filterStatus")}
        <select
          className={RQ_SELECT_CLASS}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{t("summaries.allStatuses")}</option>
          {rqSummaryStatusValues.map((s) => (
            <option key={s} value={s}>
              {enumLabel(t, "summaries.statusValue", s)}
            </option>
          ))}
        </select>
      </label>

      {isPending ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : isError ? (
        <ErrorRetry
          className=""
          message={apiErrorMessage(error, t("loadFailed"))}
          onRetry={() => void refetch()}
        />
      ) : rows.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {t("summaries.empty")}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="px-3 py-2 font-medium">
                    {t("boardExport.title")}
                  </th>
                  <th className="px-3 py-2 font-medium">
                    {t("boardExport.period")}
                  </th>
                  <th className="px-3 py-2 font-medium">
                    {t("boardExport.status")}
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    {t("boardExport.topRisks")}
                  </th>
                  <th className="px-3 py-2 font-medium">
                    {t("summaries.updated")}
                  </th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="px-3 py-2 font-medium">{row.title}</td>
                    <td className="px-3 py-2">{row.periodLabel || "—"}</td>
                    <td className="px-3 py-2">
                      <Badge
                        variant={STATUS_VARIANT[row.status] ?? "secondary"}
                      >
                        {enumLabel(t, "summaries.statusValue", row.status)}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatNumber(row.topRisks?.length ?? 0)}
                    </td>
                    <td className="px-3 py-2">{formatDate(row.updatedAt)}</td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedId(row.id)}
                      >
                        {t("details")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      <RqPager
        page={page}
        totalPages={data?.pagination?.totalPages ?? 1}
        onPage={setPage}
      />

      <SummaryDetailDialog
        row={selected}
        canEdit={canEdit}
        onClose={() => setSelectedId(null)}
        onEdit={(row) => {
          setSelectedId(null);
          setForm(row);
        }}
      />
      {canEdit && (
        <SummaryFormDialog target={form} onClose={() => setForm(null)} />
      )}
    </div>
  );
}

function SummaryDetailDialog({
  row,
  canEdit,
  onClose,
  onEdit,
}: {
  row: SummaryRow | null;
  canEdit: boolean;
  onClose: () => void;
  onEdit: (row: SummaryRow) => void;
}) {
  const tDetail = useTranslations("riskQuantification");
  const locale = useLocale();
  const apiErrorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const { formatCurrency, formatDateTime } = useDateFormat();
  const { currency } = useRqConfig();
  const [busy, setBusy] = useState<"status" | "export" | null>(null);

  const setStatus = async (next: string) => {
    if (!row) return;
    setBusy("status");
    try {
      const res = await fetch(
        `/api/v1/risk-quantification/executive-summaries/${row.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: next }),
        },
      );
      if (!res.ok) {
        toast.error(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            tDetail("summaries.statusFailed"),
          ),
        );
        return;
      }
      toast.success(tDetail("summaries.statusChanged"));
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
    } finally {
      setBusy(null);
    }
  };

  const exportPdf = async () => {
    if (!row) return;
    setBusy("export");
    try {
      const res = await fetch("/api/v1/risk-quantification/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summaryId: row.id,
          format: "pdf",
          language: locale === "en" ? "en" : "de",
        }),
      });
      if (!res.ok) {
        toast.error(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            tDetail("summaries.exportFailed"),
          ),
        );
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `board-summary-${row.id.slice(0, 8)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(null);
    }
  };

  const metrics = Object.entries(row?.keyMetrics ?? {}).filter(
    ([, v]) =>
      typeof v === "string" || typeof v === "number" || typeof v === "boolean",
  );

  return (
    <Dialog open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row?.title}</DialogTitle>
        </DialogHeader>
        {row && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              <dt className="text-muted-foreground">
                {tDetail("boardExport.status")}
              </dt>
              <dd>{enumLabel(tDetail, "summaries.statusValue", row.status)}</dd>
              <dt className="text-muted-foreground">
                {tDetail("boardExport.period")}
              </dt>
              <dd>{row.periodLabel || "—"}</dd>
              <dt className="text-muted-foreground">
                {tDetail("summaries.updated")}
              </dt>
              <dd>{formatDateTime(row.updatedAt)}</dd>
            </dl>

            <section className="space-y-1">
              <h3 className="font-medium">
                {tDetail("boardExport.executiveSummary")}
              </h3>
              <p className="whitespace-pre-wrap">
                {row.executiveSummary || tDetail("summaries.noText")}
              </p>
            </section>

            <section className="space-y-1">
              <h3 className="font-medium">{tDetail("boardExport.topRisks")}</h3>
              {(row.topRisks ?? []).length === 0 ? (
                <p className="text-muted-foreground">
                  {tDetail("summaries.noTopRisks")}
                </p>
              ) : (
                <table className="w-full">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="py-1 font-medium">
                        {tDetail("boardExport.risk")}
                      </th>
                      <th className="py-1 text-right font-medium">
                        {tDetail("boardExport.exposure")}
                      </th>
                      <th className="py-1 font-medium">
                        {tDetail("boardExport.trend")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(row.topRisks ?? []).map((r) => (
                      <tr key={r.riskId} className="border-b">
                        <td className="break-words py-1">{r.title}</td>
                        <td className="whitespace-nowrap py-1 pl-3 text-right font-mono">
                          {formatCurrency(r.exposure, currency)}
                        </td>
                        <td className="py-1">
                          {enumLabel(
                            tDetail,
                            "boardExport.trendValue",
                            r.trend,
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {metrics.length > 0 && (
              <section className="space-y-1">
                <h3 className="font-medium">
                  {tDetail("boardExport.keyMetrics")}
                </h3>
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {metrics.map(([key, value]) => (
                    <div key={key} className="contents">
                      <dt className="text-muted-foreground">{key}</dt>
                      <dd>{String(value)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            )}

            <section className="space-y-1">
              <h3 className="font-medium">
                {tDetail("boardExport.recommendations")}
              </h3>
              {(row.recommendations ?? []).length === 0 ? (
                <p className="text-muted-foreground">
                  {tDetail("summaries.noRecommendations")}
                </p>
              ) : (
                <ul className="space-y-2">
                  {(row.recommendations ?? []).map((r, i) => (
                    <li key={i}>
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{r.title}</span>
                        <Badge variant="outline">
                          {enumLabel(
                            tDetail,
                            "boardExport.priorityValue",
                            r.priority,
                          )}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground">{r.description}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
        {row && canEdit && (
          <DialogFooter className="flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={busy !== null}
              onClick={() => void exportPdf()}
            >
              {busy === "export" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Download className="mr-2 h-4 w-4" />
              )}
              {tDetail("summaries.exportThisPdf")}
            </Button>
            {row.status === "draft" && (
              <Button
                variant="outline"
                disabled={busy !== null}
                onClick={() => onEdit(row)}
              >
                {tDetail("summaries.edit")}
              </Button>
            )}
            {rqSummaryNextStatuses(row.status).map((next) => (
              <Button
                key={next}
                variant={next === "final" ? "default" : "outline"}
                disabled={busy !== null}
                onClick={() => void setStatus(next)}
              >
                {enumLabel(tDetail, "summaries.transitionTo", next)}
              </Button>
            ))}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SummaryFormDialog({
  target,
  onClose,
}: {
  target: SummaryRow | "new" | null;
  onClose: () => void;
}) {
  const tForm = useTranslations("riskQuantification");
  const row = target !== null && target !== "new" ? target : null;
  return (
    <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {row ? tForm("summaries.editTitle") : tForm("summaries.create")}
          </DialogTitle>
        </DialogHeader>
        {target !== null && (
          <SummaryForm key={row?.id ?? "new"} row={row} onDone={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface TopRiskDraft {
  riskId: string;
  exposure: string;
  trend: string;
}

interface RecommendationDraft {
  title: string;
  description: string;
  priority: string;
}

function SummaryForm({
  row,
  onDone,
}: {
  /** `null` creates a summary, a draft row is edited. */
  row: SummaryRow | null;
  onDone: () => void;
}) {
  const tFields = useTranslations("riskQuantification");
  const apiErrorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(row?.title ?? "");
  const [periodLabel, setPeriodLabel] = useState(row?.periodLabel ?? "");
  const [text, setText] = useState(row?.executiveSummary ?? "");
  const [topRisks, setTopRisks] = useState<TopRiskDraft[]>(
    (row?.topRisks ?? []).map((r) => ({
      riskId: r.riskId,
      exposure: String(r.exposure),
      trend: r.trend,
    })),
  );
  const [recommendations, setRecommendations] = useState<RecommendationDraft[]>(
    (row?.recommendations ?? []).map((r) => ({ ...r })),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The risk register supplies the top-risk choices (id and title).
  const risks = useQuery({
    queryKey: ["risk-quantification", "risk-options"],
    queryFn: () => fetchJson<{ data: RiskOption[] }>("/api/v1/risks?limit=100"),
  });
  const riskOptions = risks.data?.data ?? [];
  // A stored top risk keeps its title even when it is not on the first page.
  const riskTitle = (id: string) =>
    riskOptions.find((r) => r.id === id)?.title ??
    row?.topRisks?.find((r) => r.riskId === id)?.title ??
    "";

  const topRiskValid = (r: TopRiskDraft) =>
    r.riskId !== "" &&
    riskTitle(r.riskId) !== "" &&
    r.exposure.trim() !== "" &&
    Number.isFinite(Number(r.exposure));
  const recommendationValid = (r: RecommendationDraft) =>
    r.title.trim() !== "" && r.description.trim() !== "";
  const complete =
    title.trim() !== "" &&
    topRisks.every(topRiskValid) &&
    recommendations.every(recommendationValid);

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const body = {
        title: title.trim(),
        // An empty string clears the field on edit; the schema accepts it.
        periodLabel: periodLabel.trim(),
        executiveSummary: text.trim(),
        topRisks: topRisks.map((r) => ({
          riskId: r.riskId,
          title: riskTitle(r.riskId).slice(0, 500),
          exposure: Number(r.exposure),
          trend: r.trend,
        })),
        recommendations: recommendations.map((r) => ({
          title: r.title.trim(),
          description: r.description.trim(),
          priority: r.priority,
        })),
      };
      const res = row
        ? await fetch(
            `/api/v1/risk-quantification/executive-summaries/${row.id}`,
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            },
          )
        : await fetch("/api/v1/risk-quantification/executive-summaries", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            tFields("summaries.saveFailed"),
          ),
        );
        return;
      }
      toast.success(tFields("summaries.saved"));
      await queryClient.invalidateQueries({ queryKey: QUERY_KEY });
      onDone();
    } finally {
      setSaving(false);
    }
  };

  const updateRisk = (i: number, patch: Partial<TopRiskDraft>) =>
    setTopRisks((prev) =>
      prev.map((r, j) => (j === i ? { ...r, ...patch } : r)),
    );
  const updateRecommendation = (
    i: number,
    patch: Partial<RecommendationDraft>,
  ) =>
    setRecommendations((prev) =>
      prev.map((r, j) => (j === i ? { ...r, ...patch } : r)),
    );

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (complete && !saving) void submit();
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        {tFields("boardExport.title")}
        <Input
          value={title}
          maxLength={500}
          required
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {tFields("boardExport.period")}
        <Input
          value={periodLabel}
          maxLength={100}
          placeholder={tFields("summaries.periodPlaceholder")}
          onChange={(e) => setPeriodLabel(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {tFields("boardExport.executiveSummary")}
        <Textarea
          value={text}
          maxLength={10000}
          rows={5}
          onChange={(e) => setText(e.target.value)}
        />
      </label>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">
          {tFields("boardExport.topRisks")}
        </legend>
        {risks.isError && (
          <p className="text-sm text-red-700">
            {tFields("summaries.risksLoadFailed")}
          </p>
        )}
        {topRisks.map((r, i) => (
          <div
            key={i}
            className="grid grid-cols-[1fr_8rem_8rem_auto] items-end gap-2"
          >
            <label className="flex flex-col gap-1 text-xs">
              {tFields("boardExport.risk")}
              <select
                className={RQ_SELECT_CLASS}
                value={r.riskId}
                onChange={(e) => updateRisk(i, { riskId: e.target.value })}
              >
                <option value="">{tFields("summaries.chooseRisk")}</option>
                {r.riskId !== "" &&
                  !riskOptions.some((o) => o.id === r.riskId) && (
                    <option value={r.riskId}>{riskTitle(r.riskId)}</option>
                  )}
                {riskOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {tFields("boardExport.exposure")}
              <Input
                type="number"
                step="any"
                value={r.exposure}
                onChange={(e) => updateRisk(i, { exposure: e.target.value })}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              {tFields("boardExport.trend")}
              <select
                className={RQ_SELECT_CLASS}
                value={r.trend}
                onChange={(e) => updateRisk(i, { trend: e.target.value })}
              >
                {TRENDS.map((tr) => (
                  <option key={tr} value={tr}>
                    {enumLabel(tFields, "boardExport.trendValue", tr)}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={tFields("summaries.removeTopRisk")}
              onClick={() =>
                setTopRisks((prev) => prev.filter((_, j) => j !== i))
              }
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          disabled={topRisks.length >= MAX_ITEMS}
          onClick={() =>
            setTopRisks((prev) => [
              ...prev,
              { riskId: "", exposure: "", trend: "stable" },
            ])
          }
        >
          <Plus className="mr-2 h-4 w-4" />
          {tFields("summaries.addTopRisk")}
        </Button>
      </fieldset>

      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">
          {tFields("boardExport.recommendations")}
        </legend>
        {recommendations.map((r, i) => (
          <div key={i} className="grid gap-2 rounded-md border p-2">
            <div className="grid grid-cols-[1fr_9rem_auto] items-end gap-2">
              <label className="flex flex-col gap-1 text-xs">
                {tFields("summaries.recommendationTitle")}
                <Input
                  value={r.title}
                  maxLength={500}
                  onChange={(e) =>
                    updateRecommendation(i, { title: e.target.value })
                  }
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                {tFields("boardExport.priority")}
                <select
                  className={RQ_SELECT_CLASS}
                  value={r.priority}
                  onChange={(e) =>
                    updateRecommendation(i, { priority: e.target.value })
                  }
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {enumLabel(tFields, "boardExport.priorityValue", p)}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={tFields("summaries.removeRecommendation")}
                onClick={() =>
                  setRecommendations((prev) => prev.filter((_, j) => j !== i))
                }
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            <label className="flex flex-col gap-1 text-xs">
              {tFields("boardExport.description")}
              <Textarea
                value={r.description}
                maxLength={2000}
                rows={2}
                onChange={(e) =>
                  updateRecommendation(i, { description: e.target.value })
                }
              />
            </label>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          disabled={recommendations.length >= MAX_ITEMS}
          onClick={() =>
            setRecommendations((prev) => [
              ...prev,
              { title: "", description: "", priority: "medium" },
            ])
          }
        >
          <Plus className="mr-2 h-4 w-4" />
          {tFields("summaries.addRecommendation")}
        </Button>
      </fieldset>

      {error && <p className="text-sm text-red-700">{error}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>
          {tFields("cancel")}
        </Button>
        <Button type="submit" disabled={!complete || saving}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {tFields("save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
