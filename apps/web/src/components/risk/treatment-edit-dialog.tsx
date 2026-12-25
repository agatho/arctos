"use client";

// [OP-515] Editing a risk treatment from the risk page. Treatments could be
// created there but never progressed: status, due date, responsible person
// and description were fixed once saved, although
// `PUT /api/v1/risks/:id/treatments/:treatmentId` accepts them.

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Pencil } from "lucide-react";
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
import { usePickerOptions } from "@/hooks/use-picker-options";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { hasAnyRole, mayChangeOwned, useOrgRoles } from "@/lib/use-org-roles";
import type { RiskTreatment, TreatmentStatus } from "@grc/shared";

/**
 * Roles of `POST /api/v1/risks/:id/treatments` and
 * `PUT /api/v1/risks/:id/treatments/:treatmentId`.
 */
const TREATMENT_WRITE_ROLES = [
  "admin",
  "risk_manager",
  "control_owner",
  "process_owner",
] as const;

const STATUSES: readonly TreatmentStatus[] = [
  "planned",
  "in_progress",
  "completed",
  "cancelled",
];

const fieldClass =
  "mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm";

/** True when the user may add a treatment to a risk. */
export function useCanAddTreatment(): boolean {
  return hasAnyRole(useOrgRoles().roles, TREATMENT_WRITE_ROLES);
}

/**
 * "Edit" on one treatment. Hidden for roles outside the route's list and
 * for first-line users who are neither responsible for the treatment nor
 * own the risk (OP-513 answers them with 403 `not_owner`).
 */
export function EditTreatmentButton({
  riskId,
  riskOwnerId,
  treatment,
  onSaved,
}: {
  riskId: string;
  riskOwnerId: string | null | undefined;
  treatment: RiskTreatment & { responsibleName?: string };
  onSaved: () => void | Promise<unknown>;
}) {
  const t = useTranslations("risk.detail");
  const apiErrorMessage = useApiErrorMessage();
  const me = useOrgRoles();
  const uid = useId();

  const initial = {
    description: treatment.description ?? "",
    status: treatment.status,
    dueDate: treatment.dueDate ? treatment.dueDate.slice(0, 10) : "",
    responsibleId: treatment.responsibleId ?? "",
  };
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: users = [] } = usePickerOptions("users", open);

  if (
    !mayChangeOwned(me, TREATMENT_WRITE_ROLES, [
      treatment.responsibleId,
      riskOwnerId,
    ])
  ) {
    return null;
  }

  const save = async () => {
    setSaving(true);
    setError(null);
    // Only changed fields; the route cannot clear a due date or a
    // responsible person, so an emptied field is left as it was.
    const body: Record<string, string> = {};
    const description = form.description.trim();
    if (description && description !== initial.description)
      body.description = description;
    if (form.status !== initial.status) body.status = form.status;
    if (form.dueDate && form.dueDate !== initial.dueDate)
      body.dueDate = form.dueDate;
    if (form.responsibleId && form.responsibleId !== initial.responsibleId)
      body.responsibleId = form.responsibleId;
    try {
      const res = await fetch(
        `/api/v1/risks/${riskId}/treatments/${treatment.id}`,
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
            t("treatmentSaveFailed"),
          ),
        );
        return;
      }
      toast.success(t("treatmentSaved"));
      setOpen(false);
      await onSaved();
    } catch (err) {
      setError(apiErrorMessage(err, t("treatmentSaveFailed")));
    } finally {
      setSaving(false);
    }
  };

  // The current responsible person stays selectable while the list loads.
  const userOptions =
    form.responsibleId && !users.some((u) => u.id === form.responsibleId)
      ? [
          {
            id: form.responsibleId,
            label: treatment.responsibleName ?? form.responsibleId,
          },
          ...users,
        ]
      : users;

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={t("editTreatment")}
        title={t("editTreatment")}
        onClick={() => {
          setForm(initial);
          setError(null);
          setOpen(true);
        }}
      >
        <Pencil size={14} />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("editTreatment")}</DialogTitle>
            <DialogDescription>
              {t("editTreatmentDescription")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label
                htmlFor={`${uid}-1`}
                className="block text-sm font-medium text-gray-700"
              >
                {t("treatmentDescription")}
              </label>
              <textarea
                id={`${uid}-1`}
                rows={3}
                value={form.description}
                onChange={(e) =>
                  setForm((f) => ({ ...f, description: e.target.value }))
                }
                className={fieldClass}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor={`${uid}-2`}
                  className="block text-sm font-medium text-gray-700"
                >
                  {t("treatmentStatus")}
                </label>
                <select
                  id={`${uid}-2`}
                  value={form.status}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      status: e.target.value as TreatmentStatus,
                    }))
                  }
                  className={fieldClass}
                >
                  {STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {t(`treatmentStatuses.${s}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor={`${uid}-3`}
                  className="block text-sm font-medium text-gray-700"
                >
                  {t("treatmentDueDate")}
                </label>
                <input
                  id={`${uid}-3`}
                  type="date"
                  value={form.dueDate}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, dueDate: e.target.value }))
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
                {t("treatmentResponsible")}
              </label>
              <select
                id={`${uid}-4`}
                value={form.responsibleId}
                onChange={(e) =>
                  setForm((f) => ({ ...f, responsibleId: e.target.value }))
                }
                className={fieldClass}
              >
                {!form.responsibleId && (
                  <option value="">{t("treatmentNoResponsible")}</option>
                )}
                {userOptions.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("treatmentCancel")}
            </Button>
            <Button
              onClick={() => void save()}
              disabled={saving || !form.description.trim()}
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {t("treatmentSave")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
