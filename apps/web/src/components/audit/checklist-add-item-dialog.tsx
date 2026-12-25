"use client";

// [OP-498] Adds a single question to an audit checklist by hand
// (POST /api/v1/audit-mgmt/audits/[id]/checklists/[checklistId]/items).

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import type { CreateChecklistItemInput } from "@grc/shared";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

interface Props {
  auditId: string;
  checklistId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}

/** Request body from the form: empty optional fields are left out. */
export function buildChecklistItemPayload(form: {
  question: string;
  expectedEvidence: string;
  criterionReference: string;
}): CreateChecklistItemInput | null {
  const question = form.question.trim();
  if (!question) return null;
  const payload: CreateChecklistItemInput = { question };
  const evidence = form.expectedEvidence.trim();
  if (evidence) payload.expectedEvidence = evidence;
  const criterion = form.criterionReference.trim();
  if (criterion) payload.criterionReference = criterion;
  return payload;
}

export function ChecklistAddItemDialog({
  auditId,
  checklistId,
  open,
  onOpenChange,
  onCreated,
}: Props) {
  const t = useTranslations("auditMgmt");
  const apiErrorMessage = useApiErrorMessage();
  const fieldId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    setError(null);
    onOpenChange(false);
  };

  const submit = async (form: HTMLFormElement) => {
    if (!checklistId) return;
    const data = new FormData(form);
    const payload = buildChecklistItemPayload({
      question: String(data.get("question") ?? ""),
      expectedEvidence: String(data.get("expectedEvidence") ?? ""),
      criterionReference: String(data.get("criterionReference") ?? ""),
    });
    if (!payload) {
      setError(t("execution.addItem.questionRequired"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/v1/audit-mgmt/audits/${auditId}/checklists/${checklistId}/items`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("execution.errors.save"),
          ),
        );
        return;
      }
      onCreated();
      close();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(o) : close())}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("execution.addItem.title")}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(e.currentTarget);
          }}
        >
          <div>
            <label
              htmlFor={`${fieldId}-question`}
              className="text-sm font-medium"
            >
              {t("execution.addItem.question")}
            </label>
            <textarea
              id={`${fieldId}-question`}
              name="question"
              required
              maxLength={4000}
              rows={3}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`${fieldId}-evidence`}
              className="text-sm font-medium"
            >
              {t("execution.addItem.expectedEvidence")}
            </label>
            <textarea
              id={`${fieldId}-evidence`}
              name="expectedEvidence"
              maxLength={4000}
              rows={2}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor={`${fieldId}-criterion`}
              className="text-sm font-medium"
            >
              {t("execution.evaluate.criterion")}
            </label>
            <Input
              id={`${fieldId}-criterion`}
              name="criterionReference"
              maxLength={200}
              placeholder={t("execution.evaluate.criterionPlaceholder")}
            />
          </div>
          {error && (
            <p
              role="alert"
              className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800"
            >
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2 border-t pt-3">
            <Button type="button" variant="outline" onClick={close}>
              {t("execution.common.cancel")}
            </Button>
            <Button type="submit" disabled={saving || !checklistId}>
              {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("save")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
