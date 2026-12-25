"use client";

// [OP-516] Create a retention schedule. "Add schedule" on the retention page
// had no handler although POST /dpms/retention-schedules (admin, dpo) exists.
// The fields and choices are those of createRetentionScheduleSchema; the
// enum options are read from the schema so the form cannot drift from it.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createRetentionScheduleSchema } from "@grc/shared";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";

const DATA_CATEGORIES =
  createRetentionScheduleSchema.shape.dataCategory.options;
const START_EVENTS =
  createRetentionScheduleSchema.shape.retentionStartEvent.options;
const DELETION_METHODS =
  createRetentionScheduleSchema.shape.deletionMethod.options;

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";

export function RetentionScheduleDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void | Promise<void>;
}) {
  const t = useTranslations("dpmsAdvanced");
  const apiErrorMessage = useApiErrorMessage();
  const [name, setName] = useState("");
  const [dataCategory, setDataCategory] = useState("");
  const [months, setMonths] = useState("");
  const [startEvent, setStartEvent] = useState("");
  const [deletionMethod, setDeletionMethod] = useState("");
  const [legalBasis, setLegalBasis] = useState("");
  const [department, setDepartment] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const monthsNumber = Number(months);
  const monthsValid =
    months.trim() !== "" &&
    Number.isInteger(monthsNumber) &&
    monthsNumber >= 1 &&
    monthsNumber <= 1200;
  const complete =
    name.trim() !== "" &&
    dataCategory !== "" &&
    startEvent !== "" &&
    deletionMethod !== "" &&
    monthsValid;

  const reset = () => {
    setName("");
    setDataCategory("");
    setMonths("");
    setStartEvent("");
    setDeletionMethod("");
    setLegalBasis("");
    setDepartment("");
    setError(null);
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/dpms/retention-schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          dataCategory,
          retentionPeriodMonths: monthsNumber,
          retentionStartEvent: startEvent,
          deletionMethod,
          ...(legalBasis.trim()
            ? { legalBasisReference: legalBasis.trim() }
            : {}),
          ...(department.trim()
            ? { responsibleDepartment: department.trim() }
            : {}),
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("retentionForm.createFailed"),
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
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("retentionForm.title")}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete && !saving) void submit();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {t("retentionForm.name")}
            <Input
              value={name}
              maxLength={500}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("retentionForm.dataCategory")}
            <select
              className={SELECT_CLASS}
              value={dataCategory}
              required
              onChange={(e) => setDataCategory(e.target.value)}
            >
              <option value="">{t("retentionForm.choose")}</option>
              {DATA_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {enumLabel(t, "retentionCategory", c)}
                </option>
              ))}
            </select>
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              {t("retentionForm.retentionPeriodMonths")}
              <Input
                type="number"
                min={1}
                max={1200}
                step={1}
                value={months}
                required
                onChange={(e) => setMonths(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("retentionForm.retentionStartEvent")}
              <select
                className={SELECT_CLASS}
                value={startEvent}
                required
                onChange={(e) => setStartEvent(e.target.value)}
              >
                <option value="">{t("retentionForm.choose")}</option>
                {START_EVENTS.map((ev) => (
                  <option key={ev} value={ev}>
                    {enumLabel(t, "retentionStartEvent", ev)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            {t("retentionForm.deletionMethod")}
            <select
              className={SELECT_CLASS}
              value={deletionMethod}
              required
              onChange={(e) => setDeletionMethod(e.target.value)}
            >
              <option value="">{t("retentionForm.choose")}</option>
              {DELETION_METHODS.map((m) => (
                <option key={m} value={m}>
                  {enumLabel(t, "deletionMethod", m)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("retentionForm.legalBasisReference")}
            <Input
              value={legalBasis}
              maxLength={500}
              onChange={(e) => setLegalBasis(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("retentionForm.responsibleDepartment")}
            <Input
              value={department}
              maxLength={200}
              onChange={(e) => setDepartment(e.target.value)}
            />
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
              {t("retentionForm.cancel")}
            </Button>
            <Button type="submit" disabled={saving || !complete}>
              {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("retentionForm.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
