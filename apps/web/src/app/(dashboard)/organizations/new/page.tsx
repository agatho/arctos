"use client";

// [OP-424] Texts were hard-coded (the default locale is English); they come from `admin.organizationNewPage` now.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  Plus,
  X,
  Building2,
  MapPin,
  Briefcase,
  Shield,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { enumLabel } from "@/lib/enum-label";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

const STEPS = [
  { key: "basic", icon: Building2 },
  { key: "address", icon: MapPin },
  { key: "identifiers", icon: Shield },
  { key: "classification", icon: Briefcase },
  { key: "compliance", icon: Shield },
  { key: "contacts", icon: Users },
] as const;

type StepKey = (typeof STEPS)[number]["key"];

// ISO 3166-1 alpha-2 codes; the visible names come from Intl.DisplayNames
// in the current locale.
const COUNTRY_CODES = [
  "DE",
  "AT",
  "CH",
  "FR",
  "IT",
  "ES",
  "NL",
  "BE",
  "LU",
  "PL",
  "CZ",
  "DK",
  "SE",
  "NO",
  "FI",
  "GB",
  "IE",
  "US",
];

// Stored value for the catch-all "other" entry of the legal form, industry
// and certification lists. It is what the API has always received, so it
// stays as it is; only its label is translated.
const OTHER_VALUE = "Andere";

// Legal forms are proper names and stay untranslated, except the
// catch-all entry.
const LEGAL_FORMS = [
  "GmbH",
  "GmbH & Co. KG",
  "AG",
  "SE",
  "UG (haftungsbeschränkt)",
  "KG",
  "OHG",
  "GbR",
  "eG",
  "e.V.",
  "Stiftung",
  "KöR",
  "Limited",
  "Ltd.",
  "Inc.",
  "LLC",
  "Corp.",
  "Andere",
];

// `value` is what is stored (unchanged), `key` selects the translated label.
const INDUSTRIES = [
  { value: "Automotive", key: "automotive" },
  { value: "Banking & Finance", key: "bankingFinance" },
  { value: "Chemie", key: "chemicals" },
  { value: "Energie & Versorgung", key: "energyUtilities" },
  { value: "Gesundheitswesen", key: "healthcare" },
  { value: "Handel & Konsumgüter", key: "retailConsumer" },
  { value: "IT & Telekommunikation", key: "itTelecom" },
  { value: "Lebensmittel", key: "food" },
  { value: "Logistik & Transport", key: "logistics" },
  { value: "Maschinenbau", key: "mechanicalEngineering" },
  { value: "Medien & Verlage", key: "mediaPublishing" },
  { value: "Öffentlicher Sektor", key: "publicSector" },
  { value: "Pharma", key: "pharma" },
  { value: "Professional Services", key: "professionalServices" },
  { value: "Versicherungen", key: "insurance" },
  { value: OTHER_VALUE, key: "other" },
];

const KRITIS_SECTORS = [
  { value: "Energie", key: "energy" },
  { value: "Informationstechnik und Telekommunikation", key: "itTelecom" },
  { value: "Transport und Verkehr", key: "transport" },
  { value: "Gesundheit", key: "health" },
  { value: "Wasser", key: "water" },
  { value: "Ernährung", key: "food" },
  { value: "Finanz- und Versicherungswesen", key: "financeInsurance" },
  { value: "Staat und Verwaltung", key: "government" },
  { value: "Medien und Kultur", key: "mediaCulture" },
  { value: "Entsorgung", key: "wasteDisposal" },
];

const ORG_TYPES = [
  "holding",
  "subsidiary",
  "branch",
  "division",
  "department",
  "joint_venture",
];

const NIS2_CATEGORIES = ["essential", "important", "none"];

const CERTIFICATIONS = [
  "ISO 27001",
  "ISO 9001",
  "ISO 14001",
  "ISO 45001",
  "ISO 22301",
  "ISO 27701",
  "ISO 37001",
  "ISO 50001",
  "TISAX",
  "BSI C5",
  "SOC 2",
  "PCI DSS",
  "HIPAA",
  "Andere",
];

const CONTACT_ROLES = [
  "ceo",
  "cfo",
  "coo",
  "cto",
  "dpo",
  "ciso",
  "compliance_officer",
  "risk_manager",
  "whistleblowing_officer",
  "audit_coordinator",
  "legal_representative",
  "works_council",
  "external_auditor",
  "other",
];

type Translator = ReturnType<typeof useTranslations>;

// Translated label for a known value, the raw value otherwise.
function labelFor(t: Translator, group: string, value: string): string {
  const key = `${group}.${value}`;
  return t.has(key) ? t(key) : value;
}

// Label for list entries whose values are proper names: only the catch-all
// entry is translated.
function nameLabel(t: Translator, value: string): string {
  return value === OTHER_VALUE ? t("other") : value;
}

interface Contact {
  roleType: string;
  name: string;
  title?: string;
  position?: string;
  email?: string;
  phone?: string;
  isPrimary?: boolean;
  isExternal?: boolean;
}

interface OrgData {
  // Basic
  name: string;
  shortName?: string;
  type: string;
  legalForm?: string;
  parentOrgId?: string;
  foundingDate?: string;
  fiscalYearEnd?: string;
  // Address
  street?: string;
  zip?: string;
  city?: string;
  state?: string;
  countryCode?: string;
  phone?: string;
  email?: string;
  website?: string;
  // Identifiers
  taxId?: string;
  lei?: string;
  duns?: string;
  registrationNumber?: string;
  // Classification
  naceCode?: string;
  industry?: string;
  employeeCount?: number;
  revenueEur?: number;
  totalAssetsEur?: number;
  isListed?: boolean;
  stockExchange?: string;
  tickerSymbol?: string;
  // Compliance
  isKritis?: boolean;
  kritisSector?: string;
  nis2Category?: string;
  csrdReporting?: boolean;
  lksgApplicable?: boolean;
  certifications?: string[];
  regulatedBy?: string[];
  supervisoryAuthority?: string;
  isDataController?: boolean;
}

interface OrgOption {
  id: string;
  name: string;
  type?: string;
}

export default function NewOrganizationPage() {
  const t = useTranslations("admin.organizationNewPage");
  const apiErrorMessage = useApiErrorMessage();
  const router = useRouter();
  const [step, setStep] = useState<StepKey>("basic");
  const [data, setData] = useState<OrgData>({
    name: "",
    type: "subsidiary",
    countryCode: "DE",
  });
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [availableOrgs, setAvailableOrgs] = useState<OrgOption[]>([]);

  // Load existing orgs once so the "parent organization" dropdown in the
  // basic step can offer them. Silently degrades to an empty list on
  // error — the parent link is optional and a hard-failing org-create
  // flow would be worse than no dropdown.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/v1/organizations?limit=100");
        if (!res.ok) return;
        const json = await res.json();
        const rows: OrgOption[] = (json.data ?? []).map(
          (r: Record<string, unknown>) => ({
            id: String(r.id),
            name: String(r.name),
            type: r.type ? String(r.type) : undefined,
          }),
        );
        if (!cancelled) setAvailableOrgs(rows);
      } catch {
        /* keep dropdown empty */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const stepIndex = STEPS.findIndex((s) => s.key === step);
  const isLastStep = stepIndex === STEPS.length - 1;
  const isFirstStep = stepIndex === 0;

  const canAdvance = () => {
    if (step === "basic") return data.name.trim().length > 0;
    return true;
  };

  const next = () => {
    if (canAdvance() && !isLastStep) setStep(STEPS[stepIndex + 1].key);
  };
  const prev = () => {
    if (!isFirstStep) setStep(STEPS[stepIndex - 1].key);
  };

  const handleSubmit = async () => {
    setSaving(true);
    setError("");
    try {
      // 1. Create org
      const payload: Record<string, unknown> = {};
      Object.entries(data).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== "") payload[k] = v;
      });
      const res = await fetch("/api/v1/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("errors.createFailed"),
          ),
        );
        return;
      }
      const json = await res.json();
      const orgId = json.data.id;

      // 2. Create contacts
      for (const contact of contacts) {
        await fetch(`/api/v1/organizations/${orgId}/contacts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(contact),
        });
      }

      // Hard navigation: the JWT embedded in the cookie still has the old
      // role list. `useSession().update()` proved unreliable at forcing a
      // re-issue (Finding F-04). A full-page navigation makes Auth.js re-
      // enter its flow: the jwt callback sees `trigger === "update"` via the
      // session endpoint request that a subsequent SWR revalidation triggers,
      // and — crucially — the first RSC render after the load runs the
      // session callback fresh. This guarantees the new org is visible.
      router.push("/organizations");
      return;
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push("/organizations")}
          aria-label={t("backToList")}
        >
          <ArrowLeft size={16} />
        </Button>
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="text-sm text-gray-500">
            {t("stepOf", { current: stepIndex + 1, total: STEPS.length })}
          </p>
        </div>
      </div>

      {/* Step Indicator */}
      <div className="flex items-center gap-1 overflow-x-auto pb-2">
        {STEPS.map((s, i) => {
          const Icon = s.icon;
          const done = i < stepIndex;
          const active = i === stepIndex;
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => setStep(s.key)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm whitespace-nowrap transition-colors ${
                active
                  ? "bg-blue-100 text-blue-900"
                  : done
                    ? "text-green-700"
                    : "text-gray-500 hover:bg-gray-50"
              }`}
            >
              <span
                className={`flex items-center justify-center h-6 w-6 rounded-full text-xs font-bold ${
                  active
                    ? "bg-blue-600 text-white"
                    : done
                      ? "bg-green-500 text-white"
                      : "bg-gray-200"
                }`}
              >
                {done ? <Check size={12} /> : i + 1}
              </span>
              <Icon size={14} />
              {t(`steps.${s.key}`)}
            </button>
          );
        })}
      </div>

      {/* Error */}
      {error && (
        <div className="rounded-md bg-red-50 border border-red-200 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Step Content */}
      <div className="rounded-lg border bg-white p-6">
        {step === "basic" && (
          <BasicStep
            data={data}
            setData={setData}
            availableOrgs={availableOrgs}
          />
        )}
        {step === "address" && <AddressStep data={data} setData={setData} />}
        {step === "identifiers" && (
          <IdentifiersStep data={data} setData={setData} />
        )}
        {step === "classification" && (
          <ClassificationStep data={data} setData={setData} />
        )}
        {step === "compliance" && (
          <ComplianceStep data={data} setData={setData} />
        )}
        {step === "contacts" && (
          <ContactsStep contacts={contacts} setContacts={setContacts} />
        )}
      </div>

      {/* Navigation */}
      <div className="flex justify-between">
        <Button variant="outline" onClick={prev} disabled={isFirstStep}>
          <ArrowLeft size={14} className="mr-1" /> {t("back")}
        </Button>
        {isLastStep ? (
          <Button onClick={handleSubmit} disabled={saving || !data.name.trim()}>
            {saving ? (
              <Loader2 size={14} className="animate-spin mr-1" />
            ) : (
              <Check size={14} className="mr-1" />
            )}
            {t("create")}
          </Button>
        ) : (
          <Button onClick={next} disabled={!canAdvance()}>
            {t("next")} <ArrowRight size={14} className="ml-1" />
          </Button>
        )}
      </div>
    </div>
  );
}

// ── Shared Form Components ──────────────────────────────

function Field({
  label,
  required,
  children,
  hint,
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">
        {label} {required && <span className="text-red-500">*</span>}
      </label>
      {children}
      {hint && <p className="text-xs text-gray-500 mt-1">{hint}</p>}
    </div>
  );
}

function Input({
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  value: string | number | undefined;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <input
      type={type}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
    />
  );
}

function Select({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: string | undefined;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
}) {
  return (
    <select
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
    >
      {placeholder && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

function Checkbox({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex items-center gap-2 cursor-pointer">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded text-blue-600"
      />
      <span className="text-sm text-gray-700">{label}</span>
    </label>
  );
}

function TagPicker({
  options,
  selected,
  onChange,
  placeholder,
}: {
  options: string[];
  selected: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}) {
  const t = useTranslations("admin.organizationNewPage");
  const [input, setInput] = useState("");
  return (
    <div>
      <div className="flex flex-wrap gap-1 mb-2">
        {selected.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full text-xs"
          >
            {nameLabel(t, tag)}
            <button
              type="button"
              onClick={() => onChange(selected.filter((s) => s !== tag))}
              aria-label={t("tagPicker.removeTag", { tag: nameLabel(t, tag) })}
            >
              <X size={10} />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-1">
        <select
          value=""
          onChange={(e) => {
            if (e.target.value && !selected.includes(e.target.value))
              onChange([...selected, e.target.value]);
          }}
          className="flex-1 rounded-md border border-gray-300 px-2 py-1.5 text-sm"
        >
          <option value="">{placeholder ?? t("select")}</option>
          {options
            .filter((o) => !selected.includes(o))
            .map((o) => (
              <option key={o} value={o}>
                {nameLabel(t, o)}
              </option>
            ))}
        </select>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && input.trim()) {
              e.preventDefault();
              onChange([...selected, input.trim()]);
              setInput("");
            }
          }}
          placeholder={t("tagPicker.customEntry")}
          className="flex-1 rounded-md border border-gray-300 px-2 py-1.5 text-sm"
        />
      </div>
    </div>
  );
}

// ── Step Components ──────────────────────────────────────

function BasicStep({
  data,
  setData,
  availableOrgs,
}: {
  data: OrgData;
  setData: (d: OrgData) => void;
  availableOrgs: OrgOption[];
}) {
  const t = useTranslations("admin.organizationNewPage");
  return (
    <div className="space-y-4">
      <h2 className="font-semibold text-gray-900 mb-2">{t("basic.heading")}</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label={t("basic.name")} required>
          <Input
            value={data.name}
            onChange={(v) => setData({ ...data, name: v })}
            placeholder={t("basic.namePlaceholder")}
          />
        </Field>
        <Field label={t("basic.shortName")}>
          <Input
            value={data.shortName}
            onChange={(v) => setData({ ...data, shortName: v })}
            placeholder={t("basic.shortNamePlaceholder")}
          />
        </Field>
        <Field label={t("basic.type")} required>
          <Select
            value={data.type}
            onChange={(v) => setData({ ...data, type: v })}
            options={ORG_TYPES.map((v) => ({
              value: v,
              label: labelFor(t, "orgTypes", v),
            }))}
          />
        </Field>
        <Field label={t("basic.parent")} hint={t("basic.parentHint")}>
          <Select
            value={data.parentOrgId}
            onChange={(v) =>
              setData({ ...data, parentOrgId: v === "" ? undefined : v })
            }
            options={availableOrgs.map((o) => ({
              value: o.id,
              label: o.type
                ? `${o.name} (${enumLabel(t, "orgTypes", o.type)})`
                : o.name,
            }))}
            placeholder={
              availableOrgs.length === 0
                ? t("basic.parentNone")
                : t("basic.parentStandalone")
            }
          />
        </Field>
        <Field label={t("basic.legalForm")}>
          <Select
            value={data.legalForm}
            onChange={(v) => setData({ ...data, legalForm: v })}
            options={LEGAL_FORMS.map((f) => ({
              value: f,
              label: nameLabel(t, f),
            }))}
            placeholder={t("select")}
          />
        </Field>
        <Field label={t("basic.foundingDate")}>
          <Input
            type="date"
            value={data.foundingDate}
            onChange={(v) => setData({ ...data, foundingDate: v })}
          />
        </Field>
        <Field
          label={t("basic.fiscalYearEnd")}
          hint={t("basic.fiscalYearEndHint")}
        >
          <Input
            value={data.fiscalYearEnd}
            onChange={(v) => setData({ ...data, fiscalYearEnd: v })}
            placeholder="12-31"
          />
        </Field>
      </div>
    </div>
  );
}

function AddressStep({
  data,
  setData,
}: {
  data: OrgData;
  setData: (d: OrgData) => void;
}) {
  const t = useTranslations("admin.organizationNewPage");
  const locale = useLocale();
  const countryOptions = useMemo(() => {
    let names: Intl.DisplayNames | undefined;
    try {
      names = new Intl.DisplayNames([locale], { type: "region" });
    } catch {
      names = undefined;
    }
    return COUNTRY_CODES.map((code) => ({
      value: code,
      label: `${names?.of(code) ?? code} (${code})`,
    }));
  }, [locale]);
  return (
    <div className="space-y-4">
      <h2 className="font-semibold text-gray-900 mb-2">
        {t("address.heading")}
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label={t("address.street")}>
          <Input
            value={data.street}
            onChange={(v) => setData({ ...data, street: v })}
            placeholder={t("address.streetPlaceholder")}
          />
        </Field>
        <Field label={t("address.zip")}>
          <Input
            value={data.zip}
            onChange={(v) => setData({ ...data, zip: v })}
            placeholder="10115"
          />
        </Field>
        <Field label={t("address.city")}>
          <Input
            value={data.city}
            onChange={(v) => setData({ ...data, city: v })}
            placeholder={t("address.cityPlaceholder")}
          />
        </Field>
        <Field label={t("address.state")}>
          <Input
            value={data.state}
            onChange={(v) => setData({ ...data, state: v })}
            placeholder={t("address.statePlaceholder")}
          />
        </Field>
        <Field label={t("address.country")} required>
          <Select
            value={data.countryCode}
            onChange={(v) => setData({ ...data, countryCode: v })}
            options={countryOptions}
          />
        </Field>
        <Field label={t("address.phone")}>
          <Input
            value={data.phone}
            onChange={(v) => setData({ ...data, phone: v })}
            placeholder={t("address.phonePlaceholder")}
          />
        </Field>
        <Field label={t("address.email")}>
          <Input
            type="email"
            value={data.email}
            onChange={(v) => setData({ ...data, email: v })}
            placeholder={t("address.emailPlaceholder")}
          />
        </Field>
        <Field label={t("address.website")}>
          <Input
            value={data.website}
            onChange={(v) => setData({ ...data, website: v })}
            placeholder={t("address.websitePlaceholder")}
          />
        </Field>
      </div>
    </div>
  );
}

function IdentifiersStep({
  data,
  setData,
}: {
  data: OrgData;
  setData: (d: OrgData) => void;
}) {
  const t = useTranslations("admin.organizationNewPage");
  return (
    <div className="space-y-4">
      <h2 className="font-semibold text-gray-900 mb-2">
        {t("identifiers.heading")}
      </h2>
      <p className="text-sm text-gray-600">{t("identifiers.description")}</p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label={t("identifiers.taxId")} hint={t("identifiers.taxIdHint")}>
          <Input
            value={data.taxId}
            onChange={(v) => setData({ ...data, taxId: v })}
            placeholder="DE123456789"
          />
        </Field>
        <Field
          label={t("identifiers.registrationNumber")}
          hint={t("identifiers.registrationNumberHint")}
        >
          <Input
            value={data.registrationNumber}
            onChange={(v) => setData({ ...data, registrationNumber: v })}
            placeholder="HRB 12345"
          />
        </Field>
        <Field label={t("identifiers.lei")} hint={t("identifiers.leiHint")}>
          <Input
            value={data.lei}
            onChange={(v) => setData({ ...data, lei: v })}
            placeholder="529900ODI3047E2LIV03"
          />
        </Field>
        <Field label={t("identifiers.duns")} hint={t("identifiers.dunsHint")}>
          <Input
            value={data.duns}
            onChange={(v) => setData({ ...data, duns: v })}
            placeholder="123456789"
          />
        </Field>
      </div>
    </div>
  );
}

function ClassificationStep({
  data,
  setData,
}: {
  data: OrgData;
  setData: (d: OrgData) => void;
}) {
  const t = useTranslations("admin.organizationNewPage");
  return (
    <div className="space-y-4">
      <h2 className="font-semibold text-gray-900 mb-2">
        {t("classification.heading")}
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field label={t("classification.industry")}>
          <Select
            value={data.industry}
            onChange={(v) => setData({ ...data, industry: v })}
            options={INDUSTRIES.map((i) => ({
              value: i.value,
              label: labelFor(t, "industries", i.key),
            }))}
            placeholder={t("select")}
          />
        </Field>
        <Field
          label={t("classification.naceCode")}
          hint={t("classification.naceCodeHint")}
        >
          <Input
            value={data.naceCode}
            onChange={(v) => setData({ ...data, naceCode: v })}
            placeholder="62.01"
          />
        </Field>
        <Field label={t("classification.employeeCount")}>
          <Input
            type="number"
            value={data.employeeCount}
            onChange={(v) =>
              setData({ ...data, employeeCount: v ? Number(v) : undefined })
            }
            placeholder="250"
          />
        </Field>
        <Field label={t("classification.revenue")}>
          <Input
            type="number"
            value={data.revenueEur}
            onChange={(v) =>
              setData({ ...data, revenueEur: v ? Number(v) : undefined })
            }
            placeholder="50000000"
          />
        </Field>
        <Field
          label={t("classification.totalAssets")}
          hint={t("classification.totalAssetsHint")}
        >
          <Input
            type="number"
            value={data.totalAssetsEur}
            onChange={(v) =>
              setData({ ...data, totalAssetsEur: v ? Number(v) : undefined })
            }
            placeholder="25000000"
          />
        </Field>
        <div className="md:col-span-2">
          <Checkbox
            checked={data.isListed ?? false}
            onChange={(v) => setData({ ...data, isListed: v })}
            label={t("classification.isListed")}
          />
        </div>
        {data.isListed && (
          <>
            <Field label={t("classification.stockExchange")}>
              <Input
                value={data.stockExchange}
                onChange={(v) => setData({ ...data, stockExchange: v })}
                placeholder={t("classification.stockExchangePlaceholder")}
              />
            </Field>
            <Field label={t("classification.tickerSymbol")}>
              <Input
                value={data.tickerSymbol}
                onChange={(v) => setData({ ...data, tickerSymbol: v })}
                placeholder="MRD"
              />
            </Field>
          </>
        )}
      </div>
    </div>
  );
}

function ComplianceStep({
  data,
  setData,
}: {
  data: OrgData;
  setData: (d: OrgData) => void;
}) {
  const t = useTranslations("admin.organizationNewPage");
  return (
    <div className="space-y-4">
      <h2 className="font-semibold text-gray-900 mb-2">
        {t("compliance.heading")}
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="md:col-span-2 border rounded-md p-4 space-y-3">
          <h3 className="text-sm font-semibold text-gray-700">
            {t("compliance.criticalInfrastructure")}
          </h3>
          <Checkbox
            checked={data.isKritis ?? false}
            onChange={(v) => setData({ ...data, isKritis: v })}
            label={t("compliance.isKritis")}
          />
          {data.isKritis && (
            <Field label={t("compliance.kritisSector")}>
              <Select
                value={data.kritisSector}
                onChange={(v) => setData({ ...data, kritisSector: v })}
                options={KRITIS_SECTORS.map((s) => ({
                  value: s.value,
                  label: labelFor(t, "kritisSectors", s.key),
                }))}
                placeholder={t("compliance.kritisSectorPlaceholder")}
              />
            </Field>
          )}
        </div>

        <Field label={t("compliance.nis2Category")}>
          <Select
            value={data.nis2Category}
            onChange={(v) => setData({ ...data, nis2Category: v })}
            options={NIS2_CATEGORIES.map((v) => ({
              value: v,
              label: labelFor(t, "nis2Categories", v),
            }))}
            placeholder={t("select")}
          />
        </Field>

        <Field label={t("compliance.supervisoryAuthority")}>
          <Input
            value={data.supervisoryAuthority}
            onChange={(v) => setData({ ...data, supervisoryAuthority: v })}
            placeholder={t("compliance.supervisoryAuthorityPlaceholder")}
          />
        </Field>

        <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-3">
          <Checkbox
            checked={data.csrdReporting ?? false}
            onChange={(v) => setData({ ...data, csrdReporting: v })}
            label={t("compliance.csrdReporting")}
          />
          <Checkbox
            checked={data.lksgApplicable ?? false}
            onChange={(v) => setData({ ...data, lksgApplicable: v })}
            label={t("compliance.lksgApplicable")}
          />
          <Checkbox
            checked={data.isDataController ?? false}
            onChange={(v) => setData({ ...data, isDataController: v })}
            label={t("compliance.isDataController")}
          />
        </div>

        <div className="md:col-span-2">
          <Field label={t("compliance.certifications")}>
            <TagPicker
              options={CERTIFICATIONS}
              selected={data.certifications ?? []}
              onChange={(v) => setData({ ...data, certifications: v })}
              placeholder={t("compliance.certificationsPlaceholder")}
            />
          </Field>
        </div>
      </div>
    </div>
  );
}

function ContactsStep({
  contacts,
  setContacts,
}: {
  contacts: Contact[];
  setContacts: (c: Contact[]) => void;
}) {
  const t = useTranslations("admin.organizationNewPage");
  const [showForm, setShowForm] = useState(false);
  const [newContact, setNewContact] = useState<Contact>({
    roleType: "ceo",
    name: "",
  });

  const addContact = () => {
    if (!newContact.name.trim()) return;
    setContacts([...contacts, newContact]);
    setNewContact({ roleType: "ceo", name: "" });
    setShowForm(false);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-gray-900">{t("contacts.heading")}</h2>
        {!showForm && (
          <Button size="sm" variant="outline" onClick={() => setShowForm(true)}>
            <Plus size={12} className="mr-1" /> {t("contacts.add")}
          </Button>
        )}
      </div>
      <p className="text-sm text-gray-600">{t("contacts.description")}</p>

      {showForm && (
        <div className="rounded-lg border-2 border-blue-200 bg-blue-50/50 p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label={t("contacts.role")} required>
              <Select
                value={newContact.roleType}
                onChange={(v) => setNewContact({ ...newContact, roleType: v })}
                options={CONTACT_ROLES.map((v) => ({
                  value: v,
                  label: labelFor(t, "contactRoles", v),
                }))}
              />
            </Field>
            <Field label={t("contacts.name")} required>
              <Input
                value={newContact.name}
                onChange={(v) => setNewContact({ ...newContact, name: v })}
                placeholder={t("contacts.namePlaceholder")}
              />
            </Field>
            <Field label={t("contacts.title")}>
              <Input
                value={newContact.title}
                onChange={(v) => setNewContact({ ...newContact, title: v })}
                placeholder={t("contacts.titlePlaceholder")}
              />
            </Field>
            <Field label={t("contacts.position")}>
              <Input
                value={newContact.position}
                onChange={(v) => setNewContact({ ...newContact, position: v })}
                placeholder={t("contacts.positionPlaceholder")}
              />
            </Field>
            <Field label={t("contacts.email")}>
              <Input
                type="email"
                value={newContact.email}
                onChange={(v) => setNewContact({ ...newContact, email: v })}
                placeholder={t("contacts.emailPlaceholder")}
              />
            </Field>
            <Field label={t("contacts.phone")}>
              <Input
                value={newContact.phone}
                onChange={(v) => setNewContact({ ...newContact, phone: v })}
                placeholder={t("contacts.phonePlaceholder")}
              />
            </Field>
            <div className="md:col-span-2 flex gap-4">
              <Checkbox
                checked={newContact.isPrimary ?? false}
                onChange={(v) => setNewContact({ ...newContact, isPrimary: v })}
                label={t("contacts.isPrimary")}
              />
              <Checkbox
                checked={newContact.isExternal ?? false}
                onChange={(v) =>
                  setNewContact({ ...newContact, isExternal: v })
                }
                label={t("contacts.isExternal")}
              />
            </div>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={addContact}
              disabled={!newContact.name.trim()}
            >
              <Plus size={12} className="mr-1" /> {t("contacts.addButton")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowForm(false)}
            >
              {t("contacts.cancel")}
            </Button>
          </div>
        </div>
      )}

      {contacts.length === 0 ? (
        <p className="text-sm text-gray-400 text-center py-8">
          {t("contacts.empty")}
        </p>
      ) : (
        <div className="space-y-2">
          {contacts.map((c, i) => {
            return (
              <div
                key={i}
                className="flex items-center justify-between rounded-md border p-3 bg-gray-50"
              >
                <div>
                  <p className="text-sm font-medium">
                    {c.title && `${c.title} `}
                    {c.name}
                  </p>
                  <p className="text-xs text-gray-600">
                    {labelFor(t, "contactRoles", c.roleType)}{" "}
                    {c.position && `— ${c.position}`}
                  </p>
                  {c.email && (
                    <p className="text-xs text-gray-500">{c.email}</p>
                  )}
                  {c.isPrimary && (
                    <span className="inline-block mt-1 text-[10px] bg-blue-100 text-blue-700 px-2 py-0.5 rounded">
                      {t("contacts.primaryBadge")}
                    </span>
                  )}
                  {c.isExternal && (
                    <span className="inline-block ml-1 mt-1 text-[10px] bg-orange-100 text-orange-700 px-2 py-0.5 rounded">
                      {t("contacts.externalBadge")}
                    </span>
                  )}
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    setContacts(contacts.filter((_, j) => j !== i))
                  }
                  aria-label={t("contacts.remove", { name: c.name })}
                >
                  <X size={12} />
                </Button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
