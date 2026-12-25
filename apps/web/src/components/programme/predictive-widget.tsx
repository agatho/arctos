"use client";

// [OP-423] Texts were hard-coded (the default locale is English); they come from `programme.predictiveWidget` now.

import { useEffect, useState, useId } from "react";
import { useTranslations } from "next-intl";
import { useDateFormat } from "@/lib/format-date";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, TrendingUp, AlertTriangle, CheckCircle2 } from "lucide-react";

interface PredictiveData {
  velocity: {
    /** Active velocity window in days — min(60, project age) */
    windowDays?: number;
    /** Project age in days since startedAt/createdAt */
    ageDays?: number;
    /** True if the project is younger than 14 days — forecast unreliable */
    isCalibrating?: boolean;
    /** Items completed in the velocity window (new name) */
    completedItemsInWindow?: number;
    /** Backwards-compat alias for completedItemsInWindow */
    completedItemsLast60d: number;
    itemsPerDay: number;
    health: "healthy" | "slow" | "very_slow" | "stalled";
  };
  backlog: {
    remainingSteps: number;
    remainingSubtasks: number;
    totalRemaining: number;
  };
  prediction: {
    predictedDaysRemaining: number | null;
    predictedCompletionDate: string | null;
    probabilityOfHittingTarget: number | null;
  };
  whatIf: {
    shiftDays: number;
    shiftedCompletionDate: string | null;
  };
  journey: {
    targetCompletionDate: string | null;
  };
}

const HEALTH_COLORS = {
  healthy: "text-emerald-700",
  slow: "text-amber-700",
  very_slow: "text-orange-700",
  stalled: "text-red-700",
};

const HEALTH_VALUES: readonly string[] = [
  "healthy",
  "slow",
  "very_slow",
  "stalled",
];

export function PredictiveWidget({ journeyId }: { journeyId: string }) {
  const t = useTranslations("programme.predictiveWidget");
  const { formatDay, formatNumber } = useDateFormat();
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control
  // even when this component is rendered more than once on a page.
  const a11yId = useId();

  const [data, setData] = useState<PredictiveData | null>(null);
  const [shiftDays, setShiftDays] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const r = await fetch(
          `/api/v1/programmes/journeys/${journeyId}/predictive?shiftDays=${shiftDays}`,
        );
        if (r.ok) {
          const j = await r.json();
          setData(j.data);
        }
      } catch {
        // [WP12 · S12-21] Deliberately silent: this is a best-effort prefetch
        // for a picker. A failure leaves the list empty, which the component
        // already renders as "no entries"; surfacing a toast here would fire
        // on every transient network blip while the dialog is opening.
      }
      setLoading(false);
    })();
  }, [journeyId, shiftDays]);

  if (loading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("title")}</CardTitle>
        </CardHeader>
        <CardContent>
          <Loader2 className="size-4 animate-spin" />
        </CardContent>
      </Card>
    );
  }
  if (!data) return null;

  const prob = data.prediction.probabilityOfHittingTarget;
  const probColor =
    prob == null
      ? "text-slate-500"
      : prob >= 70
        ? "text-emerald-700"
        : prob >= 40
          ? "text-amber-700"
          : "text-red-700";

  const windowDays = data.velocity.windowDays ?? 60;
  const ageDays = data.velocity.ageDays;
  const isCalibrating = data.velocity.isCalibrating ?? false;
  const health = data.velocity.health;
  const healthLabel = HEALTH_VALUES.includes(health)
    ? t(`health.${health}`)
    : health;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <TrendingUp className="size-4" />
          {t("title")}
          {isCalibrating && (
            <span className="ml-2 inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
              <AlertTriangle className="size-3" />
              {t("calibrating")}
            </span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {isCalibrating && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
            {ageDays == null
              ? t("calibratingNoticeUnknownAge")
              : t("calibratingNotice", { days: ageDays })}
          </div>
        )}
        <div className="grid grid-cols-3 gap-3">
          <div>
            <div className="text-xs text-slate-500">
              {t("velocity", { days: windowDays })}
            </div>
            <div
              className={`text-lg font-semibold ${HEALTH_COLORS[data.velocity.health]}`}
            >
              {/* [OP-511] "0.15/Tag" in the German interface */}
              {t("itemsPerDay", {
                count: formatNumber(data.velocity.itemsPerDay, {
                  maximumFractionDigits: 2,
                }),
              })}
            </div>
            <div className="text-xs text-slate-500">{healthLabel}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              {t("remainingBacklog")}
            </div>
            <div className="text-lg font-semibold">
              {data.backlog.totalRemaining}
            </div>
            <div className="text-xs text-slate-500">
              {t("backlogBreakdown", {
                steps: data.backlog.remainingSteps,
                subtasks: data.backlog.remainingSubtasks,
              })}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">
              {t("expectedCompletion")}
            </div>
            <div className="text-lg font-semibold">
              {formatDay(data.prediction.predictedCompletionDate)}
            </div>
            <div className="text-xs text-slate-500">
              {t("daysRemaining", {
                days: data.prediction.predictedDaysRemaining ?? "—",
              })}
            </div>
          </div>
        </div>

        {data.journey.targetCompletionDate && (
          <div className="rounded-md border border-slate-200 p-3 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs text-slate-500">
                  {t("probability", {
                    date: formatDay(data.journey.targetCompletionDate),
                  })}
                </div>
                <div className={`text-2xl font-semibold ${probColor}`}>
                  {prob == null
                    ? "—"
                    : formatNumber(prob / 100, { style: "percent" })}
                </div>
              </div>
              {prob != null &&
                (prob >= 70 ? (
                  <CheckCircle2 className="size-8 text-emerald-600" />
                ) : (
                  <AlertTriangle className="size-8 text-amber-600" />
                ))}
            </div>
          </div>
        )}

        <div>
          <label
            htmlFor={`${a11yId}-what-if-delay-days`}
            className="text-xs text-slate-500"
          >
            {t("whatIfLabel")}
          </label>
          <div className="mt-1 flex items-center gap-3">
            <input
              id={`${a11yId}-what-if-delay-days`}
              type="range"
              min="-30"
              max="90"
              step="7"
              value={shiftDays}
              onChange={(e) => setShiftDays(parseInt(e.target.value, 10))}
              className="flex-1"
            />
            <span className="font-mono text-sm">
              {shiftDays > 0 ? "+" : ""}
              {t("shiftDays", { days: shiftDays })}
            </span>
          </div>
          {shiftDays !== 0 && data.whatIf.shiftedCompletionDate && (
            <div className="mt-2 text-xs text-slate-600">
              {t.rich("newDate", {
                date: data.whatIf.shiftedCompletionDate,
                strong: (chunks) => <strong>{chunks}</strong>,
              })}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
