"use client";

// [OP-405] Results of a simulation run: value at risk, the annual loss
// distribution (mean, 5 %, median, 95 %) with a histogram, and the mean
// number of loss events; for a failed run, the reason.

import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";

interface ResultRow {
  metricKey: string;
  metricName: string;
  meanValue: string | null;
  medianValue: string | null;
  p5Value: string | null;
  p95Value: string | null;
  histogramJson: Array<{ from: number; to: number; count: number }> | null;
  unit: string | null;
}

interface RunDetail {
  status: string;
  errorMessage: string | null;
  confidenceLevel: string | null;
  results: ResultRow[];
}

export function SimulationRunResults({ runId }: { runId: string }) {
  const t = useTranslations("simulations.results");
  const locale = useLocale();
  const q = useQuery<RunDetail>({
    queryKey: ["simulations", "run", runId],
    queryFn: async () => {
      const res = await fetch(`/api/v1/simulations/runs/${runId}`);
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as RunDetail;
    },
  });
  if (!q.data) return null;
  const d = q.data;
  if (d.status === "failed") {
    return (
      <p className="mt-2 text-xs text-red-700">
        {t("failed")}: {d.errorMessage ?? "–"}
      </p>
    );
  }
  if (d.status !== "completed") {
    return <p className="mt-2 text-xs text-gray-500">{t("pending")}</p>;
  }

  const by = new Map(d.results.map((r) => [r.metricKey, r]));
  const loss = by.get("annual_loss");
  const events = by.get("event_count");
  const varRow = by.get("value_at_risk");
  const money = (v: string | null | undefined, unit: string | null) =>
    v === null || v === undefined
      ? "–"
      : `${Number(v).toLocaleString(locale, { maximumFractionDigits: 0 })}${unit ? ` ${unit}` : ""}`;
  const bins = loss?.histogramJson ?? [];
  const top = Math.max(1, ...bins.map((b) => b.count));

  return (
    <div className="mt-3 space-y-3 rounded border border-gray-100 bg-gray-50 p-3 text-sm">
      <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <Figure
          label={t("valueAtRisk", { level: Number(d.confidenceLevel ?? 95) })}
          value={money(varRow?.meanValue, varRow?.unit ?? null)}
          strong
        />
        <Figure
          label={t("mean")}
          value={money(loss?.meanValue, loss?.unit ?? null)}
        />
        <Figure
          label={t("p5")}
          value={money(loss?.p5Value, loss?.unit ?? null)}
        />
        <Figure
          label={t("median")}
          value={money(loss?.medianValue, loss?.unit ?? null)}
        />
        <Figure
          label={t("p95")}
          value={money(loss?.p95Value, loss?.unit ?? null)}
        />
        <Figure
          label={t("events")}
          value={
            events?.meanValue
              ? Number(events.meanValue).toLocaleString(locale, {
                  maximumFractionDigits: 2,
                })
              : "–"
          }
        />
      </div>
      {bins.length > 0 && (
        <div>
          <p className="mb-1 text-xs text-gray-500">{t("distribution")}</p>
          <div className="flex h-16 items-end gap-px" aria-hidden="true">
            {bins.map((b, i) => (
              <div
                key={i}
                className="flex-1 bg-blue-400"
                style={{ height: `${(b.count / top) * 100}%` }}
                title={`${money(String(b.from), null)} – ${money(String(b.to), null)}: ${b.count}`}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Figure({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div>
      <p className="text-xs text-gray-500">{label}</p>
      <p className={strong ? "font-semibold" : ""}>{value}</p>
    </div>
  );
}
