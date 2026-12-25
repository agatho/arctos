"use client";

// [OP-520] Create an academy course. The fields and choices are those of
// createAcademyCourseSchema; the enum options are read from the schema so
// the form cannot drift from it. POST /academy/courses admits admin only;
// the course list page shows the button to that role alone.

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
import { createAcademyCourseSchema } from "@grc/shared";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";

const COURSE_TYPES = createAcademyCourseSchema.shape.courseType.options;
type CourseLanguage = "de" | "en";

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";

/** An integer within [min, max] typed into a field, or null. */
function intInRange(raw: string, min: number, max: number): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

export function CourseCreateDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void | Promise<void>;
}) {
  const t = useTranslations("academy");
  const apiErrorMessage = useApiErrorMessage();
  const [title, setTitle] = useState("");
  const [courseType, setCourseType] = useState("");
  const [description, setDescription] = useState("");
  const [duration, setDuration] = useState("30");
  const [passingScore, setPassingScore] = useState("80");
  const [validityDays, setValidityDays] = useState("");
  const [language, setLanguage] = useState<CourseLanguage>("de");
  const [isMandatory, setIsMandatory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const durationNumber = intInRange(duration, 1, 600);
  const passingNumber = intInRange(passingScore, 1, 100);
  const validityNumber = intInRange(validityDays, 1, 3650);
  const validityOk = validityDays.trim() === "" || validityNumber !== null;
  const complete =
    title.trim() !== "" &&
    courseType !== "" &&
    durationNumber !== null &&
    passingNumber !== null &&
    validityOk;

  const reset = () => {
    setTitle("");
    setCourseType("");
    setDescription("");
    setDuration("30");
    setPassingScore("80");
    setValidityDays("");
    setLanguage("de");
    setIsMandatory(false);
    setError(null);
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/academy/courses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          courseType,
          ...(description.trim() ? { description: description.trim() } : {}),
          durationMinutes: durationNumber,
          passingScorePct: passingNumber,
          isMandatory,
          ...(validityNumber !== null ? { validityDays: validityNumber } : {}),
          language,
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("courseForm.createFailed"),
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
          <DialogTitle>{t("courseForm.title")}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete && !saving) void submit();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {t("courseForm.courseTitle")}
            <Input
              value={title}
              maxLength={500}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("courseForm.courseType")}
            <select
              className={SELECT_CLASS}
              value={courseType}
              required
              onChange={(e) => setCourseType(e.target.value)}
            >
              <option value="">{t("courseForm.choose")}</option>
              {COURSE_TYPES.map((c) => (
                <option key={c} value={c}>
                  {enumLabel(t, "courseTypes", c)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("courseForm.description")}
            <Textarea
              value={description}
              maxLength={10000}
              rows={3}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1 text-sm">
              {t("courseForm.durationMinutes")}
              <Input
                type="number"
                min={1}
                max={600}
                step={1}
                value={duration}
                required
                onChange={(e) => setDuration(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("courseForm.passingScorePct")}
              <Input
                type="number"
                min={1}
                max={100}
                step={1}
                value={passingScore}
                required
                onChange={(e) => setPassingScore(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("courseForm.validityDays")}
              <Input
                type="number"
                min={1}
                max={3650}
                step={1}
                value={validityDays}
                onChange={(e) => setValidityDays(e.target.value)}
              />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              {t("courseForm.language")}
              <select
                className={SELECT_CLASS}
                value={language}
                onChange={(e) => setLanguage(e.target.value as CourseLanguage)}
              >
                <option value="de">{t("courseForm.languages.de")}</option>
                <option value="en">{t("courseForm.languages.en")}</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm sm:mt-6">
              <input
                type="checkbox"
                checked={isMandatory}
                onChange={(e) => setIsMandatory(e.target.checked)}
              />
              {t("courseForm.isMandatory")}
            </label>
          </div>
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
              {t("courseForm.cancel")}
            </Button>
            <Button type="submit" disabled={saving || !complete}>
              {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("courseForm.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
