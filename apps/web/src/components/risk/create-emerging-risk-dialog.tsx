"use client";

// [OP-517] "Add emerging risk" on the radar rendered a button without any
// handler. It now opens a dialog that posts to
// POST /api/v1/erm/emerging-risks (createEmergingRiskSchema) and is shown
// only to the roles that route admits.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// Roles of `withAuth(...)` on the POST route.
const CREATE_ROLES = ["admin", "risk_manager"] as const;

const CATEGORIES = [
  "strategic",
  "operational",
  "financial",
  "compliance",
  "cyber",
  "reputational",
  "esg",
] as const;
const TIME_HORIZONS = ["1y", "3y", "5y", "10y"] as const;
const IMPACTS = [
  "low",
  "moderate",
  "significant",
  "critical",
  "catastrophic",
] as const;
const TRENDS = ["increasing", "stable", "decreasing"] as const;

type TimeHorizon = (typeof TIME_HORIZONS)[number];
type Impact = (typeof IMPACTS)[number];
type Trend = (typeof TRENDS)[number];

const FIELD = "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

export function CreateEmergingRiskButton({
  onCreated,
}: {
  onCreated: () => void;
}) {
  const t = useTranslations("ermAdvanced");
  const riskT = useTranslations("risk");
  const label = useEnumLabel();
  const apiErrorMessage = useApiErrorMessage();
  const failure = async (res: Response, fallback: string) =>
    apiErrorMessage(await apiErrorFromResponse(res), fallback);
  const canCreate = useHasOrgRole(CREATE_ROLES);

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<string>("strategic");
  const [timeHorizon, setTimeHorizon] = useState<TimeHorizon>("3y");
  const [potentialImpact, setPotentialImpact] = useState<Impact>("moderate");
  const [probabilityTrend, setProbabilityTrend] = useState<Trend>("stable");
  const [description, setDescription] = useState("");
  const [monitoringTriggers, setMonitoringTriggers] = useState("");
  const [nextReviewDate, setNextReviewDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canCreate) return null;

  const openDialog = () => {
    setTitle("");
    setCategory("strategic");
    setTimeHorizon("3y");
    setPotentialImpact("moderate");
    setProbabilityTrend("stable");
    setDescription("");
    setMonitoringTriggers("");
    setNextReviewDate("");
    setError(null);
    setOpen(true);
  };

  const canSubmit = title.trim() !== "" && category !== "";

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/erm/emerging-risks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          category,
          timeHorizon,
          potentialImpact,
          probabilityTrend,
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(monitoringTriggers.trim()
            ? { monitoringTriggers: monitoringTriggers.trim() }
            : {}),
          ...(nextReviewDate ? { nextReviewDate } : {}),
        }),
      });
      if (!res.ok) {
        setError(await failure(res, t("emergingForm.failed")));
        return;
      }
      toast.success(t("emergingForm.created"));
      setOpen(false);
      onCreated();
    } catch {
      setError(t("emergingForm.failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button onClick={openDialog}>
        <Plus className="mr-2 h-4 w-4" />
        {t("addEmergingRisk")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("addEmergingRisk")}</DialogTitle>
            <DialogDescription>
              {t("emergingForm.description")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <label className="block text-sm font-medium text-gray-700">
              {t("emergingForm.title")}
              <input
                required
                value={title}
                maxLength={500}
                onChange={(e) => setTitle(e.target.value)}
                className={FIELD}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium text-gray-700">
                {t("category")}
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className={FIELD}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {enumLabel(riskT, "category", c)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-gray-700">
                {t("timeHorizon")}
                <select
                  value={timeHorizon}
                  onChange={(e) =>
                    setTimeHorizon(e.target.value as TimeHorizon)
                  }
                  className={FIELD}
                >
                  {TIME_HORIZONS.map((h) => (
                    <option key={h} value={h}>
                      {enumLabel(t, "timeHorizons", h)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-gray-700">
                {t("potentialImpact")}
                <select
                  value={potentialImpact}
                  onChange={(e) => setPotentialImpact(e.target.value as Impact)}
                  className={FIELD}
                >
                  {IMPACTS.map((i) => (
                    <option key={i} value={i}>
                      {label("severity", i)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-gray-700">
                {t("probabilityTrend")}
                <select
                  value={probabilityTrend}
                  onChange={(e) => setProbabilityTrend(e.target.value as Trend)}
                  className={FIELD}
                >
                  {TRENDS.map((tr) => (
                    <option key={tr} value={tr}>
                      {label("trend", tr)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block text-sm font-medium text-gray-700">
              {t("emergingForm.descriptionLabel")}
              <textarea
                value={description}
                rows={3}
                maxLength={5000}
                onChange={(e) => setDescription(e.target.value)}
                className={FIELD}
              />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              {t("emergingForm.monitoringTriggers")}
              <textarea
                value={monitoringTriggers}
                rows={2}
                maxLength={5000}
                onChange={(e) => setMonitoringTriggers(e.target.value)}
                className={FIELD}
              />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              {t("emergingForm.nextReviewDate")}
              <input
                type="date"
                value={nextReviewDate}
                onChange={(e) => setNextReviewDate(e.target.value)}
                className={FIELD}
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("emergingForm.cancel")}
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={!canSubmit || saving}
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {t("emergingForm.submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
