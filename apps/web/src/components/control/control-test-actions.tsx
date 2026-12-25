"use client";

// [OP-515] Recording the result of a control test and planning a new one
// from the control page. `PUT /api/v1/control-tests/:id` and
// `POST /api/v1/control-tests` existed, but no page called them: a test
// could be seen on the control, never carried out.

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { ClipboardCheck, Loader2, Plus } from "lucide-react";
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
import { hasAnyRole, mayChangeOwned, useOrgRoles } from "@/lib/use-org-roles";
import type { ControlTest, TestResult, TestType } from "@grc/shared";

/**
 * Roles of `PUT /api/v1/control-tests/:id`; `ciso` through its ICS write
 * row in the role matrix (OP-512).
 */
const RECORD_TEST_ROLES = [
  "admin",
  "risk_manager",
  "auditor",
  "control_owner",
  "ciso",
] as const;

/** Roles of `POST /api/v1/control-tests`; `ciso` as above. */
const PLAN_TEST_ROLES = [
  "admin",
  "risk_manager",
  "auditor",
  "control_owner",
  "compliance_officer",
  "ciso",
] as const;

const RESULTS: readonly TestResult[] = [
  "effective",
  "partially_effective",
  "ineffective",
  "not_tested",
];

const TEST_TYPES: readonly TestType[] = [
  "design_effectiveness",
  "operating_effectiveness",
];

const fieldClass =
  "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

/** yyyy-mm-dd of a stored date, for a date input. */
function dayValue(value: string | undefined | null): string {
  return value ? value.slice(0, 10) : "";
}

/** A positive whole number from an input, or undefined. */
function positiveInt(value: string): number | undefined {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * "Record result" on one test. Hidden for users the route refuses: roles
 * outside its list, and first-line users who are not the test's tester
 * (OP-513 answers them with 403 `not_owner`).
 */
export function RecordTestResultButton({
  test,
  onSaved,
}: {
  test: ControlTest;
  onSaved: () => void | Promise<unknown>;
}) {
  const t = useTranslations("controls.tests");
  const apiErrorMessage = useApiErrorMessage();
  const me = useOrgRoles();
  const uid = useId();

  const initial: Record<
    | "todResult"
    | "toeResult"
    | "testDate"
    | "sampleSize"
    | "sampleDescription"
    | "conclusion",
    string
  > = {
    todResult: test.todResult ?? "",
    toeResult: test.toeResult ?? "",
    testDate: dayValue(test.testDate),
    sampleSize: test.sampleSize ? String(test.sampleSize) : "",
    sampleDescription: test.sampleDescription ?? "",
    conclusion: test.conclusion ?? "",
  };
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(initial);
  const [base, setBase] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (
    test.status === "cancelled" ||
    !mayChangeOwned(me, RECORD_TEST_ROLES, [test.testerId])
  ) {
    return null;
  }

  const openDialog = async () => {
    setForm(initial);
    setBase(initial);
    setError(null);
    setOpen(true);
    // The control's test list has no sample description; the test itself does.
    try {
      const res = await fetch(`/api/v1/control-tests/${test.id}`);
      if (!res.ok) return;
      const json = (await res.json()) as {
        data?: { sampleDescription?: string | null };
      };
      const stored = json.data?.sampleDescription ?? "";
      setBase((b) => ({ ...b, sampleDescription: stored }));
      setForm((f) =>
        f.sampleDescription === "" ? { ...f, sampleDescription: stored } : f,
      );
    } catch {
      // The form still works; the description is then only sent if typed.
    }
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    // Only what the user set or changed, so a field that could not be loaded
    // is never overwritten with an empty value.
    const body: Record<string, string | number> = {};
    if (form.todResult) body.todResult = form.todResult;
    if (form.toeResult) body.toeResult = form.toeResult;
    if (form.testDate && form.testDate !== base.testDate)
      body.testDate = form.testDate;
    const size = positiveInt(form.sampleSize);
    if (size !== undefined && form.sampleSize !== base.sampleSize)
      body.sampleSize = size;
    if (form.sampleDescription !== base.sampleDescription)
      body.sampleDescription = form.sampleDescription;
    if (form.conclusion !== base.conclusion) body.conclusion = form.conclusion;
    try {
      const res = await fetch(`/api/v1/control-tests/${test.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("actions.saveFailed"),
          ),
        );
        return;
      }
      toast.success(t("actions.saved"));
      setOpen(false);
      await onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, t("actions.saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  const resultSelect = (key: "todResult" | "toeResult", label: string) => (
    <div>
      <label
        htmlFor={`${uid}-${key}`}
        className="block text-sm font-medium text-gray-700"
      >
        {label}
      </label>
      <select
        id={`${uid}-${key}`}
        value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        className={fieldClass}
      >
        <option value="">{t("actions.resultNotSet")}</option>
        {RESULTS.map((r) => (
          <option key={r} value={r}>
            {t(`result.${r}`)}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => void openDialog()}
      >
        <ClipboardCheck size={14} />
        {t("actions.recordResult")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("actions.recordResultTitle")}</DialogTitle>
            <DialogDescription>
              {t("actions.recordResultDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              {resultSelect("todResult", t("actions.todResult"))}
              {resultSelect("toeResult", t("actions.toeResult"))}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={`${uid}-2`}
                  className="block text-sm font-medium text-gray-700"
                >
                  {t("date")}
                </label>
                <input
                  id={`${uid}-2`}
                  type="date"
                  value={form.testDate}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, testDate: e.target.value }))
                  }
                  className={fieldClass}
                />
              </div>
              <div>
                <label
                  htmlFor={`${uid}-3`}
                  className="block text-sm font-medium text-gray-700"
                >
                  {t("sampleSize")}
                </label>
                <input
                  id={`${uid}-3`}
                  type="number"
                  min={1}
                  step={1}
                  value={form.sampleSize}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, sampleSize: e.target.value }))
                  }
                  className={fieldClass}
                />
              </div>
            </div>
            <div>
              <label
                htmlFor={`${uid}-4`}
                className="block text-sm font-medium text-gray-700"
              >
                {t("actions.sampleDescription")}
              </label>
              <textarea
                id={`${uid}-4`}
                rows={2}
                value={form.sampleDescription}
                onChange={(e) =>
                  setForm((f) => ({ ...f, sampleDescription: e.target.value }))
                }
                className={fieldClass}
              />
            </div>
            <div>
              <label
                htmlFor={`${uid}-5`}
                className="block text-sm font-medium text-gray-700"
              >
                {t("actions.conclusion")}
              </label>
              <textarea
                id={`${uid}-5`}
                rows={3}
                value={form.conclusion}
                onChange={(e) =>
                  setForm((f) => ({ ...f, conclusion: e.target.value }))
                }
                className={fieldClass}
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("actions.cancel")}
            </Button>
            <Button onClick={() => void save()} disabled={saving}>
              {saving && <Loader2 size={14} className="animate-spin" />}
              {t("actions.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * "Plan test" on the control. The route sets the caller as tester, so the
 * planner can record the result afterwards.
 */
export function PlanControlTestButton({
  controlId,
  onSaved,
}: {
  controlId: string;
  onSaved: () => void | Promise<unknown>;
}) {
  const t = useTranslations("controls.tests");
  const apiErrorMessage = useApiErrorMessage();
  const me = useOrgRoles();
  const uid = useId();

  const [open, setOpen] = useState(false);
  const [testType, setTestType] = useState<TestType>("design_effectiveness");
  const [testDate, setTestDate] = useState("");
  const [sampleSize, setSampleSize] = useState("");
  const [sampleDescription, setSampleDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!hasAnyRole(me.roles, PLAN_TEST_ROLES)) return null;

  const openDialog = () => {
    setTestType("design_effectiveness");
    setTestDate("");
    setSampleSize("");
    setSampleDescription("");
    setError(null);
    setOpen(true);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/control-tests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          controlId,
          testType,
          testDate: testDate || undefined,
          sampleSize: positiveInt(sampleSize),
          sampleDescription: sampleDescription.trim() || undefined,
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("actions.planFailed"),
          ),
        );
        return;
      }
      toast.success(t("actions.planned"));
      setOpen(false);
      await onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, t("actions.planFailed")));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button type="button" size="sm" onClick={openDialog}>
        <Plus size={14} />
        {t("actions.planTest")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("actions.planTestTitle")}</DialogTitle>
            <DialogDescription>
              {t("actions.planTestDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label
                htmlFor={`${uid}-6`}
                className="block text-sm font-medium text-gray-700"
              >
                {t("typeLabel")}
              </label>
              <select
                id={`${uid}-6`}
                value={testType}
                onChange={(e) => setTestType(e.target.value as TestType)}
                className={fieldClass}
              >
                {TEST_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {t(`type.${type}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={`${uid}-7`}
                  className="block text-sm font-medium text-gray-700"
                >
                  {t("date")}
                </label>
                <input
                  id={`${uid}-7`}
                  type="date"
                  value={testDate}
                  onChange={(e) => setTestDate(e.target.value)}
                  className={fieldClass}
                />
              </div>
              <div>
                <label
                  htmlFor={`${uid}-8`}
                  className="block text-sm font-medium text-gray-700"
                >
                  {t("sampleSize")}
                </label>
                <input
                  id={`${uid}-8`}
                  type="number"
                  min={1}
                  step={1}
                  value={sampleSize}
                  onChange={(e) => setSampleSize(e.target.value)}
                  className={fieldClass}
                />
              </div>
            </div>
            <div>
              <label
                htmlFor={`${uid}-9`}
                className="block text-sm font-medium text-gray-700"
              >
                {t("actions.sampleDescription")}
              </label>
              <textarea
                id={`${uid}-9`}
                rows={2}
                value={sampleDescription}
                onChange={(e) => setSampleDescription(e.target.value)}
                className={fieldClass}
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("actions.cancel")}
            </Button>
            <Button onClick={() => void save()} disabled={saving}>
              {saving && <Loader2 size={14} className="animate-spin" />}
              {t("actions.planTest")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
