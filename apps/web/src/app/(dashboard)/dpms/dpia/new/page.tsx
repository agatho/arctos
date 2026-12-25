"use client";

import { useState, useId } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { ArrowLeft, Plus, X, Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Button } from "@/components/ui/button";

// `value` is sent to the API; `labelKey` is resolved against the "dpms"
// namespace at render time.
const LEGAL_BASES = [
  { value: "consent", labelKey: "dpiaForm.legalBases.consent" },
  { value: "contract", labelKey: "dpiaForm.legalBases.contract" },
  {
    value: "legal_obligation",
    labelKey: "dpiaForm.legalBases.legalObligation",
  },
  {
    value: "vital_interest",
    labelKey: "dpiaForm.legalBases.vitalInterest",
  },
  {
    value: "public_interest",
    labelKey: "dpiaForm.legalBases.publicInterest",
  },
  {
    value: "legitimate_interest",
    labelKey: "dpiaForm.legalBases.legitimateInterest",
  },
] as const;

interface Transfer {
  country: string;
  legalBasis: string;
  safeguards: string;
}

export default function DpiaNewPage() {
  return (
    <ModuleGate moduleKey="dpms">
      <ModuleTabNav />
      <DpiaNewInner />
    </ModuleGate>
  );
}

function DpiaNewInner() {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control
  // even when this component is rendered more than once on a page.
  const a11yId = useId();

  const t = useTranslations("dpms");
  const router = useRouter();
  const [saving, setSaving] = useState(false);

  // Form state
  const [title, setTitle] = useState("");
  const [systematicDescription, setSystematicDescription] = useState("");
  const [processingDescription, setProcessingDescription] = useState("");
  const [legalBasis, setLegalBasis] = useState("");
  const [necessityAssessment, setNecessityAssessment] = useState("");
  const [dpoConsultationRequired, setDpoConsultationRequired] = useState(false);
  const [retentionPeriod, setRetentionPeriod] = useState("");

  // Array fields
  const [dataCategories, setDataCategories] = useState<string[]>([]);
  const [dataCatInput, setDataCatInput] = useState("");
  const [dataSubjectCategories, setDataSubjectCategories] = useState<string[]>(
    [],
  );
  const [dataSubjInput, setDataSubjInput] = useState("");
  const [recipients, setRecipients] = useState<string[]>([]);
  const [recipientInput, setRecipientInput] = useState("");

  // Transfers
  const [transfers, setTransfers] = useState<Transfer[]>([]);

  const addTag = (
    list: string[],
    setList: (v: string[]) => void,
    input: string,
    setInput: (v: string) => void,
  ) => {
    const v = input.trim();
    if (v && !list.includes(v)) {
      setList([...list, v]);
      setInput("");
    }
  };

  const handleSubmit = async () => {
    if (!title.trim()) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        title: title.trim(),
        dpoConsultationRequired,
      };
      if (systematicDescription)
        body.systematicDescription = systematicDescription;
      if (processingDescription)
        body.processingDescription = processingDescription;
      if (legalBasis) body.legalBasis = legalBasis;
      if (necessityAssessment) body.necessityAssessment = necessityAssessment;
      if (retentionPeriod) body.retentionPeriod = retentionPeriod;
      if (dataCategories.length) body.dataCategories = dataCategories;
      if (dataSubjectCategories.length)
        body.dataSubjectCategories = dataSubjectCategories;
      if (recipients.length) body.recipients = recipients;
      if (transfers.length)
        body.thirdCountryTransfers = transfers.filter((tr) => tr.country);

      const res = await fetch("/api/v1/dpms/dpia", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const json = await res.json();
        router.push(`/dpms/dpia/${json.data.id}`);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push("/dpms/dpia")}
        >
          <ArrowLeft size={16} />
        </Button>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {t("dpia.create")}
          </h1>
          <p className="text-sm text-gray-500">{t("dpiaForm.subtitle")}</p>
        </div>
      </div>

      <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-6">
        {/* Title */}
        <div>
          <label
            htmlFor={`${a11yId}-dpia-title`}
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            {t("dpiaForm.titleLabel")}
          </label>
          <input
            id={`${a11yId}-dpia-title`}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("dpiaForm.titlePlaceholder")}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {/* Systematic Description */}
        <div>
          <label
            htmlFor={`${a11yId}-field`}
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            {t("dpiaFields.systematicDescription")}
          </label>
          <textarea
            id={`${a11yId}-field`}
            value={systematicDescription}
            onChange={(e) => setSystematicDescription(e.target.value)}
            rows={4}
            placeholder={t("dpiaForm.systematicPlaceholder")}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {/* Processing Description */}
        <div>
          <label
            htmlFor={`${a11yId}-processing-description`}
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            {t("dpiaFields.processingDescription")}
          </label>
          <textarea
            id={`${a11yId}-processing-description`}
            value={processingDescription}
            onChange={(e) => setProcessingDescription(e.target.value)}
            rows={3}
            placeholder={t("dpiaForm.processingPlaceholder")}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {/* Legal Basis */}
        <div>
          <label
            htmlFor={`${a11yId}-legal-basis`}
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            {t("dpiaFields.legalBasis")}
          </label>
          <select
            id={`${a11yId}-legal-basis`}
            value={legalBasis}
            onChange={(e) => setLegalBasis(e.target.value)}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
          >
            <option value="">{t("dpiaForm.selectPlaceholder")}</option>
            {LEGAL_BASES.map((b) => (
              <option key={b.value} value={b.value}>
                {t(b.labelKey)}
              </option>
            ))}
          </select>
        </div>

        {/* Necessity */}
        <div>
          <label
            htmlFor={`${a11yId}-field-2`}
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            {t("dpiaFields.necessity")}
          </label>
          <textarea
            id={`${a11yId}-field-2`}
            value={necessityAssessment}
            onChange={(e) => setNecessityAssessment(e.target.value)}
            rows={3}
            placeholder={t("dpiaForm.necessityPlaceholder")}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
          />
        </div>

        <div className="border-t border-gray-100 pt-4">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">
            {t("dpiaFields.dataSection")}
          </h3>

          {/* Data Categories */}
          <TagInput
            label={t("dpiaFields.dataCategories")}
            items={dataCategories}
            setItems={setDataCategories}
            input={dataCatInput}
            setInput={setDataCatInput}
            onAdd={() =>
              addTag(
                dataCategories,
                setDataCategories,
                dataCatInput,
                setDataCatInput,
              )
            }
            placeholder={t("dpiaForm.dataCategoriesPlaceholder")}
          />

          {/* Data Subject Categories */}
          <div className="mt-3">
            <TagInput
              label={t("dpiaFields.dataSubjectCategories")}
              items={dataSubjectCategories}
              setItems={setDataSubjectCategories}
              input={dataSubjInput}
              setInput={setDataSubjInput}
              onAdd={() =>
                addTag(
                  dataSubjectCategories,
                  setDataSubjectCategories,
                  dataSubjInput,
                  setDataSubjInput,
                )
              }
              placeholder={t("dpiaForm.dataSubjectsPlaceholder")}
            />
          </div>

          {/* Recipients */}
          <div className="mt-3">
            <TagInput
              label={t("dpiaFields.recipients")}
              items={recipients}
              setItems={setRecipients}
              input={recipientInput}
              setInput={setRecipientInput}
              onAdd={() =>
                addTag(
                  recipients,
                  setRecipients,
                  recipientInput,
                  setRecipientInput,
                )
              }
              placeholder={t("dpiaForm.recipientsPlaceholder")}
            />
          </div>
        </div>

        {/* Third Country Transfers */}
        <div className="border-t border-gray-100 pt-4">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">
            {t("dpiaFields.transfers")}
          </h3>
          {transfers.map((tr, i) => (
            <div key={i} className="flex gap-2 items-start mb-2">
              <input
                value={tr.country}
                onChange={(e) => {
                  const n = [...transfers];
                  n[i] = { ...n[i], country: e.target.value };
                  setTransfers(n);
                }}
                placeholder={t("dpiaFields.country")}
                className="flex-1 rounded-md border px-2 py-1 text-sm"
              />
              <input
                value={tr.legalBasis}
                onChange={(e) => {
                  const n = [...transfers];
                  n[i] = { ...n[i], legalBasis: e.target.value };
                  setTransfers(n);
                }}
                placeholder={t("dpiaFields.legalBasis")}
                className="flex-1 rounded-md border px-2 py-1 text-sm"
              />
              <input
                value={tr.safeguards}
                onChange={(e) => {
                  const n = [...transfers];
                  n[i] = { ...n[i], safeguards: e.target.value };
                  setTransfers(n);
                }}
                placeholder={t("dpiaFields.safeguards")}
                className="flex-1 rounded-md border px-2 py-1 text-sm"
              />
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  setTransfers(transfers.filter((_, j) => j !== i))
                }
              >
                <X size={12} />
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setTransfers([
                ...transfers,
                { country: "", legalBasis: "", safeguards: "" },
              ])
            }
          >
            <Plus size={12} className="mr-1" /> {t("dpiaFields.addTransfer")}
          </Button>
        </div>

        {/* Retention Period */}
        <div className="border-t border-gray-100 pt-4">
          <label
            htmlFor={`${a11yId}-retention-period`}
            className="block text-sm font-medium text-gray-700 mb-1"
          >
            {t("dpiaFields.retentionPeriod")}
          </label>
          <input
            id={`${a11yId}-retention-period`}
            value={retentionPeriod}
            onChange={(e) => setRetentionPeriod(e.target.value)}
            placeholder={t("dpiaForm.retentionPlaceholder")}
            className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
          />
        </div>

        {/* DPO Consultation Required */}
        <div className="border-t border-gray-100 pt-4">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={dpoConsultationRequired}
              onChange={(e) => setDpoConsultationRequired(e.target.checked)}
              className="h-4 w-4 rounded text-blue-600"
            />
            <span className="text-sm font-medium text-gray-700">
              {t("dpiaFields.dpoConsultationRequired")}
            </span>
          </label>
        </div>

        {/* Submit */}
        <div className="border-t border-gray-100 pt-4 flex justify-end gap-2">
          <Button variant="outline" onClick={() => router.push("/dpms/dpia")}>
            {t("dpiaFields.cancel")}
          </Button>
          <Button onClick={handleSubmit} disabled={saving || !title.trim()}>
            {saving ? (
              <Loader2 size={14} className="animate-spin mr-1" />
            ) : (
              <Plus size={14} className="mr-1" />
            )}
            {t("dpiaForm.submit")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function TagInput({
  label,
  items,
  setItems,
  input,
  setInput,
  onAdd,
  placeholder,
}: {
  label: string;
  items: string[];
  setItems: (v: string[]) => void;
  input: string;
  setInput: (v: string) => void;
  onAdd: () => void;
  placeholder: string;
}) {
  return (
    <div>
      <label className="block text-xs font-medium text-gray-500 mb-1">
        {label}
      </label>
      <div className="flex flex-wrap gap-1 mb-2">
        {items.map((item) => (
          <span
            key={item}
            className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full text-xs"
          >
            {item}
            <button
              type="button"
              onClick={() => setItems(items.filter((i) => i !== item))}
            >
              <X size={10} />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-1">
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              onAdd();
            }
          }}
          placeholder={placeholder}
          className="flex-1 rounded-md border border-gray-300 px-2 py-1 text-sm"
        />
        <Button size="sm" variant="outline" onClick={onAdd}>
          <Plus size={12} />
        </Button>
      </div>
    </div>
  );
}
