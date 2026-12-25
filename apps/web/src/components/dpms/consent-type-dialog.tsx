"use client";

// [OP-516] Create a consent type. The consent page only listed them although
// POST /dpms/consent-types (admin, dpo) exists. Fields and choices are those
// of createConsentTypeSchema; the legal requirements start at the schema's
// defaults (granular and withdrawable on, age check and double opt-in off).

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
import { createConsentTypeSchema } from "@grc/shared";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";

const PURPOSES = createConsentTypeSchema.shape.purpose.options;
const COLLECTION_POINTS = createConsentTypeSchema.shape.collectionPoint.options;

const REQUIREMENT_KEYS = [
  "granular",
  "withdrawable",
  "ageVerification",
  "doubleOptIn",
] as const;
type RequirementKey = (typeof REQUIREMENT_KEYS)[number];

const DEFAULT_REQUIREMENTS: Record<RequirementKey, boolean> = {
  granular: true,
  withdrawable: true,
  ageVerification: false,
  doubleOptIn: false,
};

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";

export function ConsentTypeDialog({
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
  const [purpose, setPurpose] = useState("");
  const [collectionPoint, setCollectionPoint] = useState("");
  const [description, setDescription] = useState("");
  const [requirements, setRequirements] = useState(DEFAULT_REQUIREMENTS);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const complete =
    name.trim() !== "" && purpose !== "" && collectionPoint !== "";

  const reset = () => {
    setName("");
    setPurpose("");
    setCollectionPoint("");
    setDescription("");
    setRequirements(DEFAULT_REQUIREMENTS);
    setError(null);
  };

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/dpms/consent-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          purpose,
          collectionPoint,
          ...(description.trim() ? { description: description.trim() } : {}),
          legalRequirements: requirements,
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("consentForm.createFailed"),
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
          <DialogTitle>{t("consentForm.title")}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete && !saving) void submit();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {t("consentForm.name")}
            <Input
              value={name}
              maxLength={500}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              {t("consentForm.purpose")}
              <select
                className={SELECT_CLASS}
                value={purpose}
                required
                onChange={(e) => setPurpose(e.target.value)}
              >
                <option value="">{t("consentForm.choose")}</option>
                {PURPOSES.map((p) => (
                  <option key={p} value={p}>
                    {enumLabel(t, "consentPurpose", p)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("consentForm.collectionPoint")}
              <select
                className={SELECT_CLASS}
                value={collectionPoint}
                required
                onChange={(e) => setCollectionPoint(e.target.value)}
              >
                <option value="">{t("consentForm.choose")}</option>
                {COLLECTION_POINTS.map((c) => (
                  <option key={c} value={c}>
                    {enumLabel(t, "collectionPoint", c)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            {t("consentForm.description")}
            <Textarea
              rows={3}
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <fieldset className="space-y-1 text-sm">
            <legend className="mb-1 font-medium">
              {t("consentForm.legalRequirements")}
            </legend>
            {REQUIREMENT_KEYS.map((key) => (
              <label key={key} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={requirements[key]}
                  onChange={(e) =>
                    setRequirements((prev) => ({
                      ...prev,
                      [key]: e.target.checked,
                    }))
                  }
                />
                {t(`consentForm.requirement.${key}`)}
              </label>
            ))}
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
              {t("consentForm.cancel")}
            </Button>
            <Button type="submit" disabled={saving || !complete}>
              {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("consentForm.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
