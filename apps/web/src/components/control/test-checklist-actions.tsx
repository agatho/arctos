"use client";

// [OP-517] "Create checklist" and "Generate" on the test checklist list
// rendered buttons without any handler. They now open dialogs that post to
// POST /api/v1/control-testing/checklists (createChecklistSchema) and
// POST /api/v1/control-testing/checklists/generate (generateChecklistSchema),
// shown only to the roles those routes admit.

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ListChecks, Loader2, Plus, Sparkles } from "lucide-react";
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
import { usePickerOptions } from "@/hooks/use-picker-options";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// Roles of `withAuth(...)` on both POST routes; `ciso` passes through the
// module permission fallback for `ics`.
const MANAGE_ROLES = ["admin", "control_owner", "auditor", "ciso"] as const;

// Item limit of createChecklistSchema.
const MAX_ITEMS = 100;

const FIELD = "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

/** End of the chosen day as an ISO date-time, as the schema expects. */
function endOfDay(day: string): string {
  return new Date(`${day}T23:59:59`).toISOString();
}

export function ChecklistActions({ onCreated }: { onCreated: () => void }) {
  const t = useTranslations("controlTesting");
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
  const [questions, setQuestions] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [context, setContext] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canManage) return null;

  const openDialog = (next: "create" | "generate") => {
    setControlId("");
    setName("");
    setDescription("");
    setQuestions("");
    setDueDate("");
    setContext("");
    setError(null);
    setMode(next);
  };

  const items = questions
    .split("\n")
    .map((q) => q.trim())
    .filter((q) => q !== "");
  const tooManyItems = items.length > MAX_ITEMS;
  const canSubmit =
    controlId !== "" &&
    (mode === "generate" ||
      (name.trim() !== "" && items.length > 0 && !tooManyItems));

  const submit = async () => {
    const fallback =
      mode === "generate"
        ? t("checklists.generateForm.failed")
        : t("checklists.form.failed");
    setSaving(true);
    setError(null);
    try {
      const res =
        mode === "generate"
          ? await fetch("/api/v1/control-testing/checklists/generate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                controlId,
                ...(context.trim() ? { context: context.trim() } : {}),
                locale: locale === "en" ? "en" : "de",
              }),
            })
          : await fetch("/api/v1/control-testing/checklists", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                controlId,
                name: name.trim(),
                ...(description.trim()
                  ? { description: description.trim() }
                  : {}),
                items: items.map((question, i) => ({
                  order: i + 1,
                  question,
                  evidenceRequired: false,
                })),
                ...(dueDate ? { dueDate: endOfDay(dueDate) } : {}),
              }),
            });
      if (!res.ok) {
        setError(await failure(res, fallback));
        return;
      }
      toast.success(
        mode === "generate"
          ? t("checklists.generateForm.created")
          : t("checklists.form.created"),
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
        {t("checklists.create")}
      </Button>
      <Button variant="outline" onClick={() => openDialog("generate")}>
        <Sparkles className="h-4 w-4 mr-2" />
        {t("checklists.aiGenerate")}
      </Button>
      <Dialog open={mode !== null} onOpenChange={(o) => !o && setMode(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {mode === "generate"
                ? t("checklists.aiGenerate")
                : t("checklists.create")}
            </DialogTitle>
            <DialogDescription>
              {mode === "generate"
                ? t("checklists.generateForm.description")
                : t("checklists.form.description")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <label className="block text-sm font-medium text-gray-700">
              {t("checklists.form.control")}
              <select
                required
                value={controlId}
                onChange={(e) => setControlId(e.target.value)}
                className={FIELD}
              >
                <option value="">{t("checklists.form.selectControl")}</option>
                {(controls.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            {mode === "generate" ? (
              <label className="block text-sm font-medium text-gray-700">
                {t("checklists.generateForm.context")}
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
                  {t("checklists.form.name")}
                  <input
                    required
                    value={name}
                    maxLength={500}
                    onChange={(e) => setName(e.target.value)}
                    className={FIELD}
                  />
                </label>
                <label className="block text-sm font-medium text-gray-700">
                  {t("checklists.form.descriptionLabel")}
                  <textarea
                    value={description}
                    rows={2}
                    maxLength={5000}
                    onChange={(e) => setDescription(e.target.value)}
                    className={FIELD}
                  />
                </label>
                <label className="block text-sm font-medium text-gray-700">
                  {t("checklists.form.questions")}
                  <textarea
                    required
                    value={questions}
                    rows={6}
                    onChange={(e) => setQuestions(e.target.value)}
                    className={FIELD}
                  />
                </label>
                <p className="flex items-center gap-1 text-xs text-gray-500">
                  <ListChecks className="h-3 w-3" />
                  {t("checklists.form.questionsHint", {
                    count: items.length,
                    max: MAX_ITEMS,
                  })}
                </p>
                <label className="block text-sm font-medium text-gray-700">
                  {t("checklists.form.dueDate")}
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className={FIELD}
                  />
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
              {t("checklists.form.cancel")}
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={!canSubmit || saving}
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {mode === "generate"
                ? t("checklists.generateForm.submit")
                : t("checklists.form.submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
