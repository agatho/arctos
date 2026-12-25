"use client";

// [OP-520] Start a maturity assessment. The fields are those of
// createMaturityAssessmentSchema (module, assessment period, criteria
// scores); the module options are read from the shared enum so the form
// cannot drift from it. POST /maturity/assessments admits admin,
// risk_manager and auditor; the list page shows the button to those roles.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { maturityModuleKeyValues } from "@grc/shared";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";
const MAX_CRITERIA = 100;

interface CriterionDraft {
  name: string;
  score: string;
  notes: string;
}

/** A score in [0, 5] typed into a field, or null. */
function parseScore(raw: string): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 && n <= 5 ? n : null;
}

/** A `YYYY-MM-DD` day from a date input as the ISO datetime the API wants. */
const dayToIso = (day: string) => `${day}T00:00:00.000Z`;

export function AssessmentCreateDialog({
  open,
  onOpenChange,
  onCreated,
  defaultModuleKey,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void | Promise<void>;
  defaultModuleKey: string;
}) {
  const t = useTranslations("benchmarking");
  const apiErrorMessage = useApiErrorMessage();
  const [moduleKey, setModuleKey] = useState(defaultModuleKey);
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [criteria, setCriteria] = useState<CriterionDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const periodOk = !periodStart || !periodEnd || periodStart <= periodEnd;
  const criteriaOk = criteria.every(
    (c) => c.name.trim() !== "" && parseScore(c.score) !== null,
  );
  const complete = moduleKey !== "" && periodOk && criteriaOk;

  const reset = () => {
    setModuleKey(defaultModuleKey);
    setPeriodStart("");
    setPeriodEnd("");
    setCriteria([]);
    setError(null);
  };

  const updateCriterion = (index: number, patch: Partial<CriterionDraft>) =>
    setCriteria((list) =>
      list.map((c, i) => (i === index ? { ...c, ...patch } : c)),
    );

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/maturity/assessments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moduleKey,
          ...(periodStart ? { periodStart: dayToIso(periodStart) } : {}),
          ...(periodEnd ? { periodEnd: dayToIso(periodEnd) } : {}),
          criteriaScores: criteria.map((c, i) => ({
            criterionId: `C${i + 1}`,
            criterionName: c.name.trim(),
            score: parseScore(c.score),
            ...(c.notes.trim() ? { notes: c.notes.trim() } : {}),
          })),
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("assessmentForm.createFailed"),
          ),
        );
        return;
      }
      reset();
      onOpenChange(false);
      await onCreated();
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
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("assessmentForm.title")}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete && !saving) void submit();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {t("assessmentForm.module")}
            <select
              className={SELECT_CLASS}
              value={moduleKey}
              required
              onChange={(e) => setModuleKey(e.target.value)}
            >
              <option value="">{t("assessmentForm.choose")}</option>
              {maturityModuleKeyValues.map((m) => (
                <option key={m} value={m}>
                  {enumLabel(t, "moduleKeys", m)}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              {t("assessmentForm.periodStart")}
              <Input
                type="date"
                value={periodStart}
                onChange={(e) => setPeriodStart(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("assessmentForm.periodEnd")}
              <Input
                type="date"
                value={periodEnd}
                onChange={(e) => setPeriodEnd(e.target.value)}
              />
            </label>
          </div>
          {!periodOk && (
            <p className="text-sm text-red-700">
              {t("assessmentForm.periodInvalid")}
            </p>
          )}

          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">
              {t("assessmentForm.criteria")}
            </legend>
            {criteria.length === 0 && (
              <p className="text-xs text-muted-foreground">
                {t("assessmentForm.criteriaHint")}
              </p>
            )}
            {criteria.map((c, i) => (
              <div
                key={i}
                className="grid items-end gap-2 sm:grid-cols-[1fr_6rem_1fr_auto]"
              >
                <label className="flex flex-col gap-1 text-xs">
                  {t("assessmentForm.criterionName", { n: i + 1 })}
                  <Input
                    value={c.name}
                    maxLength={300}
                    required
                    onChange={(e) =>
                      updateCriterion(i, { name: e.target.value })
                    }
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  {t("assessmentForm.criterionScore", { n: i + 1 })}
                  <Input
                    type="number"
                    min={0}
                    max={5}
                    step={0.5}
                    value={c.score}
                    required
                    onChange={(e) =>
                      updateCriterion(i, { score: e.target.value })
                    }
                  />
                </label>
                <label className="flex flex-col gap-1 text-xs">
                  {t("assessmentForm.criterionNotes", { n: i + 1 })}
                  <Input
                    value={c.notes}
                    maxLength={2000}
                    onChange={(e) =>
                      updateCriterion(i, { notes: e.target.value })
                    }
                  />
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("assessmentForm.removeCriterion", {
                    n: i + 1,
                  })}
                  onClick={() =>
                    setCriteria((list) => list.filter((_, j) => j !== i))
                  }
                >
                  <Trash2 size={14} />
                </Button>
              </div>
            ))}
            <div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={criteria.length >= MAX_CRITERIA}
                onClick={() =>
                  setCriteria((list) => [
                    ...list,
                    { name: "", score: "", notes: "" },
                  ])
                }
              >
                <Plus size={14} className="mr-1" />
                {t("assessmentForm.addCriterion")}
              </Button>
            </div>
          </fieldset>

          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => {
                reset();
                onOpenChange(false);
              }}
            >
              {t("assessmentForm.cancel")}
            </Button>
            <Button type="submit" disabled={saving || !complete}>
              {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("assessmentForm.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
