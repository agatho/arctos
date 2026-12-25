"use client";

// [OP-520] Create or edit a data residency rule (POST
// /data-sovereignty/residency-rules, PATCH .../residency-rules/:id, both
// withAuth("admin")). Fields and choices are those of
// createDataResidencyRuleSchema; `conditionsJson` is not edited here and a
// PATCH leaves it untouched. The update schema cannot clear
// `complianceFramework`, so an edit does not offer "none" once one is set.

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
import {
  complianceFrameworkTagValues,
  dataRegionCodeValues,
  residencyRuleTypeValues,
} from "@grc/shared";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";
const VIOLATION_ACTIONS = ["block", "warn", "log"] as const;

export interface ResidencyRuleRecord {
  id: string;
  name: string;
  ruleType: string;
  description: string | null;
  allowedRegions: string[] | null;
  deniedRegions: string[] | null;
  complianceFramework: string | null;
  isEnforced: boolean;
  violationAction: string;
}

function toggle(list: string[], value: string, on: boolean): string[] {
  return on
    ? [...list.filter((v) => v !== value), value]
    : list.filter((v) => v !== value);
}

export function ResidencyRuleDialog({
  rule,
  onClose,
  onSaved,
}: {
  /** The rule to edit; `null` creates a new one. */
  rule: ResidencyRuleRecord | null;
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const t = useTranslations("dataSovereignty");
  const apiErrorMessage = useApiErrorMessage();
  const [name, setName] = useState(rule?.name ?? "");
  const [ruleType, setRuleType] = useState(rule?.ruleType ?? "");
  const [description, setDescription] = useState(rule?.description ?? "");
  const [allowed, setAllowed] = useState<string[]>(rule?.allowedRegions ?? []);
  const [denied, setDenied] = useState<string[]>(rule?.deniedRegions ?? []);
  const [framework, setFramework] = useState(rule?.complianceFramework ?? "");
  const [isEnforced, setIsEnforced] = useState(rule?.isEnforced ?? true);
  const [violationAction, setViolationAction] = useState(
    rule?.violationAction ?? "block",
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const complete = name.trim() !== "" && ruleType !== "";

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        name: name.trim(),
        ruleType,
        description: description.trim(),
        allowedRegions: allowed,
        deniedRegions: denied,
        isEnforced,
        violationAction,
      };
      if (framework) body.complianceFramework = framework;
      const res = await fetch(
        rule
          ? `/api/v1/data-sovereignty/residency-rules/${rule.id}`
          : "/api/v1/data-sovereignty/residency-rules",
        {
          method: rule ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("residencyRules.form.saveFailed"),
          ),
        );
        return;
      }
      onClose();
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  const regionBoxes = (
    legend: string,
    list: string[],
    set: (next: string[]) => void,
  ) => (
    <fieldset className="text-sm">
      <legend className="mb-1 font-medium">{legend}</legend>
      <div className="grid grid-cols-2 gap-1">
        {dataRegionCodeValues.map((code) => (
          <label key={code} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={list.includes(code)}
              onChange={(e) => set(toggle(list, code, e.target.checked))}
            />
            {enumLabel(t, "regionCodes", code)}
          </label>
        ))}
      </div>
    </fieldset>
  );

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {rule
              ? t("residencyRules.form.editTitle")
              : t("residencyRules.form.createTitle")}
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete && !saving) void submit();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            {t("name")}
            <Input
              value={name}
              maxLength={300}
              required
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              {t("residencyRules.ruleType")}
              <select
                className={SELECT_CLASS}
                value={ruleType}
                required
                onChange={(e) => setRuleType(e.target.value)}
              >
                <option value="">{t("residencyRules.form.choose")}</option>
                {residencyRuleTypeValues.map((v) => (
                  <option key={v} value={v}>
                    {enumLabel(t, "ruleTypes", v)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("residencyRules.complianceFramework")}
              <select
                className={SELECT_CLASS}
                value={framework}
                onChange={(e) => setFramework(e.target.value)}
              >
                {!rule?.complianceFramework && (
                  <option value="">{t("residencyRules.form.none")}</option>
                )}
                {complianceFrameworkTagValues.map((v) => (
                  <option key={v} value={v}>
                    {enumLabel(t, "complianceFrameworks", v)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("residencyRules.violationAction")}
              <select
                className={SELECT_CLASS}
                value={violationAction}
                onChange={(e) => setViolationAction(e.target.value)}
              >
                {VIOLATION_ACTIONS.map((v) => (
                  <option key={v} value={v}>
                    {enumLabel(t, "violationActions", v)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 pt-6 text-sm">
              <input
                type="checkbox"
                checked={isEnforced}
                onChange={(e) => setIsEnforced(e.target.checked)}
              />
              {t("residencyRules.enforced")}
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            {t("residencyRules.form.description")}
            <Textarea
              rows={3}
              maxLength={5000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            {regionBoxes(
              t("residencyRules.allowedRegions"),
              allowed,
              setAllowed,
            )}
            {regionBoxes(t("residencyRules.deniedRegions"), denied, setDenied)}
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
              onClick={onClose}
            >
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={saving || !complete}>
              {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
              {rule
                ? t("residencyRules.form.save")
                : t("residencyRules.form.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
