"use client";

// [OP-517] "Create script" and "Generate" on the test script list rendered
// buttons without any handler. They now open dialogs that post to
// POST /api/v1/control-testing/scripts (createTestScriptSchema) and
// POST /api/v1/control-testing/scripts/generate (generateTestScriptSchema),
// shown only to the roles those routes admit.

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, Plus, Sparkles } from "lucide-react";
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
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { usePickerOptions } from "@/hooks/use-picker-options";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// Roles of `withAuth(...)` on both POST routes; `ciso` passes through the
// module permission fallback for `ics`.
const MANAGE_ROLES = ["admin", "control_owner", "auditor", "ciso"] as const;

const TEST_TYPES = ["manual", "automated", "hybrid"] as const;
const FREQUENCIES = [
  "daily",
  "weekly",
  "monthly",
  "quarterly",
  "on_demand",
] as const;
type TestType = (typeof TEST_TYPES)[number];

const FIELD = "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

export function ScriptActions({ onCreated }: { onCreated: () => void }) {
  const t = useTranslations("controlTesting");
  const label = useEnumLabel();
  const locale = useLocale();
  const apiErrorMessage = useApiErrorMessage();
  const failure = async (res: Response, fallback: string) =>
    apiErrorMessage(await apiErrorFromResponse(res), fallback);
  const canManage = useHasOrgRole(MANAGE_ROLES);

  const [mode, setMode] = useState<"create" | "generate" | null>(null);
  const controls = usePickerOptions("controls", mode !== null);
  const [controlId, setControlId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [testType, setTestType] = useState<TestType>("manual");
  const [scriptContent, setScriptContent] = useState("");
  const [frequency, setFrequency] = useState("");
  const [context, setContext] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canManage) return null;

  const openDialog = (next: "create" | "generate") => {
    setControlId("");
    setName("");
    setDescription("");
    // The generate route defaults to a hybrid script.
    setTestType(next === "generate" ? "hybrid" : "manual");
    setScriptContent("");
    setFrequency("");
    setContext("");
    setError(null);
    setMode(next);
  };

  const canSubmit =
    controlId !== "" &&
    (mode === "generate" ||
      (name.trim() !== "" && scriptContent.trim() !== ""));

  const submit = async () => {
    const fallback =
      mode === "generate"
        ? t("scripts.generateForm.failed")
        : t("scripts.form.failed");
    setSaving(true);
    setError(null);
    try {
      const res =
        mode === "generate"
          ? await fetch("/api/v1/control-testing/scripts/generate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                controlId,
                testType,
                ...(context.trim() ? { context: context.trim() } : {}),
                locale: locale === "en" ? "en" : "de",
              }),
            })
          : await fetch("/api/v1/control-testing/scripts", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                controlId,
                name: name.trim(),
                testType,
                scriptContent,
                ...(description.trim()
                  ? { description: description.trim() }
                  : {}),
                ...(frequency ? { frequency } : {}),
              }),
            });
      if (!res.ok) {
        setError(await failure(res, fallback));
        return;
      }
      toast.success(
        mode === "generate"
          ? t("scripts.generateForm.created")
          : t("scripts.form.created"),
      );
      setMode(null);
      onCreated();
    } catch {
      setError(fallback);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex gap-2">
      <Button onClick={() => openDialog("create")}>
        <Plus className="h-4 w-4 mr-2" />
        {t("scripts.create")}
      </Button>
      <Button variant="outline" onClick={() => openDialog("generate")}>
        <Sparkles className="h-4 w-4 mr-2" />
        {t("scripts.aiGenerate")}
      </Button>
      <Dialog open={mode !== null} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {mode === "generate"
                ? t("scripts.aiGenerate")
                : t("scripts.create")}
            </DialogTitle>
            <DialogDescription>
              {mode === "generate"
                ? t("scripts.generateForm.description")
                : t("scripts.form.description")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <label className="block text-sm font-medium text-gray-700">
              {t("scripts.form.control")}
              <select
                required
                value={controlId}
                onChange={(e) => setControlId(e.target.value)}
                className={FIELD}
              >
                <option value="">{t("scripts.form.selectControl")}</option>
                {(controls.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-gray-700">
              {t("scripts.form.testType")}
              <select
                value={testType}
                onChange={(e) => setTestType(e.target.value as TestType)}
                className={FIELD}
              >
                {TEST_TYPES.map((tt) => (
                  <option key={tt} value={tt}>
                    {enumLabel(t, "testTypes", tt)}
                  </option>
                ))}
              </select>
            </label>
            {mode === "generate" ? (
              <label className="block text-sm font-medium text-gray-700">
                {t("scripts.generateForm.context")}
                <textarea
                  value={context}
                  rows={4}
                  maxLength={10000}
                  onChange={(e) => setContext(e.target.value)}
                  className={FIELD}
                />
              </label>
            ) : (
              <>
                <label className="block text-sm font-medium text-gray-700">
                  {t("scripts.form.name")}
                  <input
                    required
                    value={name}
                    maxLength={500}
                    onChange={(e) => setName(e.target.value)}
                    className={FIELD}
                  />
                </label>
                <label className="block text-sm font-medium text-gray-700">
                  {t("scripts.form.descriptionLabel")}
                  <textarea
                    value={description}
                    rows={2}
                    maxLength={5000}
                    onChange={(e) => setDescription(e.target.value)}
                    className={FIELD}
                  />
                </label>
                <label className="block text-sm font-medium text-gray-700">
                  {t("scripts.form.scriptContent")}
                  <textarea
                    required
                    value={scriptContent}
                    rows={6}
                    maxLength={100000}
                    onChange={(e) => setScriptContent(e.target.value)}
                    className={`${FIELD} font-mono`}
                  />
                </label>
                <label className="block text-sm font-medium text-gray-700">
                  {t("scripts.form.frequency")}
                  <select
                    value={frequency}
                    onChange={(e) => setFrequency(e.target.value)}
                    className={FIELD}
                  >
                    <option value="">{t("scripts.form.noFrequency")}</option>
                    {FREQUENCIES.map((f) => (
                      <option key={f} value={f}>
                        {label("frequency", f)}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMode(null)}>
              {t("scripts.form.cancel")}
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={!canSubmit || saving}
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {mode === "generate"
                ? t("scripts.generateForm.submit")
                : t("scripts.form.submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
