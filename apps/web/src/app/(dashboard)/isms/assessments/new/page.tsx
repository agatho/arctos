"use client";

// [OP-424] Texts were hard-coded (the default locale is English); they come from `isms.assessmentNewPage` now.

// ISMS Assessment Setup Wizard -- 3-Step
// Sprint 1.1 from docs/assessment-plans/06-implementation-roadmap.md

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  AlertCircle,
} from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";
import { UserSelect } from "@/components/admin-workflows/form-controls";

// Codes are sent to the API; labels and descriptions come from the catalogue.
const FRAMEWORK_CODES = [
  "iso27001",
  "iso27002",
  "nist_csf",
  "bsi_grundschutz",
  "tisax",
  "cis_igx",
] as const;

const SCOPE_TYPES = ["full", "department", "asset_group", "custom"] as const;

type Step = 1 | 2 | 3;

const STEP_KEYS: Record<Step, string> = {
  1: "basics",
  2: "scope",
  3: "team",
};

interface WizardState {
  name: string;
  description: string;
  frameworks: string[];
  scopeType: "full" | "department" | "asset_group" | "custom";
  scopeFilter: {
    contextFactors?: string;
  };
  leadAssessorId: string;
  periodStart: string;
  periodEnd: string;
}

const INITIAL_STATE: WizardState = {
  name: "",
  description: "",
  frameworks: ["iso27001"],
  scopeType: "full",
  scopeFilter: { contextFactors: "" },
  leadAssessorId: "",
  periodStart: "",
  periodEnd: "",
};

export default function AssessmentSetupWizardPage() {
  return (
    <ModuleGate moduleKey="isms">
      <WizardInner />
    </ModuleGate>
  );
}

function WizardInner() {
  const t = useTranslations("isms.assessmentNewPage");
  const apiErrorMessage = useApiErrorMessage();
  const router = useRouter();
  const [step, setStep] = useState<Step>(1);
  const [state, setState] = useState<WizardState>(INITIAL_STATE);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});

  // Unknown codes fall back to the raw value.
  function label(key: string, raw: string): string {
    return t.has(key) ? t(key) : raw;
  }

  function update<K extends keyof WizardState>(key: K, value: WizardState[K]) {
    setState((s) => ({ ...s, [key]: value }));
    setFieldErrors((e) => {
      const next = { ...e };
      delete next[key];
      return next;
    });
  }

  function toggleFramework(code: string) {
    setState((s) => ({
      ...s,
      frameworks: s.frameworks.includes(code)
        ? s.frameworks.filter((f) => f !== code)
        : [...s.frameworks, code],
    }));
  }

  function canAdvance(): boolean {
    if (step === 1) {
      return (
        state.name.trim().length > 0 &&
        state.frameworks.length > 0 &&
        state.description.trim().length > 0
      );
    }
    if (step === 2) {
      return true;
    }
    if (step === 3) {
      return (
        !!state.leadAssessorId &&
        !!state.periodStart &&
        !!state.periodEnd &&
        new Date(state.periodEnd).getTime() -
          new Date(state.periodStart).getTime() >=
          14 * 24 * 60 * 60 * 1000
      );
    }
    return false;
  }

  async function handleSubmit() {
    setSubmitting(true);
    setError(null);
    setFieldErrors({});
    try {
      const res = await fetch("/api/v1/isms/assessments/setup-wizard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        if (body?.details?.fieldErrors) {
          setFieldErrors(body.details.fieldErrors);
          setError(t("errors.validation"));
        } else {
          setError(
            apiErrorMessage(
              apiErrorFromBody(res.status, body),
              t("errors.createFailed"),
            ),
          );
        }
        return;
      }
      const body = await res.json();
      router.push(`/isms/assessments/${body.data.id}`);
    } catch (e) {
      setError(apiErrorMessage(e, t("errors.createFailed")));
    } finally {
      setSubmitting(false);
    }
  }

  const descriptionChars = state.description.trim().length;
  const descriptionOk = descriptionChars >= 200;

  return (
    <div className="max-w-3xl mx-auto p-6">
      <div className="mb-6">
        <Link
          href="/isms/assessments"
          className="text-sm text-blue-600 hover:text-blue-800 inline-flex items-center gap-1"
        >
          <ArrowLeft className="h-4 w-4" /> {t("back")}
        </Link>
      </div>

      <h1 className="text-2xl font-bold mb-2">{t("title")}</h1>
      <p className="text-sm text-gray-600 mb-6">{t("intro")}</p>

      {/* Stepper */}
      <div className="flex items-center justify-center gap-4 mb-8">
        {([1, 2, 3] as const).map((s) => (
          <div key={s} className="flex items-center gap-2">
            <div
              className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold ${
                s < step
                  ? "bg-green-600 text-white"
                  : s === step
                    ? "bg-blue-600 text-white"
                    : "bg-gray-200 text-gray-500"
              }`}
            >
              {s < step ? <Check className="h-4 w-4" /> : s}
            </div>
            <span
              className={`text-sm ${s === step ? "font-semibold" : "text-gray-500"}`}
            >
              {t(`steps.${STEP_KEYS[s]}`)}
            </span>
            {s < 3 && <div className="w-8 h-0.5 bg-gray-300" />}
          </div>
        ))}
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md flex items-start gap-2">
          <AlertCircle className="h-4 w-4 text-red-600 mt-0.5" />
          <p className="text-sm text-red-800">{error}</p>
        </div>
      )}

      {/* Step 1: Basics + Framework */}
      {step === 1 && (
        <div className="space-y-5 bg-white rounded-lg border border-gray-200 p-6">
          <div>
            <Label htmlFor="name">{t("fields.name")}</Label>
            <Input
              id="name"
              value={state.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder={t("fields.namePlaceholder")}
              maxLength={500}
            />
            {fieldErrors.name && (
              <p className="text-xs text-red-600 mt-1">
                {t("errors.fieldInvalid")}
              </p>
            )}
          </div>

          <div>
            <Label htmlFor="description">
              {t("fields.description")}
              <span
                className={`ml-2 text-xs ${descriptionOk ? "text-green-600" : "text-yellow-600"}`}
              >
                {t("fields.descriptionCounter", { count: descriptionChars })}
              </span>
            </Label>
            <Textarea
              id="description"
              value={state.description}
              onChange={(e) => update("description", e.target.value)}
              placeholder={t("fields.descriptionPlaceholder")}
              rows={5}
              maxLength={5000}
            />
            {fieldErrors.description && (
              <p className="text-xs text-red-600 mt-1">
                {t("errors.fieldInvalid")}
              </p>
            )}
          </div>

          <div>
            <Label>{t("fields.frameworks")}</Label>
            <div className="grid grid-cols-2 gap-2 mt-2">
              {FRAMEWORK_CODES.map((code) => {
                const selected = state.frameworks.includes(code);
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => toggleFramework(code)}
                    className={`text-left p-3 rounded-md border-2 transition-colors ${
                      selected
                        ? "border-blue-500 bg-blue-50"
                        : "border-gray-200 bg-white hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-sm">
                          {label(`frameworks.${code}.label`, code)}
                        </p>
                        <p className="text-xs text-gray-500 mt-0.5">
                          {label(`frameworks.${code}.desc`, "")}
                        </p>
                      </div>
                      {selected && (
                        <Check className="h-4 w-4 text-blue-600 flex-shrink-0 mt-0.5" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            {state.frameworks.length > 1 && (
              <p className="text-xs text-green-700 mt-2">
                {t("fields.multiFrameworkHint")}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Step 2: Scope */}
      {step === 2 && (
        <div className="space-y-5 bg-white rounded-lg border border-gray-200 p-6">
          <div>
            <Label>{t("fields.scopeType")}</Label>
            <div className="grid grid-cols-2 gap-2 mt-2">
              {SCOPE_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => update("scopeType", type)}
                  className={`text-left p-3 rounded-md border-2 ${
                    state.scopeType === type
                      ? "border-blue-500 bg-blue-50"
                      : "border-gray-200 bg-white hover:border-gray-300"
                  }`}
                >
                  <p className="font-medium text-sm capitalize">
                    {label(`scopeTypes.${type}.label`, type)}
                  </p>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {label(`scopeTypes.${type}.desc`, "")}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div>
            <Label htmlFor="contextFactors">
              {t("fields.contextFactors")}
              <span className="text-xs text-gray-500 ml-2">
                {t("fields.optional")}
              </span>
            </Label>
            <Textarea
              id="contextFactors"
              value={state.scopeFilter.contextFactors ?? ""}
              onChange={(e) =>
                update("scopeFilter", {
                  ...state.scopeFilter,
                  contextFactors: e.target.value,
                })
              }
              placeholder={t("fields.contextFactorsPlaceholder")}
              rows={4}
              maxLength={2000}
            />
          </div>

          <div className="p-3 bg-gray-50 rounded text-sm text-gray-600">
            <p className="font-medium mb-1">{t("fields.detailScopeTitle")}</p>
            <ul className="list-disc list-inside text-xs space-y-0.5">
              <li>{t("fields.detailScopeAssets")}</li>
              <li>{t("fields.detailScopeSoa")}</li>
            </ul>
          </div>
        </div>
      )}

      {/* Step 3: Team + Timeline */}
      {step === 3 && (
        <div className="space-y-5 bg-white rounded-lg border border-gray-200 p-6">
          <div>
            <Label htmlFor="leadAssessorId">{t("fields.leadAssessor")}</Label>
            {/* [OP-367] Was a UUID text field with the hint "a user picker
                follows in Sprint 1.2; copy the UUID from /users". */}
            <UserSelect
              id="leadAssessorId"
              value={state.leadAssessorId}
              onChange={(v) => update("leadAssessorId", v)}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="periodStart">{t("fields.periodStart")}</Label>
              <Input
                id="periodStart"
                type="date"
                value={state.periodStart}
                onChange={(e) => update("periodStart", e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="periodEnd">
                {t("fields.periodEnd")}
                <span className="text-xs text-gray-500 ml-2">
                  {t("fields.periodEndHint")}
                </span>
              </Label>
              <Input
                id="periodEnd"
                type="date"
                value={state.periodEnd}
                onChange={(e) => update("periodEnd", e.target.value)}
              />
            </div>
          </div>

          {state.periodStart && state.periodEnd && (
            <div className="p-3 bg-gray-50 rounded text-sm">
              <p className="font-medium">{t("summary.title")}</p>
              <div className="mt-2 space-y-1 text-xs text-gray-600">
                <p>
                  {t("summary.name")}{" "}
                  {state.name || (
                    <span className="italic">{t("summary.notSet")}</span>
                  )}
                </p>
                <p>
                  {t("summary.frameworks")}{" "}
                  {state.frameworks.map((f) => (
                    <Badge key={f} variant="outline" className="mr-1">
                      {f}
                    </Badge>
                  ))}
                </p>
                <p>
                  {t("summary.duration")}{" "}
                  {t("summary.days", {
                    count: Math.floor(
                      (new Date(state.periodEnd).getTime() -
                        new Date(state.periodStart).getTime()) /
                        (1000 * 60 * 60 * 24),
                    ),
                  })}
                </p>
                <p>
                  {t("summary.scopeStatement", { count: descriptionChars })}{" "}
                  {descriptionOk ? (
                    <span className="text-green-700">
                      {t("summary.gateReady")}
                    </span>
                  ) : (
                    <span className="text-yellow-700">
                      {t("summary.gateNotReady")}
                    </span>
                  )}
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Footer-Actions */}
      <div className="flex items-center justify-between mt-6">
        <Button
          variant="outline"
          onClick={() => setStep((step - 1) as Step)}
          disabled={step === 1 || submitting}
        >
          <ArrowLeft className="h-4 w-4 mr-1" /> {t("actions.back")}
        </Button>

        {step < 3 ? (
          <Button
            onClick={() => setStep((step + 1) as Step)}
            disabled={!canAdvance()}
          >
            {t("actions.next")} <ArrowRight className="h-4 w-4 ml-1" />
          </Button>
        ) : (
          <Button onClick={handleSubmit} disabled={!canAdvance() || submitting}>
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />{" "}
                {t("actions.creating")}
              </>
            ) : (
              <>
                <Check className="h-4 w-4 mr-1" /> {t("actions.create")}
              </>
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
