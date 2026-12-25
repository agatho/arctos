"use client";

// [OP-519] Report a data breach. "Report breach" on the breach list led to
// /dpms/breaches/new, which no page serves: the detail page read "new" as
// an id and answered "breach not found". POST /dpms/breaches (admin, dpo)
// existed. The fields are those of createDataBreachSchema that are known
// when a breach is first reported; the rest is completed on the detail page.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";

const SEVERITIES = ["low", "medium", "high", "critical"] as const;

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";

/** `YYYY-MM-DDTHH:mm` in local time, the value format of datetime-local. */
function localDateTimeValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

export function BreachCreateDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: string) => void | Promise<void>;
}) {
  const t = useTranslations("dpms");
  const apiErrorMessage = useApiErrorMessage();
  const [title, setTitle] = useState("");
  const [severity, setSeverity] = useState<string>("medium");
  // The latest selectable time, taken when the form is (re)opened; a
  // breach cannot have been detected in the future.
  const [latest, setLatest] = useState(() => localDateTimeValue(new Date()));
  const [detectedAt, setDetectedAt] = useState(latest);
  const [description, setDescription] = useState("");
  const [records, setRecords] = useState("");
  const [containment, setContainment] = useState("");
  const [dpaRequired, setDpaRequired] = useState(true);
  const [individualsRequired, setIndividualsRequired] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const detected = new Date(detectedAt);
  const detectedValid = detectedAt !== "" && !Number.isNaN(detected.getTime());
  const recordsNumber = Number(records);
  const recordsValid =
    records.trim() === "" ||
    (Number.isInteger(recordsNumber) && recordsNumber >= 0);
  const complete = title.trim() !== "" && detectedValid && recordsValid;

  const reset = () => {
    setTitle("");
    setSeverity("medium");
    const now = localDateTimeValue(new Date());
    setLatest(now);
    setDetectedAt(now);
    setDescription("");
    setRecords("");
    setContainment("");
    setDpaRequired(true);
    setIndividualsRequired(false);
    setError(null);
  };

  const submit = async () => {
    if (detected.getTime() > Date.now() + 60_000) {
      setError(t("breaches.createForm.detectedInFuture"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/dpms/breaches", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          severity,
          detectedAt: detected.toISOString(),
          isDpaNotificationRequired: dpaRequired,
          isIndividualNotificationRequired: individualsRequired,
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(records.trim() !== ""
            ? { estimatedRecordsAffected: recordsNumber }
            : {}),
          ...(containment.trim()
            ? { containmentMeasures: containment.trim() }
            : {}),
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("breaches.createForm.createFailed"),
          ),
        );
        return;
      }
      const json = (await res.json()) as { data?: { id?: string } };
      reset();
      onOpenChange(false);
      if (json.data?.id) await onCreated(json.data.id);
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
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("breaches.createForm.title")}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete && !saving) void submit();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {t("breaches.titleField")}
            <Input
              value={title}
              maxLength={500}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              {t("breaches.severity")}
              <select
                className={SELECT_CLASS}
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
              >
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {t(`breaches.severity_${s}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("breaches.createForm.detectedAt")}
              <Input
                type="datetime-local"
                value={detectedAt}
                max={latest}
                required
                onChange={(e) => setDetectedAt(e.target.value)}
              />
            </label>
          </div>
          <p className="text-xs text-gray-500">
            {t("breaches.createForm.detectedAtHint")}
          </p>
          <label className="flex flex-col gap-1 text-sm">
            {t("breaches.description")}
            <Textarea
              value={description}
              rows={3}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("breaches.estimatedRecords")}
            <Input
              type="number"
              min={0}
              step={1}
              value={records}
              onChange={(e) => setRecords(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("breaches.containment")}
            <Textarea
              value={containment}
              rows={2}
              onChange={(e) => setContainment(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={dpaRequired}
              onChange={(e) => setDpaRequired(e.target.checked)}
            />
            {t("breaches.dpaRequired")}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={individualsRequired}
              onChange={(e) => setIndividualsRequired(e.target.checked)}
            />
            {t("breaches.individualsRequired")}
          </label>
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
              {t("breaches.createForm.cancel")}
            </Button>
            <Button type="submit" disabled={saving || !complete}>
              {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("breaches.createForm.submit")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
