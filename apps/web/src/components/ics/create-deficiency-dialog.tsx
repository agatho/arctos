"use client";

// [OP-517] "Add deficiency" on the deficiency board rendered a button
// without any handler. It now opens a dialog that posts to
// POST /api/v1/ics/deficiencies (createDeficiencySchema) and is shown only
// to the roles that route admits.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Plus } from "lucide-react";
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
import { enumLabel } from "@/lib/enum-label";
import { usePickerOptions } from "@/hooks/use-picker-options";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// Roles of `withAuth(...)` on the POST route; `ciso` passes through the
// module permission fallback for `ics`.
const CREATE_ROLES = ["admin", "control_owner", "auditor", "ciso"] as const;

const CLASSIFICATIONS = [
  "deficiency",
  "significant_deficiency",
  "material_weakness",
] as const;
type Classification = (typeof CLASSIFICATIONS)[number];

const FIELD = "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

export function CreateDeficiencyButton({
  onCreated,
}: {
  onCreated: () => void;
}) {
  const t = useTranslations("icsAdvanced");
  const apiErrorMessage = useApiErrorMessage();
  const failure = async (res: Response, fallback: string) =>
    apiErrorMessage(await apiErrorFromResponse(res), fallback);
  const canCreate = useHasOrgRole(CREATE_ROLES);

  const [open, setOpen] = useState(false);
  const controls = usePickerOptions("controls", open);
  const users = usePickerOptions("users", open);
  const [controlId, setControlId] = useState("");
  const [title, setTitle] = useState("");
  const [classification, setClassification] =
    useState<Classification>("deficiency");
  const [description, setDescription] = useState("");
  const [remediationPlan, setRemediationPlan] = useState("");
  const [responsibleId, setResponsibleId] = useState("");
  const [deadline, setDeadline] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canCreate) return null;

  const openDialog = () => {
    setControlId("");
    setTitle("");
    setClassification("deficiency");
    setDescription("");
    setRemediationPlan("");
    setResponsibleId("");
    setDeadline("");
    setError(null);
    setOpen(true);
  };

  const canSubmit = controlId !== "" && title.trim() !== "";

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/ics/deficiencies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          controlId,
          title: title.trim(),
          classification,
          ...(description.trim() ? { description: description.trim() } : {}),
          ...(remediationPlan.trim()
            ? { remediationPlan: remediationPlan.trim() }
            : {}),
          ...(responsibleId ? { remediationResponsible: responsibleId } : {}),
          ...(deadline ? { remediationDeadline: deadline } : {}),
        }),
      });
      if (!res.ok) {
        setError(await failure(res, t("deficiencyForm.failed")));
        return;
      }
      toast.success(t("deficiencyForm.created"));
      setOpen(false);
      onCreated();
    } catch {
      setError(t("deficiencyForm.failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button onClick={openDialog}>
        <Plus className="mr-2 h-4 w-4" />
        {t("addDeficiency")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("addDeficiency")}</DialogTitle>
            <DialogDescription>
              {t("deficiencyForm.description")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <label className="block text-sm font-medium text-gray-700">
              {t("deficiencyForm.control")}
              <select
                required
                value={controlId}
                onChange={(e) => setControlId(e.target.value)}
                className={FIELD}
              >
                <option value="">{t("deficiencyForm.selectControl")}</option>
                {(controls.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-gray-700">
              {t("deficiencyForm.title")}
              <input
                required
                value={title}
                maxLength={500}
                onChange={(e) => setTitle(e.target.value)}
                className={FIELD}
              />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              {t("deficiencyForm.classification")}
              <select
                value={classification}
                onChange={(e) =>
                  setClassification(e.target.value as Classification)
                }
                className={FIELD}
              >
                {CLASSIFICATIONS.map((c) => (
                  <option key={c} value={c}>
                    {enumLabel(t, "soxIcfr.class", c)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium text-gray-700">
              {t("deficiencyForm.descriptionLabel")}
              <textarea
                value={description}
                rows={3}
                maxLength={5000}
                onChange={(e) => setDescription(e.target.value)}
                className={FIELD}
              />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              {t("deficiencyForm.remediationPlan")}
              <textarea
                value={remediationPlan}
                rows={3}
                onChange={(e) => setRemediationPlan(e.target.value)}
                className={FIELD}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium text-gray-700">
                {t("deficiencyForm.responsible")}
                <select
                  value={responsibleId}
                  onChange={(e) => setResponsibleId(e.target.value)}
                  className={FIELD}
                >
                  <option value="">{t("deficiencyForm.none")}</option>
                  {(users.data ?? []).map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium text-gray-700">
                {t("deficiencyForm.deadline")}
                <input
                  type="date"
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                  className={FIELD}
                />
              </label>
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("deficiencyForm.cancel")}
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={!canSubmit || saving}
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {t("deficiencyForm.submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
