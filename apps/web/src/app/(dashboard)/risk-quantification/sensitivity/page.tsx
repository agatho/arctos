"use client";

// [OP-520] Sensitivity analyses. The overview's tornado card linked here,
// and the page did not exist.
//
// [OP-521] An analysis is now computed. Each parameter is a factor on a
// FAIR input (frequency, magnitude, or the spread of either; for one risk
// or for every risk in scope), and the worker's sensitivity-analysis-
// runner re-runs the VaR with each parameter at its low and at its high
// factor. The page shows what it computed: the baseline VaR, the tornado
// (VaR at both ends per parameter, largest swing first) and the waterfall
// (all high factors applied one after another). Until the worker has run,
// the analysis is shown as queued and the list refreshes itself; the
// tornado used to be drawn from the entered ranges.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import {
  RQ_SENSITIVITY_MAX_FACTOR,
  rqSensitivityParameterValues,
  type SensitivityComputation,
} from "@grc/shared";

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

// Mirrors withAuth("admin", "risk_manager") on POST /sensitivity.
const CREATE_ROLES = ["admin", "risk_manager"] as const;

const PAGE_SIZE = 20;
// createSensitivityAnalysisSchema caps the scenarios at 50.
const MAX_SCENARIOS = 50;

interface Scenario {
  parameter: string;
  label: string;
  riskId?: string;
  lowValue: number;
  highValue: number;
}

interface SensitivityRow {
  id: string;
  varCalculationId: string | null;
  name: string;
  description: string | null;
  status: string;
  baselineVar: string | null;
  scenariosJson: Scenario[] | null;
  tornadoData: SensitivityComputation["tornado"] | null;
  waterfallData: SensitivityComputation["waterfall"] | null;
  computedAt: string | null;
  createdAt: string;
}

interface VarOption {
  id: string;
  entityLabel: string | null;
  methodology: string;
  riskIds: string[] | null;
  createdAt: string;
}

const STATUS_VARIANT: Record<string, "default" | "secondary" | "destructive"> =
  {
    completed: "default",
    failed: "destructive",
  };

export default function SensitivityAnalysesPage() {
  return (
    <ModuleGate moduleKey="erm">
      <SensitivityInner />
    </ModuleGate>
  );
}

/** The VaR calculations an analysis can refer to, newest first. */
function useVarOptions() {
  return useQuery({
    queryKey: ["risk-quantification", "var-calculations", "options"],
    queryFn: () =>
      fetchJson<RqListResponse<VarOption>>(
        "/api/v1/risk-quantification/var-calculations?limit=100",
      ),
  });
}

function SensitivityInner() {
  const t = useTranslations("riskQuantification");
  const apiErrorMessage = useApiErrorMessage();
  const { formatCurrency, formatDateTime, formatNumber } = useDateFormat();
  const { currency } = useRqConfig();
  const canCreate = useHasOrgRole(CREATE_ROLES);
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const varOptions = useVarOptions();

  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["risk-quantification", "sensitivity", page],
    queryFn: () =>
      fetchJson<RqListResponse<SensitivityRow>>(
        `/api/v1/risk-quantification/sensitivity?page=${page}&limit=${PAGE_SIZE}`,
      ),
    // The worker computes queued analyses; keep the list current until
    // none is waiting any more.
    refetchInterval: (query) =>
      query.state.data?.data.some(
        (r) => r.status === "pending" || r.status === "running",
      )
        ? 5000
        : false,
  });
  const rows = data?.data ?? [];
  // The row is read from the list, so an open dialog shows the result as
  // soon as the worker has written it.
  const selected = rows.find((r) => r.id === selectedId) ?? null;

  const varLabel = (id: string | null) => {
    if (!id) return t("sensitivity.noVar");
    const calc = varOptions.data?.data.find((v) => v.id === id);
    if (!calc) return t("sensitivity.linkedVar");
    return `${calc.entityLabel || enumLabel(t, "methodologyValue", calc.methodology)} · ${formatDateTime(calc.createdAt)}`;
  };

  return (
    <div className="space-y-6">
      <RqPageHeader
        title={t("sensitivity.title")}
        description={t("sensitivity.description")}
        actions={
          canCreate ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              {t("sensitivity.newAnalysis")}
            </Button>
          ) : null
        }
      />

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
            {t("sensitivity.empty")}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="px-3 py-2 font-medium">
                    {t("sensitivity.name")}
                  </th>
                  <th className="px-3 py-2 font-medium">
                    {t("sensitivity.varCalculation")}
                  </th>
                  <th className="px-3 py-2 text-right font-medium">
                    {t("sensitivity.parameterCount")}
                  </th>
                  <th className="px-3 py-2 font-medium">{t("var.status")}</th>
                  <th className="px-3 py-2 text-right font-medium">
                    {t("sensitivity.baselineVar")}
                  </th>
                  <th className="px-3 py-2 font-medium">
                    {t("sensitivity.created")}
                  </th>
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    <td className="px-3 py-2 font-medium">{row.name}</td>
                    <td className="px-3 py-2">
                      {varLabel(row.varCalculationId)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatNumber(row.scenariosJson?.length ?? 0)}
                    </td>
                    <td className="px-3 py-2">
                      <Badge
                        variant={STATUS_VARIANT[row.status] ?? "secondary"}
                      >
                        {enumLabel(t, "var.statusValue", row.status)}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-right font-mono">
                      {formatCurrency(
                        row.status === "completed"
                          ? toAmount(row.baselineVar)
                          : null,
                        currency,
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {formatDateTime(row.createdAt)}
                    </td>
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

      <SensitivityDetailDialog
        row={selected}
        varLabel={varLabel}
        currency={currency}
        onClose={() => setSelectedId(null)}
      />
      {canCreate && (
        <CreateSensitivityDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          varOptions={varOptions.data?.data ?? []}
        />
      )}
    </div>
  );
}

function SensitivityDetailDialog({
  row,
  varLabel,
  currency,
  onClose,
}: {
  row: SensitivityRow | null;
  varLabel: (id: string | null) => string;
  currency: string;
  onClose: () => void;
}) {
  const tDetail = useTranslations("riskQuantification");
  const { formatCurrency, formatNumber } = useDateFormat();
  const money = (v: number | string | null) =>
    formatCurrency(toAmount(v), currency);
  const signed = (v: number) =>
    formatCurrency(v, currency, { signDisplay: "exceptZero" });
  const done = row?.status === "completed";
  const tornado = done ? row?.tornadoData : null;
  const waterfall = done ? row?.waterfallData : null;
  const entries = tornado?.entries ?? [];
  const baseline = toAmount(row?.baselineVar ?? null) ?? 0;
  const values = [
    baseline,
    ...entries.flatMap((e) => [e.varAtLow, e.varAtHigh]),
  ];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pct = (v: number) => ((v - min) / span) * 100;
  const scope = (riskTitle: string | null) =>
    riskTitle ?? tDetail("sensitivity.allRisksInScope");

  return (
    <Dialog open={row !== null} onOpenChange={(open) => !open && onClose()}>
      {/* [OP-530] Wide enough for the seven-column table at common desktop
          widths. The body is a grid item and gets min-w-0, so on narrower
          screens only the table scrolls, not the whole dialog. */}
      <DialogContent className="max-h-[90vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{row?.name}</DialogTitle>
        </DialogHeader>
        {row && (
          <div className="min-w-0 space-y-4 text-sm">
            {row.description && (
              <p className="whitespace-pre-wrap">{row.description}</p>
            )}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              <dt className="text-muted-foreground">
                {tDetail("sensitivity.varCalculation")}
              </dt>
              <dd>{varLabel(row.varCalculationId)}</dd>
              <dt className="text-muted-foreground">{tDetail("var.status")}</dt>
              <dd>{enumLabel(tDetail, "var.statusValue", row.status)}</dd>
              <dt className="text-muted-foreground">
                {tDetail("sensitivity.baselineVar")}
              </dt>
              <dd className="font-mono">
                {done ? money(row.baselineVar) : "—"}
              </dd>
              {tornado && (
                <>
                  <dt className="text-muted-foreground">
                    {tDetail("methodology")}
                  </dt>
                  <dd>
                    {enumLabel(
                      tDetail,
                      "methodologyValue",
                      tornado.methodology,
                    )}
                  </dd>
                  <dt className="text-muted-foreground">
                    {tDetail("iterations")}
                  </dt>
                  <dd>
                    {tornado.iterations === null
                      ? tDetail("var.analytical")
                      : formatNumber(tornado.iterations)}
                  </dd>
                  <dt className="text-muted-foreground">
                    {tDetail("confidence")}
                  </dt>
                  <dd>
                    {formatNumber(tornado.confidenceLevel, {
                      style: "percent",
                      maximumFractionDigits: 1,
                    })}
                  </dd>
                  <dt className="text-muted-foreground">
                    {tDetail("var.riskCount")}
                  </dt>
                  <dd>{formatNumber(tornado.riskCount)}</dd>
                </>
              )}
            </dl>

            {(row.status === "pending" || row.status === "running") && (
              <p className="text-muted-foreground">
                {tDetail("sensitivity.queuedHint")}
              </p>
            )}
            {row.status === "failed" && (
              <p className="text-red-700">
                {tDetail("sensitivity.failedHint")}
              </p>
            )}

            {tornado && entries.length > 0 && (
              <section className="space-y-2">
                <h3 className="font-medium">{tDetail("tornadoDiagram")}</h3>
                <p className="text-xs text-muted-foreground">
                  {tDetail("sensitivity.tornadoHint")}
                </p>
                <ul
                  className="space-y-2"
                  aria-label={tDetail("tornadoDiagram")}
                >
                  {entries.map((e, i) => {
                    const left = pct(Math.min(e.varAtLow, e.varAtHigh));
                    const right = pct(Math.max(e.varAtLow, e.varAtHigh));
                    return (
                      <li key={`${e.parameter}-${i}`} className="space-y-1">
                        {/* [OP-530] The label wraps, the amount range
                            stays on one line and moves below when needed. */}
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                          <span className="min-w-0 break-words font-medium">
                            {e.label}
                            <span className="ml-1 font-normal text-muted-foreground">
                              ({scope(e.riskTitle)})
                            </span>
                          </span>
                          <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
                            {money(e.varAtLow)} – {money(e.varAtHigh)}
                          </span>
                        </div>
                        <div className="relative h-3 rounded bg-muted">
                          <div
                            className="absolute inset-y-0 rounded bg-primary/70"
                            style={{
                              left: `${left}%`,
                              width: `${Math.max(right - left, 0.5)}%`,
                            }}
                          />
                          <div
                            className="absolute inset-y-0 w-px bg-foreground"
                            style={{ left: `${pct(baseline)}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="border-b text-left text-muted-foreground">
                        <th className="py-1 pr-3 font-medium">
                          {tDetail("sensitivity.label")}
                        </th>
                        <th className="py-1 pr-3 font-medium">
                          {tDetail("sensitivity.parameter")}
                        </th>
                        <th className="py-1 pl-3 text-right font-medium">
                          {tDetail("sensitivity.lowValue")}
                        </th>
                        <th className="py-1 pl-3 text-right font-medium">
                          {tDetail("sensitivity.highValue")}
                        </th>
                        <th className="py-1 pl-3 text-right font-medium">
                          {tDetail("sensitivity.varAtLow")}
                        </th>
                        <th className="py-1 pl-3 text-right font-medium">
                          {tDetail("sensitivity.varAtHigh")}
                        </th>
                        <th className="py-1 pl-3 text-right font-medium">
                          {tDetail("sensitivity.swing")}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {entries.map((e, i) => (
                        <tr key={`${e.parameter}-${i}`} className="border-b">
                          <td className="break-words py-1 pr-3">{e.label}</td>
                          <td className="py-1 pr-3">
                            {enumLabel(
                              tDetail,
                              "sensitivity.parameterValue",
                              e.parameter,
                            )}
                          </td>
                          <td className="whitespace-nowrap py-1 pl-3 text-right font-mono">
                            {formatNumber(e.lowValue)}
                          </td>
                          <td className="whitespace-nowrap py-1 pl-3 text-right font-mono">
                            {formatNumber(e.highValue)}
                          </td>
                          <td className="whitespace-nowrap py-1 pl-3 text-right font-mono">
                            {money(e.varAtLow)}
                          </td>
                          <td className="whitespace-nowrap py-1 pl-3 text-right font-mono">
                            {money(e.varAtHigh)}
                          </td>
                          <td className="whitespace-nowrap py-1 pl-3 text-right font-mono">
                            {money(e.swing)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {waterfall && waterfall.steps.length > 0 && (
              <section className="space-y-2">
                <h3 className="font-medium">
                  {tDetail("sensitivity.waterfall")}
                </h3>
                <p className="text-xs text-muted-foreground">
                  {tDetail("sensitivity.waterfallHint")}
                </p>
                <ol
                  className="space-y-1"
                  aria-label={tDetail("sensitivity.waterfall")}
                >
                  <li className="flex justify-between gap-2">
                    <span>{tDetail("sensitivity.baselineVar")}</span>
                    <span className="font-mono">
                      {money(waterfall.baselineVar)}
                    </span>
                  </li>
                  {waterfall.steps.map((s, i) => (
                    <li
                      key={`${s.parameter}-${i}`}
                      className="flex flex-wrap items-baseline justify-between gap-x-4"
                    >
                      <span className="min-w-0 break-words">
                        {s.label}
                        <span className="ml-1 text-muted-foreground">
                          ({scope(s.riskTitle)})
                        </span>
                      </span>
                      <span className="whitespace-nowrap font-mono">
                        {tDetail("sensitivity.stepValue", {
                          delta: signed(s.delta),
                          value: money(s.varAfter),
                        })}
                      </span>
                    </li>
                  ))}
                  <li className="flex justify-between gap-2 border-t pt-1 font-medium">
                    <span>{tDetail("sensitivity.finalVar")}</span>
                    <span className="font-mono">
                      {money(waterfall.finalVar)}
                    </span>
                  </li>
                </ol>
              </section>
            )}

            {!done && (row.scenariosJson ?? []).length > 0 && (
              <section className="space-y-1">
                <h3 className="font-medium">
                  {tDetail("sensitivity.parameters")}
                </h3>
                <ul className="space-y-1">
                  {(row.scenariosJson ?? []).map((s, i) => (
                    <li key={`${s.parameter}-${i}`}>
                      {tDetail("sensitivity.enteredParameter", {
                        label: s.label,
                        parameter: enumLabel(
                          tDetail,
                          "sensitivity.parameterValue",
                          s.parameter,
                        ),
                        low: formatNumber(s.lowValue),
                        high: formatNumber(s.highValue),
                      })}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface ScenarioDraft {
  parameter: string;
  label: string;
  riskId: string;
  low: string;
  high: string;
}

const EMPTY_SCENARIO: ScenarioDraft = {
  parameter: "lef",
  label: "",
  riskId: "",
  low: "",
  high: "",
};

function CreateSensitivityDialog({
  open,
  onOpenChange,
  varOptions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  varOptions: VarOption[];
}) {
  const tForm = useTranslations("riskQuantification");
  const apiErrorMessage = useApiErrorMessage();
  const queryClient = useQueryClient();
  const { formatDateTime } = useDateFormat();
  const quantified = useQuantifiedRisks();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [varCalculationId, setVarCalculationId] = useState("");
  const [scenarios, setScenarios] = useState<ScenarioDraft[]>([
    { ...EMPTY_SCENARIO },
  ]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A parameter can name a risk of the analysed scope: the linked
  // calculation's selection, or every risk with FAIR parameters.
  const scopeIds =
    varOptions.find((v) => v.id === varCalculationId)?.riskIds ?? null;
  const riskOptions = (quantified.data?.data ?? []).filter(
    (r) => scopeIds === null || scopeIds.includes(r.id),
  );

  const factor = (v: string) => {
    const n = Number(v);
    return v.trim() !== "" &&
      Number.isFinite(n) &&
      n >= 0 &&
      n <= RQ_SENSITIVITY_MAX_FACTOR
      ? n
      : null;
  };
  const scenarioValid = (s: ScenarioDraft) => {
    const low = factor(s.low);
    const high = factor(s.high);
    return (
      s.label.trim() !== "" && low !== null && high !== null && low <= high
    );
  };
  const complete = name.trim() !== "" && scenarios.every(scenarioValid);

  const reset = () => {
    setName("");
    setDescription("");
    setVarCalculationId("");
    setScenarios([{ ...EMPTY_SCENARIO }]);
    setError(null);
  };

  const update = (index: number, patch: Partial<ScenarioDraft>) =>
    setScenarios((prev) =>
      prev.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    );

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/risk-quantification/sensitivity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(varCalculationId ? { varCalculationId } : {}),
          scenariosJson: scenarios.map((s) => ({
            parameter: s.parameter,
            label: s.label.trim(),
            ...(s.riskId ? { riskId: s.riskId } : {}),
            lowValue: Number(s.low),
            highValue: Number(s.high),
          })),
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            tForm("sensitivity.createFailed"),
          ),
        );
        return;
      }
      toast.success(tForm("sensitivity.saved"));
      reset();
      onOpenChange(false);
      await queryClient.invalidateQueries({
        queryKey: ["risk-quantification", "sensitivity"],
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
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{tForm("sensitivity.newAnalysis")}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete && !saving) void submit();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {tForm("sensitivity.name")}
            <Input
              value={name}
              maxLength={300}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {tForm("sensitivity.descriptionField")}
            <Textarea
              value={description}
              maxLength={5000}
              rows={3}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {tForm("sensitivity.varCalculation")}
            <select
              className={RQ_SELECT_CLASS}
              value={varCalculationId}
              onChange={(e) => {
                setVarCalculationId(e.target.value);
                // A risk chosen for the old scope may not be in the new one.
                setScenarios((prev) => prev.map((s) => ({ ...s, riskId: "" })));
              }}
            >
              <option value="">{tForm("sensitivity.noVar")}</option>
              {varOptions.map((v) => (
                <option key={v.id} value={v.id}>
                  {`${v.entityLabel || enumLabel(tForm, "methodologyValue", v.methodology)} · ${formatDateTime(v.createdAt)}`}
                </option>
              ))}
            </select>
          </label>

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">
              {tForm("sensitivity.parameters")}
            </legend>
            <p className="text-xs text-muted-foreground">
              {tForm("sensitivity.factorHint")}
            </p>
            {quantified.isError && (
              <p className="text-sm text-red-700">
                {tForm("var.risksLoadFailed")}
              </p>
            )}
            {scenarios.map((s, i) => (
              <div
                key={i}
                className="grid grid-cols-[9rem_1fr_1fr_5rem_5rem_auto] items-end gap-2"
              >
                <label className="flex flex-col gap-1 text-xs">
                  {tForm("sensitivity.parameter")}
                  <select
                    className={RQ_SELECT_CLASS}
                    value={s.parameter}
                    onChange={(e) => update(i, { parameter: e.target.value })}
                  >
                    {rqSensitivityParameterValues.map((p) => (
                      <option key={p} value={p}>
                        {enumLabel(tForm, "sensitivity.parameterValue", p)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  {tForm("sensitivity.label")}
                  <Input
                    value={s.label}
                    maxLength={300}
                    onChange={(e) => update(i, { label: e.target.value })}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  {tForm("sensitivity.risk")}
                  <select
                    className={RQ_SELECT_CLASS}
                    value={s.riskId}
                    onChange={(e) => update(i, { riskId: e.target.value })}
                  >
                    <option value="">
                      {tForm("sensitivity.allRisksInScope")}
                    </option>
                    {riskOptions.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  {tForm("sensitivity.lowValue")}
                  <Input
                    type="number"
                    step="any"
                    min={0}
                    max={RQ_SENSITIVITY_MAX_FACTOR}
                    value={s.low}
                    onChange={(e) => update(i, { low: e.target.value })}
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  {tForm("sensitivity.highValue")}
                  <Input
                    type="number"
                    step="any"
                    min={0}
                    max={RQ_SENSITIVITY_MAX_FACTOR}
                    value={s.high}
                    onChange={(e) => update(i, { high: e.target.value })}
                  />
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={tForm("sensitivity.removeParameter")}
                  disabled={scenarios.length === 1}
                  onClick={() =>
                    setScenarios((prev) => prev.filter((_, j) => j !== i))
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            {scenarios.some(
              (s) =>
                s.low.trim() !== "" &&
                s.high.trim() !== "" &&
                !scenarioValid({ ...s, label: s.label || "x" }),
            ) && (
              <p className="text-sm text-red-700">
                {tForm("sensitivity.factorRange", {
                  max: RQ_SENSITIVITY_MAX_FACTOR,
                })}
              </p>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="justify-self-start"
              disabled={scenarios.length >= MAX_SCENARIOS}
              onClick={() =>
                setScenarios((prev) => [...prev, { ...EMPTY_SCENARIO }])
              }
            >
              <Plus className="mr-2 h-4 w-4" />
              {tForm("sensitivity.addParameter")}
            </Button>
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
            <Button type="submit" disabled={!complete || saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {tForm("save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
