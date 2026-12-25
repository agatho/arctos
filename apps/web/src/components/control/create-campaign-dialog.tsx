"use client";

// [OP-517] "Create campaign" on the test-campaign list rendered a button
// without any handler. It now opens a dialog that posts to
// POST /api/v1/control-test-campaigns (createCampaignSchema) and is shown
// only to the roles that route admits.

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
import { usePickerOptions } from "@/hooks/use-picker-options";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// Roles of `withAuth(...)` on the POST route; `ciso` passes through the
// module permission fallback for `ics`.
const CREATE_ROLES = ["admin", "risk_manager", "auditor", "ciso"] as const;

const FIELD = "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

/** yyyy-mm-dd of today + days, for a date input. */
function dayInput(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function CreateCampaignButton({ onCreated }: { onCreated: () => void }) {
  const t = useTranslations("controls.campaigns");
  const apiErrorMessage = useApiErrorMessage();
  const failure = async (res: Response, fallback: string) =>
    apiErrorMessage(await apiErrorFromResponse(res), fallback);
  const canCreate = useHasOrgRole(CREATE_ROLES);

  const [open, setOpen] = useState(false);
  const users = usePickerOptions("users", open);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [periodStart, setPeriodStart] = useState(dayInput(0));
  const [periodEnd, setPeriodEnd] = useState(dayInput(90));
  const [responsibleId, setResponsibleId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canCreate) return null;

  const openDialog = () => {
    setName("");
    setDescription("");
    setPeriodStart(dayInput(0));
    setPeriodEnd(dayInput(90));
    setResponsibleId("");
    setError(null);
    setOpen(true);
  };

  const periodInvalid = periodStart !== "" && periodEnd < periodStart;
  const canSubmit =
    name.trim() !== "" &&
    periodStart !== "" &&
    periodEnd !== "" &&
    !periodInvalid;

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/control-test-campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
          periodStart,
          periodEnd,
          ...(responsibleId ? { responsibleId } : {}),
        }),
      });
      if (!res.ok) {
        setError(await failure(res, t("form.failed")));
        return;
      }
      toast.success(t("form.created"));
      setOpen(false);
      onCreated();
    } catch {
      setError(t("form.failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button size="sm" onClick={openDialog}>
        <Plus size={16} />
        {t("create")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("create")}</DialogTitle>
            <DialogDescription>{t("form.description")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <label className="block text-sm font-medium text-gray-700">
              {t("form.name")}
              <input
                required
                value={name}
                maxLength={500}
                onChange={(e) => setName(e.target.value)}
                className={FIELD}
              />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              {t("form.descriptionLabel")}
              <textarea
                value={description}
                rows={3}
                onChange={(e) => setDescription(e.target.value)}
                className={FIELD}
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium text-gray-700">
                {t("form.periodStart")}
                <input
                  type="date"
                  required
                  value={periodStart}
                  onChange={(e) => setPeriodStart(e.target.value)}
                  className={FIELD}
                />
              </label>
              <label className="block text-sm font-medium text-gray-700">
                {t("form.periodEnd")}
                <input
                  type="date"
                  required
                  value={periodEnd}
                  min={periodStart || undefined}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  className={FIELD}
                />
              </label>
            </div>
            {periodInvalid && (
              <p className="text-xs text-red-600">{t("form.periodOrder")}</p>
            )}
            <label className="block text-sm font-medium text-gray-700">
              {t("form.responsible")}
              <select
                value={responsibleId}
                onChange={(e) => setResponsibleId(e.target.value)}
                className={FIELD}
              >
                <option value="">{t("form.noResponsible")}</option>
                {(users.data ?? []).map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label}
                  </option>
                ))}
              </select>
            </label>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("form.cancel")}
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={!canSubmit || saving}
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {t("form.submit")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
