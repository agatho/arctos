"use client";

// [OP-531] Edit forms of the application detail page
// (/eam/applications/:id). The element form writes
// PUT /api/v1/eam/elements/:id (updateArchitectureElementSchema), the
// portfolio form PUT /api/v1/eam/applications/:id/portfolio
// (applicationPortfolioSchema). Both routes admit admin only; the page shows
// the forms to that role alone. The element form leaves empty optional
// fields as empty strings; the portfolio form sends null for an emptied
// field, which clears the column.

import { useState } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";

export interface ApplicationElement {
  id: string;
  name: string;
  description: string | null;
  department: string | null;
  criticality: string | null;
}

export interface ApplicationPortfolio {
  vendorName: string | null;
  version: string | null;
  licenseType: string | null;
  lifecycleStatus: string | null;
  timeClassification: string | null;
  dataClassification: string | null;
  plannedIntroduction: string | null;
  goLiveDate: string | null;
  plannedEol: string | null;
  businessValue: number | null;
  technicalCondition: number | null;
  annualCost: string | null;
  userCount: number | null;
  costCenter: string | null;
}

const CRITICALITIES = ["critical", "important", "normal", "low"] as const;
const LICENSE_TYPES = ["saas", "on_premise", "hybrid", "open_source"] as const;
const LIFECYCLE = [
  "planned",
  "active",
  "phase_out",
  "end_of_life",
  "retired",
] as const;
const TIME = ["tolerate", "invest", "migrate", "eliminate"] as const;
const CLASSIFICATIONS = [
  "public",
  "internal",
  "confidential",
  "restricted",
] as const;
const SCORES = ["1", "2", "3", "4", "5"] as const;

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";

export function ApplicationElementForm({
  element,
  onDone,
}: {
  element: ApplicationElement;
  onDone: (saved: boolean) => void | Promise<void>;
}) {
  const t = useTranslations("eam");
  const apiErrorMessage = useApiErrorMessage();
  const [name, setName] = useState(element.name);
  const [description, setDescription] = useState(element.description ?? "");
  const [department, setDepartment] = useState(element.department ?? "");
  const [criticality, setCriticality] = useState(
    element.criticality ?? "normal",
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/v1/eam/elements/${element.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          department: department.trim(),
          criticality,
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("applicationDetail.saveFailed"),
          ),
        );
        return;
      }
      await onDone(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim() && !saving) void save();
      }}
    >
      <label className="flex flex-col gap-1 text-sm">
        {t("applicationDetail.name")}
        <Input
          value={name}
          maxLength={500}
          required
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("applicationDetail.criticality")}
        <select
          className={SELECT_CLASS}
          value={criticality}
          onChange={(e) => setCriticality(e.target.value)}
        >
          {CRITICALITIES.map((c) => (
            <option key={c} value={c}>
              {t(`applicationDetail.criticalityValues.${c}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        {t("applicationDetail.description")}
        <Textarea
          value={description}
          rows={3}
          maxLength={5000}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("applicationDetail.department")}
        <Input
          value={department}
          maxLength={200}
          onChange={(e) => setDepartment(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-red-700 sm:col-span-2">
          {error}
        </p>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" size="sm" disabled={!name.trim() || saving}>
          {t("applicationDetail.save")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void onDone(false)}
        >
          {t("applicationDetail.cancel")}
        </Button>
      </div>
    </form>
  );
}

export function ApplicationPortfolioForm({
  elementId,
  portfolio,
  onDone,
}: {
  elementId: string;
  portfolio: ApplicationPortfolio | null;
  onDone: (saved: boolean) => void | Promise<void>;
}) {
  const tPortfolio = useTranslations("eam");
  const apiErrorMessage = useApiErrorMessage();
  const initial = (v: string | number | null | undefined) =>
    v == null ? "" : String(v);
  const [values, setValues] = useState<Record<string, string>>(() => ({
    vendorName: initial(portfolio?.vendorName),
    version: initial(portfolio?.version),
    licenseType: initial(portfolio?.licenseType),
    lifecycleStatus: initial(portfolio?.lifecycleStatus) || "active",
    timeClassification: initial(portfolio?.timeClassification),
    dataClassification: initial(portfolio?.dataClassification),
    plannedIntroduction: initial(portfolio?.plannedIntroduction),
    goLiveDate: initial(portfolio?.goLiveDate),
    plannedEol: initial(portfolio?.plannedEol),
    businessValue: initial(portfolio?.businessValue),
    technicalCondition: initial(portfolio?.technicalCondition),
    annualCost: initial(portfolio?.annualCost),
    userCount: initial(portfolio?.userCount),
    costCenter: initial(portfolio?.costCenter),
  }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (key: string, value: string) =>
    setValues((v) => ({ ...v, [key]: value }));

  const NUMBER_FIELDS = new Set([
    "businessValue",
    "technicalCondition",
    "annualCost",
    "userCount",
  ]);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      // An emptied field is sent as null, which clears the stored value.
      const body: Record<string, string | number | null> = {};
      for (const [key, raw] of Object.entries(values)) {
        const v = raw.trim();
        body[key] = v === "" ? null : NUMBER_FIELDS.has(key) ? Number(v) : v;
      }
      const res = await fetch(
        `/api/v1/eam/applications/${elementId}/portfolio`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            tPortfolio("applicationDetail.saveFailed"),
          ),
        );
        return;
      }
      await onDone(true);
    } finally {
      setSaving(false);
    }
  };

  const text = (key: string, label: string, max: number) => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <Input
        value={values[key]}
        maxLength={max}
        onChange={(e) => set(key, e.target.value)}
      />
    </label>
  );
  const date = (key: string, label: string) => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <Input
        type="date"
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
      />
    </label>
  );
  const select = (
    key: string,
    label: string,
    options: ReadonlyArray<readonly [string, string]>,
    optional = true,
  ) => (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <select
        className={SELECT_CLASS}
        value={values[key]}
        onChange={(e) => set(key, e.target.value)}
      >
        {optional && (
          <option value="">{tPortfolio("applicationDetail.none")}</option>
        )}
        {options.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <form
      className="grid gap-3 sm:grid-cols-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!saving) void save();
      }}
    >
      {text("vendorName", tPortfolio("applicationDetail.vendorName"), 500)}
      {text("version", tPortfolio("applicationDetail.version"), 100)}
      {select(
        "licenseType",
        tPortfolio("applicationDetail.licenseType"),
        LICENSE_TYPES.map((v) => [v, tPortfolio(`values.licenseType.${v}`)]),
      )}
      {select(
        "lifecycleStatus",
        tPortfolio("applicationDetail.lifecycleStatus"),
        LIFECYCLE.map((v) => [v, tPortfolio(`values.lifecycleStatus.${v}`)]),
        false,
      )}
      {select(
        "timeClassification",
        tPortfolio("portfolio.timeClassification"),
        TIME.map((v) => [v, tPortfolio(`portfolio.${v}`)]),
      )}
      {select(
        "dataClassification",
        tPortfolio("applicationDetail.dataClassification"),
        CLASSIFICATIONS.map((v) => [
          v,
          tPortfolio(`applicationDetail.classificationValues.${v}`),
        ]),
      )}
      {date(
        "plannedIntroduction",
        tPortfolio("applicationDetail.plannedIntroduction"),
      )}
      {date("goLiveDate", tPortfolio("applicationDetail.goLiveDate"))}
      {date("plannedEol", tPortfolio("portfolio.plannedEol"))}
      {select(
        "businessValue",
        tPortfolio("portfolio.businessValue"),
        SCORES.map((v) => [v, v]),
      )}
      {select(
        "technicalCondition",
        tPortfolio("portfolio.technicalCondition"),
        SCORES.map((v) => [v, v]),
      )}
      <label className="flex flex-col gap-1 text-sm">
        {tPortfolio("portfolio.annualCost")}
        <Input
          type="number"
          min={0}
          step="0.01"
          value={values.annualCost}
          onChange={(e) => set("annualCost", e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {tPortfolio("portfolio.userCount")}
        <Input
          type="number"
          min={0}
          step={1}
          value={values.userCount}
          onChange={(e) => set("userCount", e.target.value)}
        />
      </label>
      {text("costCenter", tPortfolio("applicationDetail.costCenter"), 100)}
      {error && (
        <p role="alert" className="text-sm text-red-700 sm:col-span-3">
          {error}
        </p>
      )}
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" size="sm" disabled={saving}>
          {tPortfolio("applicationDetail.save")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => void onDone(false)}
        >
          {tPortfolio("applicationDetail.cancel")}
        </Button>
      </div>
    </form>
  );
}
