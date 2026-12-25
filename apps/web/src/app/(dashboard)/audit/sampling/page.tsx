"use client";

// [OP-422] Texts were hard-coded (the default locale is English); they come from `auditAdvanced.samplingPage` now.
// [OP-472] The calculator, the planning dialog, the reproducible draw and
// the recording of test results run against /api/v1/audit/samples.

import { useId, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2, Plus, Dice5, Calculator, Target } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fetchJson, sendJson } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { usePickerOptions } from "@/hooks/use-picker-options";
import { useDateFormat } from "@/lib/format-date";
import { ModuleGate } from "@/components/module/module-gate";

interface AuditSample {
  id: string;
  controlTitle: string | null;
  sampleMethod: string;
  populationSize: number;
  sampleSize: number;
  confidenceLevel: number;
  tolerableDeviationRate: number;
  exceptionsFound: number;
  status: string;
  sampledAt: string | null;
  seed: string | null;
  itemsDrawn: number;
  itemsTested: number;
  evaluation: {
    upperDeviationLimit: number;
    tolerableDeviationRate: number;
    supportsReliance: boolean;
    statistical: boolean;
  } | null;
}

interface AuditSampleDetail extends AuditSample {
  sampleItems: Array<{ position: number; ref: string; hits?: number }>;
  testResults: Record<string, { exception: boolean; note?: string }>;
}

interface SampleSizeResult {
  sampleSize: number;
  allowableDeviations: number;
  fullPopulation: boolean;
}

const SAMPLE_METHODS = [
  "random",
  "systematic",
  "stratified",
  "judgmental",
  "monetary_unit",
];

const SAMPLE_STATUSES = ["planned", "in_progress", "completed", "failed"];

const statusColors: Record<string, string> = {
  planned: "bg-gray-100 text-gray-900 border-gray-300",
  in_progress: "bg-blue-100 text-blue-900 border-blue-300",
  completed: "bg-green-100 text-green-900 border-green-300",
  failed: "bg-red-100 text-red-900 border-red-300",
};

const LIST_KEY = ["audit", "samples"];
const SELECT_CLASS =
  "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

function AuditSamplingPageContent() {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control
  // even when this component is rendered more than once on a page.
  const a11yId = useId();
  const t = useTranslations("auditAdvanced.samplingPage");
  const apiErrorMessage = useApiErrorMessage();
  const { formatNumber } = useDateFormat();
  // [OP-480] Percentages in the locale (0,5 %), not "0.5%".
  const pct = (v: number) =>
    formatNumber(v / 100, { style: "percent", maximumFractionDigits: 1 });
  const methodLabel = (v: string) =>
    SAMPLE_METHODS.includes(v) ? t(`methods.${v}`) : v;
  const statusLabel = (v: string) =>
    SAMPLE_STATUSES.includes(v) ? t(`status.${v}`) : v;

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Calculator
  const [population, setPopulation] = useState("");
  const [confidence, setConfidence] = useState("95");
  const [tolerable, setTolerable] = useState("5");
  const [expected, setExpected] = useState("0");
  const [calc, setCalc] = useState<SampleSizeResult | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcBusy, setCalcBusy] = useState(false);

  const { data: samples = [], isPending: loading } = useQuery<AuditSample[]>({
    queryKey: LIST_KEY,
    queryFn: async () => {
      const res = await fetch("/api/v1/audit/samples?limit=50");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as AuditSample[];
    },
  });

  async function calculate() {
    setCalcBusy(true);
    setCalcError(null);
    setCalc(null);
    try {
      const res = await sendJson<{ data: SampleSizeResult }>(
        "/api/v1/audit/samples/calculate",
        "POST",
        {
          populationSize: Number(population),
          confidenceLevel: Number(confidence),
          tolerableDeviationRate: Number(tolerable),
          expectedDeviationRate: Number(expected),
        },
      );
      setCalc(res.data);
    } catch (err) {
      setCalcError(apiErrorMessage(err, t("calculator.error")));
    } finally {
      setCalcBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{t("title")}</h1>
          <p className="text-sm text-gray-500 mt-1">{t("subtitle")}</p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus size={14} className="mr-1.5" />
          {t("createSample")}
        </Button>
      </div>

      {/* Sampling Methods Overview */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {SAMPLE_METHODS.map((key) => (
          <Card key={key}>
            <CardContent className="p-4 text-center">
              <Dice5 size={20} className="mx-auto text-indigo-600 mb-2" />
              <p className="text-xs font-medium text-gray-700">
                {methodLabel(key)}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Sample Calculator Card */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Calculator size={16} className="text-blue-600" />
            {t("calculator.title")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="grid grid-cols-1 sm:grid-cols-5 gap-4 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              void calculate();
            }}
          >
            <div>
              <label
                htmlFor={`${a11yId}-population`}
                className="text-gray-500 text-xs font-medium"
              >
                {t("calculator.population")}
              </label>
              <input
                id={`${a11yId}-population`}
                type="number"
                min={1}
                required
                value={population}
                onChange={(e) => setPopulation(e.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                placeholder={t("calculator.populationPlaceholder")}
              />
            </div>
            <div>
              <label
                htmlFor={`${a11yId}-confidence-level`}
                className="text-gray-500 text-xs font-medium"
              >
                {t("calculator.confidenceLevel")}
              </label>
              <select
                id={`${a11yId}-confidence-level`}
                value={confidence}
                onChange={(e) => setConfidence(e.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="90">{pct(90)}</option>
                <option value="95">{pct(95)}</option>
                <option value="99">{pct(99)}</option>
              </select>
            </div>
            <div>
              <label
                htmlFor={`${a11yId}-tolerable-error-rate`}
                className="text-gray-500 text-xs font-medium"
              >
                {t("calculator.tolerableErrorRate")}
              </label>
              <select
                id={`${a11yId}-tolerable-error-rate`}
                value={tolerable}
                onChange={(e) => setTolerable(e.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="1">{pct(1)}</option>
                <option value="3">{pct(3)}</option>
                <option value="5">{pct(5)}</option>
                <option value="10">{pct(10)}</option>
              </select>
            </div>
            <div>
              <label
                htmlFor={`${a11yId}-expected-error-rate`}
                className="text-gray-500 text-xs font-medium"
              >
                {t("calculator.expectedErrorRate")}
              </label>
              <select
                id={`${a11yId}-expected-error-rate`}
                value={expected}
                onChange={(e) => setExpected(e.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="0">{pct(0)}</option>
                <option value="0.5">{pct(0.5)}</option>
                <option value="1">{pct(1)}</option>
                <option value="2">{pct(2)}</option>
              </select>
            </div>
            <div className="flex items-end">
              <Button
                type="submit"
                variant="default"
                className="w-full"
                disabled={calcBusy}
              >
                <Target size={14} className="mr-1.5" />
                {t("calculator.calculate")}
              </Button>
            </div>
          </form>
          {calc && (
            <p className="mt-4 text-sm" role="status">
              {t("calculator.result", {
                sampleSize: calc.sampleSize,
                deviations: calc.allowableDeviations,
              })}
              {calc.fullPopulation && ` ${t("calculator.fullPopulation")}`}
            </p>
          )}
          {calcError && (
            <p className="mt-4 text-sm text-red-600">{calcError}</p>
          )}
        </CardContent>
      </Card>

      {/* Samples List */}
      {samples.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-gray-200 bg-gray-50 py-12">
          <Dice5 size={32} className="text-gray-400 mb-3" />
          <p className="text-sm font-medium text-gray-500">
            {t("empty.title")}
          </p>
          <p className="text-xs text-gray-400 mt-1">{t("empty.description")}</p>
        </div>
      ) : (
        <div className="space-y-2">
          {samples.map((s) => (
            <button
              type="button"
              key={s.id}
              onClick={() => setSelectedId(s.id)}
              className="flex w-full items-center gap-4 rounded-lg border border-gray-200 bg-white px-4 py-3 text-left hover:border-blue-300 transition-colors"
            >
              <Dice5 size={16} className="text-indigo-600 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 truncate">
                  {s.controlTitle ?? t("sampleFallback")}
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  <Badge variant="outline" className="text-[10px]">
                    {methodLabel(s.sampleMethod)}
                  </Badge>
                  <span className="text-[10px] text-gray-400">
                    {t("entries", {
                      sampleSize: s.sampleSize,
                      populationSize: s.populationSize,
                    })}
                  </span>
                  <span className="text-[10px] text-gray-400">
                    {t("confidence", { level: s.confidenceLevel })}
                  </span>
                </div>
              </div>
              {s.exceptionsFound > 0 && (
                <Badge
                  variant="outline"
                  className="bg-red-100 text-red-900 border-red-300 text-xs"
                >
                  {t("exceptions", { count: s.exceptionsFound })}
                </Badge>
              )}
              <Badge
                variant="outline"
                className={`text-xs ${statusColors[s.status] ?? ""}`}
              >
                {statusLabel(s.status)}
              </Badge>
            </button>
          ))}
        </div>
      )}

      <CreateSampleDialog open={createOpen} onOpenChange={setCreateOpen} />
      <SampleDialog sampleId={selectedId} onClose={() => setSelectedId(null)} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// [OP-472] Plan a sample
// ---------------------------------------------------------------------------

function CreateSampleDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("auditAdvanced.samplingPage");
  const apiErrorMessage = useApiErrorMessage();
  const id = useId();
  const queryClient = useQueryClient();
  const controls = usePickerOptions("controls", open);
  const [method, setMethod] = useState("random");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(form: FormData) {
    setBusy(true);
    setError(null);
    const num = (k: string) => {
      const v = String(form.get(k) ?? "").trim();
      return v === "" ? undefined : Number(v);
    };
    try {
      await sendJson("/api/v1/audit/samples", "POST", {
        controlId: form.get("controlId") || undefined,
        sampleMethod: method,
        populationSize: num("populationSize"),
        confidenceLevel: num("confidenceLevel"),
        tolerableDeviationRate: num("tolerableDeviationRate"),
        expectedDeviationRate: num("expectedDeviationRate"),
        sampleSize: num("sampleSize"),
      });
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
      onOpenChange(false);
    } catch (err) {
      setError(apiErrorMessage(err, t("form.error")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("createSample")}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(new FormData(e.currentTarget));
          }}
        >
          <div>
            <label htmlFor={`${id}-control`} className="text-sm font-medium">
              {t("form.control")}
            </label>
            <select
              id={`${id}-control`}
              name="controlId"
              className={SELECT_CLASS}
            >
              <option value="">{t("form.none")}</option>
              {(controls.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${id}-method`} className="text-sm font-medium">
                {t("form.method")}
              </label>
              <select
                id={`${id}-method`}
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className={SELECT_CLASS}
              >
                {SAMPLE_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {t(`methods.${m}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor={`${id}-population`}
                className="text-sm font-medium"
              >
                {t("calculator.population")}
              </label>
              <Input
                id={`${id}-population`}
                name="populationSize"
                type="number"
                min={1}
                required
              />
            </div>
            <div>
              <label
                htmlFor={`${id}-confidence`}
                className="text-sm font-medium"
              >
                {t("calculator.confidenceLevel")}
              </label>
              <Input
                id={`${id}-confidence`}
                name="confidenceLevel"
                type="number"
                step="any"
                min={80}
                max={99.9}
                defaultValue="95"
              />
            </div>
            <div>
              <label
                htmlFor={`${id}-tolerable`}
                className="text-sm font-medium"
              >
                {t("calculator.tolerableErrorRate")}
              </label>
              <Input
                id={`${id}-tolerable`}
                name="tolerableDeviationRate"
                type="number"
                step="any"
                min={0.1}
                max={50}
                defaultValue="5"
              />
            </div>
            <div>
              <label htmlFor={`${id}-expected`} className="text-sm font-medium">
                {t("calculator.expectedErrorRate")}
              </label>
              <Input
                id={`${id}-expected`}
                name="expectedDeviationRate"
                type="number"
                step="any"
                min={0}
                defaultValue="0"
              />
            </div>
            <div>
              <label htmlFor={`${id}-size`} className="text-sm font-medium">
                {t("form.sampleSize")}
              </label>
              <Input
                id={`${id}-size`}
                name="sampleSize"
                type="number"
                min={1}
                required={method === "judgmental"}
              />
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            {method === "judgmental"
              ? t("form.sampleSizeJudgmental")
              : t("form.sampleSizeHint")}
          </p>
          {controls.isError && (
            <p className="text-sm text-red-600">{t("form.optionsError")}</p>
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

// ---------------------------------------------------------------------------
// [OP-472] Draw, test, conclude
// ---------------------------------------------------------------------------

/** "INV-1;1200;north" per line: ref, optional amount, optional stratum. */
function parsePopulation(text: string) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "")
    .map((line) => {
      const [ref, amount, stratum] = line.split(";").map((p) => p.trim());
      return {
        ref,
        ...(amount ? { amount: Number(amount) } : {}),
        ...(stratum ? { stratum } : {}),
      };
    });
}

const RESULT_BATCH = 1000;

function SampleDialog({
  sampleId,
  onClose,
}: {
  sampleId: string | null;
  onClose: () => void;
}) {
  const t = useTranslations("auditAdvanced.samplingPage");
  const apiErrorMessage = useApiErrorMessage();
  const id = useId();
  const queryClient = useQueryClient();
  const [seed, setSeed] = useState("");
  const [populationText, setPopulationText] = useState("");
  const [positions, setPositions] = useState("");
  const [exceptions, setExceptions] = useState<Record<number, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const detail = useQuery<AuditSampleDetail>({
    queryKey: ["audit", "samples", sampleId],
    enabled: sampleId !== null,
    queryFn: async () =>
      (
        await fetchJson<{ data: AuditSampleDetail }>(
          `/api/v1/audit/samples/${sampleId}`,
        )
      ).data,
  });
  const sample = detail.data;

  function close() {
    setSeed("");
    setPopulationText("");
    setPositions("");
    setExceptions({});
    setError(null);
    onClose();
  }

  async function act(action: () => Promise<unknown>, closeAfter = false) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: LIST_KEY });
      await queryClient.invalidateQueries({
        queryKey: ["audit", "samples", sampleId],
      });
      if (closeAfter) close();
    } catch (err) {
      setError(apiErrorMessage(err, t("form.error")));
    } finally {
      setBusy(false);
    }
  }

  function draw() {
    if (!sample) return;
    const population = populationText.trim()
      ? parsePopulation(populationText)
      : undefined;
    const body =
      sample.sampleMethod === "judgmental"
        ? {
            selectedPositions: positions
              .split(/[\s,;]+/)
              .filter(Boolean)
              .map(Number),
            ...(population ? { population } : {}),
          }
        : {
            ...(seed.trim() ? { seed: seed.trim() } : {}),
            ...(population ? { population } : {}),
          };
    void act(() =>
      sendJson(`/api/v1/audit/samples/${sample.id}/draw`, "POST", body),
    );
  }

  function saveResults() {
    if (!sample) return;
    const results = sample.sampleItems.map((item) => ({
      position: item.position,
      exception:
        exceptions[item.position] ??
        sample.testResults[String(item.position)]?.exception ??
        false,
    }));
    void act(async () => {
      for (let i = 0; i < results.length; i += RESULT_BATCH) {
        await sendJson(`/api/v1/audit/samples/${sample.id}/results`, "POST", {
          results: results.slice(i, i + RESULT_BATCH),
        });
      }
    });
  }

  return (
    <Dialog
      open={sampleId !== null}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {sample?.controlTitle ?? t("sampleFallback")}
          </DialogTitle>
        </DialogHeader>
        {detail.isPending ? (
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-gray-400" />
        ) : detail.isError || !sample ? (
          <p className="text-sm text-red-600">{t("detail.loadError")}</p>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge
                variant="outline"
                className={statusColors[sample.status] ?? ""}
              >
                {SAMPLE_STATUSES.includes(sample.status)
                  ? t(`status.${sample.status}`)
                  : sample.status}
              </Badge>
              <Badge variant="outline">
                {SAMPLE_METHODS.includes(sample.sampleMethod)
                  ? t(`methods.${sample.sampleMethod}`)
                  : sample.sampleMethod}
              </Badge>
            </div>
            <p className="text-gray-600">
              {t("entries", {
                sampleSize: sample.sampleSize,
                populationSize: sample.populationSize,
              })}{" "}
              · {t("confidence", { level: sample.confidenceLevel })} ·{" "}
              {t("detail.tolerable", { rate: sample.tolerableDeviationRate })}
            </p>
            {sample.seed && (
              <p className="text-xs text-gray-500">
                {t("detail.seed")}: <code>{sample.seed}</code>
              </p>
            )}

            {sample.status === "planned" && (
              <div className="space-y-3">
                {sample.sampleMethod === "judgmental" ? (
                  <div>
                    <label
                      htmlFor={`${id}-positions`}
                      className="text-sm font-medium"
                    >
                      {t("detail.positions")}
                    </label>
                    <Input
                      id={`${id}-positions`}
                      value={positions}
                      onChange={(e) => setPositions(e.target.value)}
                      placeholder={t("detail.positionsPlaceholder")}
                    />
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor={`${id}-seed`}
                      className="text-sm font-medium"
                    >
                      {t("detail.seed")}
                    </label>
                    <Input
                      id={`${id}-seed`}
                      value={seed}
                      onChange={(e) => setSeed(e.target.value)}
                      placeholder={t("detail.seedPlaceholder")}
                    />
                  </div>
                )}
                <div>
                  <label
                    htmlFor={`${id}-population`}
                    className="text-sm font-medium"
                  >
                    {t("detail.population")}
                  </label>
                  <Textarea
                    id={`${id}-population`}
                    rows={4}
                    value={populationText}
                    onChange={(e) => setPopulationText(e.target.value)}
                    placeholder={t("detail.populationPlaceholder")}
                  />
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("detail.populationHint")}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" disabled={busy} onClick={draw}>
                    {t("detail.draw")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm(t("detail.confirmDelete"))) return;
                      void act(
                        () =>
                          sendJson(
                            `/api/v1/audit/samples/${sample.id}`,
                            "DELETE",
                          ),
                        true,
                      );
                    }}
                  >
                    {t("detail.delete")}
                  </Button>
                </div>
              </div>
            )}

            {sample.status === "in_progress" && (
              <div className="space-y-3">
                <p className="text-gray-600">
                  {t("detail.progress", {
                    tested: sample.itemsTested,
                    drawn: sample.itemsDrawn,
                  })}
                </p>
                <div className="max-h-64 overflow-y-auto rounded-md border">
                  {sample.sampleItems.map((item) => {
                    const checked =
                      exceptions[item.position] ??
                      sample.testResults[String(item.position)]?.exception ??
                      false;
                    return (
                      <label
                        key={item.position}
                        className="flex items-center gap-3 border-b px-3 py-1.5 last:border-0"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setExceptions((prev) => ({
                              ...prev,
                              [item.position]: e.target.checked,
                            }))
                          }
                        />
                        <span className="font-mono text-xs text-gray-500">
                          #{item.position}
                        </span>
                        <span className="flex-1">{item.ref}</span>
                        {item.hits && item.hits > 1 && (
                          <span className="text-xs text-gray-400">
                            ×{item.hits}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
                <p className="text-xs text-muted-foreground">
                  {t("detail.exceptionHint")}
                </p>
                <div className="flex gap-2">
                  <Button size="sm" disabled={busy} onClick={saveResults}>
                    {t("detail.saveResults")}
                  </Button>
                  {sample.itemsTested === 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() =>
                        void act(() =>
                          sendJson(
                            `/api/v1/audit/samples/${sample.id}/reset`,
                            "POST",
                          ),
                        )
                      }
                    >
                      {t("detail.reset")}
                    </Button>
                  )}
                </div>
              </div>
            )}

            {sample.evaluation && (
              <div
                className={`rounded-md p-3 ${
                  sample.status === "completed" ? "bg-green-50" : "bg-red-50"
                }`}
              >
                <p className="font-medium">
                  {sample.status === "completed"
                    ? t("detail.conclusionReliance")
                    : t("detail.conclusionNoReliance")}
                </p>
                {sample.evaluation.statistical && (
                  <p className="text-xs text-gray-600">
                    {t("detail.upperLimit", {
                      limit: sample.evaluation.upperDeviationLimit,
                      tolerable: sample.evaluation.tolerableDeviationRate,
                    })}
                  </p>
                )}
              </div>
            )}

            {error && <p className="text-red-600">{error}</p>}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// [OP-529] Nothing below the gate fetches while the module is off.
export default function AuditSamplingPage() {
  return (
    <ModuleGate moduleKey="audit">
      <AuditSamplingPageContent />
    </ModuleGate>
  );
}
