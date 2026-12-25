"use client";

// [OP-520] VaR calculations. The overview's "Run calculation" button and its
// VaR card linked here, and the page did not exist. POST queues a
// calculation (status "pending"); the worker's var-calculation-runner picks
// it up and writes the percentiles, so the list polls while a calculation is
// still pending or running.
//
// [OP-521] The worker now computes what the calculation asks for: the
// chosen method (Monte Carlo or analytical FAIR) over the chosen risks
// (all FAIR risks, or a selection). The form offers the selection, and the
// details show the scope, the per-risk contributions and the distribution
// the method produced. Figures appear only once a calculation is completed.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Calculator, Loader2 } from "lucide-react";
import {
  rqMethodologyValues,
  rqCalculationStatusValues,
  type VarComputation,
} from "@grc/shared";

import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
  toAmount,
  useQuantifiedRisks,
  useRqConfig,
  type RqListResponse,
} from "@/components/risk-quantification/rq-shared";
import { fetchJson, apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// Mirrors withAuth("admin", "risk_manager") on POST /var-calculations.
const RUN_ROLES = ["admin", "risk_manager"] as const;

const PAGE_SIZE = 20;

interface VarRow {
  id: string;
  entityLabel: string | null;
  methodology: string;
  status: string;
  iterations: number;
  riskCount: number;
  riskIds: string[] | null;
  varP50: string | null;
  varP75: string | null;
  varP90: string | null;
  varP95: string | null;
  varP99: string | null;
  expectedLoss: string | null;
  standardDeviation: string | null;
  histogram: VarComputation["histogram"] | null;
  riskContributions: VarComputation["riskContributions"] | null;
  computedAt: string | null;
  error: string | null;
  createdAt: string;
}

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive"> =
  {
    completed: "default",
    failed: "destructive",
  };

export default function VarCalculationsPage() {
  return (
    <ModuleGate moduleKey="erm">
      <VarCalculationsInner />
    </ModuleGate>
  );
}

function VarCalculationsInner() {
  const t = useTranslations("riskQuantification");
  const apiErrorMessage = useApiErrorMessage();
  const { formatCurrency, formatDateTime, formatNumber } = useDateFormat();
  const { currency } = useRqConfig();
  const canRun = useHasOrgRole(RUN_ROLES);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [runOpen, setRunOpen] = useState(false);
  const [selected, setSelected] = useState<VarRow | null>(null);

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["risk-quantification", "var-calculations", page, status],
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(PAGE_SIZE),
      });
      if (status) params.set("status", status);
      return fetchJson<RqListResponse<VarRow>>(
        `/api/v1/risk-quantification/var-calculations?${params}`,
      );
    },
    // A queued calculation completes in the worker; keep the list current
    // until no row is waiting any more.
    refetchInterval: (query) =>
      query.state.data?.data.some(
        (r) => r.status === "pending" || r.status === "running",
      )
        ? 5000
        : false,
  });
  const rows = data?.data ?? [];
  // Only a completed calculation has figures.
  const money = (row: VarRow, v: string | null) =>
    formatCurrency(row.status === "completed" ? toAmount(v) : null, currency);

  return (
    <div className="space-y-6">
      <RqPageHeader
        title={t("var.title")}
        description={t("var.description")}
        actions={
          canRun ? (
            <Button onClick={() => setRunOpen(true)}>
              <Calculator className="mr-2 h-4 w-4" />
              {t("runCalculation")}
            </Button>
          ) : null
        }
      />

      <label className="flex items-center gap-2 text-sm">
        {t("var.filterStatus")}
        <select
          className={RQ_SELECT_CLASS}
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">{t("var.allStatuses")}</option>
          {rqCalculationStatusValues.map((s) => (
            <option key={s} value={s}>
              {enumLabel(t, "var.statusValue", s)}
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
            {t("noCalculations")}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="px-3 py-2 font-medium">{t("var.created")}</th>
                  <th className="px-3 py-2 font-medium">{t("var.entity")}</th>
                  <th className="px-3 py-2 font-medium">{t("var.scope")}</th>
                  <th className="px-3 py-2 font-medium">{t("methodology")}</th>
                  <th className="px-3 py-2 font-medium">{t("var.status")}</th>
                  <th className="px-3 py-2 text-right font-medium">
                    {t("var.riskCount")}
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    {t("cards.expectedLoss")}
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    {t("cards.varP95")}
                  </th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="px-3 py-2">
                      {formatDateTime(row.createdAt)}
                    </td>
                    <td className="px-3 py-2">{row.entityLabel || "—"}</td>
                    <td className="px-3 py-2">
                      {row.riskIds
                        ? t("var.scopeSelected", { count: row.riskIds.length })
                        : t("var.scopeAll")}
                    </td>
                    <td className="px-3 py-2">
                      {enumLabel(t, "methodologyValue", row.methodology)}
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        variant={STATUS_VARIANT[row.status] ?? "secondary"}
                      >
                        {enumLabel(t, "var.statusValue", row.status)}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {row.status === "completed"
                        ? formatNumber(row.riskCount)
                        : "—"}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {money(row, row.expectedLoss)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {money(row, row.varP95)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelected(row)}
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

      <VarDetailDialog
        row={selected}
        currency={currency}
        onClose={() => setSelected(null)}
      />
      {canRun && <RunVarDialog open={runOpen} onOpenChange={setRunOpen} />}
    </div>
  );
}

function VarDetailDialog({
  row,
  currency,
  onClose,
}: {
  row: VarRow | null;
  currency: string;
  onClose: () => void;
}) {
  const tDetail = useTranslations("riskQuantification");
  const { formatCurrency, formatDateTime, formatNumber } = useDateFormat();
  const done = row?.status === "completed";
  const money = (v: string | number | null) =>
    formatCurrency(done ? toAmount(v) : null, currency);
  const percent = (share: number) =>
    formatNumber(share, { style: "percent", maximumFractionDigits: 1 });
  const contributions = done ? (row?.riskContributions ?? []) : [];
  const histogram = done ? (row?.histogram ?? []) : [];
  const peak = Math.max(0, ...histogram.map((b) => b.share));
  return (
    <Dialog open={row !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tDetail("var.detailTitle")}</DialogTitle>
        </DialogHeader>
        {row && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">{tDetail("var.entity")}</dt>
            <dd>{row.entityLabel || "—"}</dd>
            <dt className="text-muted-foreground">{tDetail("var.scope")}</dt>
            <dd>
              {row.riskIds
                ? tDetail("var.scopeSelected", { count: row.riskIds.length })
                : tDetail("var.scopeAll")}
            </dd>
            <dt className="text-muted-foreground">{tDetail("var.status")}</dt>
            <dd>{enumLabel(tDetail, "var.statusValue", row.status)}</dd>
            <dt className="text-muted-foreground">{tDetail("methodology")}</dt>
            <dd>{enumLabel(tDetail, "methodologyValue", row.methodology)}</dd>
            <dt className="text-muted-foreground">{tDetail("iterations")}</dt>
            <dd>
              {row.methodology === "fair"
                ? tDetail("var.analytical")
                : formatNumber(row.iterations)}
            </dd>
            <dt className="text-muted-foreground">
              {tDetail("var.riskCount")}
            </dt>
            <dd>{done ? formatNumber(row.riskCount) : "—"}</dd>
            <dt className="text-muted-foreground">{tDetail("var.created")}</dt>
            <dd>{formatDateTime(row.createdAt)}</dd>
            <dt className="text-muted-foreground">
              {tDetail("var.computedAt")}
            </dt>
            <dd>{formatDateTime(row.computedAt)}</dd>
            <dt className="text-muted-foreground">
              {tDetail("cards.expectedLoss")}
            </dt>
            <dd className="font-mono">{money(row.expectedLoss)}</dd>
            <dt className="text-muted-foreground">
              {tDetail("var.standardDeviation")}
            </dt>
            <dd className="font-mono">{money(row.standardDeviation)}</dd>
            <dt className="text-muted-foreground">{tDetail("var.p50")}</dt>
            <dd className="font-mono">{money(row.varP50)}</dd>
            <dt className="text-muted-foreground">{tDetail("var.p75")}</dt>
            <dd className="font-mono">{money(row.varP75)}</dd>
            <dt className="text-muted-foreground">{tDetail("var.p90")}</dt>
            <dd className="font-mono">{money(row.varP90)}</dd>
            <dt className="text-muted-foreground">{tDetail("var.p95")}</dt>
            <dd className="font-mono">{money(row.varP95)}</dd>
            <dt className="text-muted-foreground">{tDetail("var.p99")}</dt>
            <dd className="font-mono">{money(row.varP99)}</dd>
          </dl>
        )}
        {row && done && (
          <p className="text-xs text-muted-foreground">
            {enumLabel(tDetail, "var.methodHint", row.methodology)}
          </p>
        )}
        {histogram.length > 1 && (
          <section className="space-y-1 text-sm">
            <h3 className="font-medium">{tDetail("var.histogram")}</h3>
            <ul
              className="flex h-24 items-end gap-px"
              aria-label={tDetail("var.histogram")}
            >
              {histogram.map((b, i) => (
                <li
                  key={i}
                  className="flex-1 bg-primary/70"
                  style={{
                    height: `${peak > 0 ? (b.share / peak) * 100 : 0}%`,
                  }}
                  title={`${money(b.from)} – ${money(b.to)}: ${percent(b.share)}`}
                />
              ))}
            </ul>
            <div className="flex justify-between font-mono text-xs text-muted-foreground">
              <span>{money(histogram[0]?.from ?? null)}</span>
              <span>{money(histogram[histogram.length - 1]?.to ?? null)}</span>
            </div>
          </section>
        )}
        {contributions.length > 0 && (
          <section className="space-y-1 text-sm">
            <h3 className="font-medium">{tDetail("var.contributions")}</h3>
            <table className="w-full">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-1 font-medium">
                    {tDetail("var.contributionRisk")}
                  </th>
                  <th className="py-1 text-right font-medium">
                    {tDetail("cards.expectedLoss")}
                  </th>
                  <th className="py-1 text-right font-medium">
                    {tDetail("var.contributionShare")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {contributions.map((c) => (
                  <tr key={c.riskId} className="border-b">
                    <td className="break-words py-1">{c.title}</td>
                    <td className="whitespace-nowrap py-1 pl-3 text-right font-mono">
                      {money(c.expectedLoss)}
                    </td>
                    <td className="whitespace-nowrap py-1 pl-3 text-right font-mono">
                      {percent(c.share)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        {row?.status === "failed" && (
          <p className="text-sm text-red-700">{tDetail("var.failedHint")}</p>
        )}
        {(row?.status === "pending" || row?.status === "running") && (
          <p className="text-sm text-muted-foreground">
            {tDetail("var.queuedHint")}
          </p>
        )}
        {done && row?.riskCount === 0 && (
          <p className="text-sm text-muted-foreground">
            {tDetail("var.noFairHint")}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RunVarDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const tForm = useTranslations("riskQuantification");
  const apiErrorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const config = useRqConfig();
  const quantified = useQuantifiedRisks();
  const [entityLabel, setEntityLabel] = useState("");
  // Empty means "use the organisation's configured default".
  const [methodology, setMethodology] = useState("");
  const [iterations, setIterations] = useState("");
  const [selectRisks, setSelectRisks] = useState(false);
  const [riskIds, setRiskIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveMethodology = methodology || config.methodology;
  // The analytical method has no iterations.
  const simulated = effectiveMethodology === "monte_carlo";
  const effectiveIterations =
    iterations.trim() === "" ? config.defaultIterations : Number(iterations);
  const iterationsValid =
    !simulated ||
    (Number.isInteger(effectiveIterations) &&
      effectiveIterations >= 1000 &&
      effectiveIterations <= 100000);
  const selectionValid = !selectRisks || riskIds.length > 0;
  const risks = quantified.data?.data ?? [];

  const reset = () => {
    setEntityLabel("");
    setMethodology("");
    setIterations("");
    setSelectRisks(false);
    setRiskIds([]);
    setError(null);
  };

  const toggleRisk = (id: string, on: boolean) =>
    setRiskIds((prev) =>
      on ? [...prev, id] : prev.filter((existing) => existing !== id),
    );

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/risk-quantification/var-calculations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(entityLabel.trim() ? { entityLabel: entityLabel.trim() } : {}),
          methodology: effectiveMethodology,
          ...(simulated ? { iterations: effectiveIterations } : {}),
          ...(selectRisks ? { riskIds } : {}),
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            tForm("var.runFailed"),
          ),
        );
        return;
      }
      toast.success(tForm("var.queued"));
      reset();
      onOpenChange(false);
      await queryClient.invalidateQueries({
        queryKey: ["risk-quantification", "var-calculations"],
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tForm("var.runTitle")}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (iterationsValid && selectionValid && !saving) void submit();
          }}
        >
          <p className="text-sm text-muted-foreground">
            {tForm("var.runHint")}
          </p>
          <label className="flex flex-col gap-1 text-sm">
            {tForm("var.entity")}
            <Input
              value={entityLabel}
              maxLength={300}
              placeholder={tForm("var.labelPlaceholder")}
              onChange={(e) => setEntityLabel(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {tForm("methodology")}
            <select
              className={RQ_SELECT_CLASS}
              value={effectiveMethodology}
              onChange={(e) => setMethodology(e.target.value)}
            >
              {rqMethodologyValues.map((m) => (
                <option key={m} value={m}>
                  {enumLabel(tForm, "methodologyValue", m)}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-muted-foreground">
            {enumLabel(tForm, "var.methodHint", effectiveMethodology)}
          </p>
          {simulated && (
            <label className="flex flex-col gap-1 text-sm">
              {tForm("iterations")}
              <Input
                type="number"
                min={1000}
                max={100000}
                step={1000}
                value={iterations}
                placeholder={String(config.defaultIterations)}
                onChange={(e) => setIterations(e.target.value)}
              />
            </label>
          )}
          {!iterationsValid && (
            <p className="text-sm text-red-700">
              {tForm("var.iterationsRange")}
            </p>
          )}

          <fieldset className="grid gap-2 text-sm">
            <legend className="mb-1 font-medium">{tForm("var.scope")}</legend>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="var-scope"
                checked={!selectRisks}
                onChange={() => setSelectRisks(false)}
              />
              {tForm("var.scopeAll")}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="var-scope"
                checked={selectRisks}
                onChange={() => setSelectRisks(true)}
              />
              {tForm("var.scopeChoose")}
            </label>
            {selectRisks &&
              (quantified.isError ? (
                <p className="text-red-700">{tForm("var.risksLoadFailed")}</p>
              ) : quantified.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
              ) : risks.length === 0 ? (
                <p className="text-muted-foreground">
                  {tForm("var.noQuantifiedRisks")}
                </p>
              ) : (
                <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border p-2">
                  {risks.map((r) => (
                    <li key={r.id}>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={riskIds.includes(r.id)}
                          onChange={(e) => toggleRisk(r.id, e.target.checked)}
                        />
                        {r.title}
                      </label>
                    </li>
                  ))}
                </ul>
              ))}
            {!selectionValid && (
              <p className="text-red-700">{tForm("var.selectAtLeastOne")}</p>
            )}
          </fieldset>

          {error && <p className="text-sm text-red-700">{error}</p>}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              {tForm("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={!iterationsValid || !selectionValid || saving}
            >
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {tForm("var.start")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
