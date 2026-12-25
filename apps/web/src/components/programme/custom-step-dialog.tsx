"use client";

// [OP-423] Texts were hard-coded (the default locale is English); they come from `programme.customStepDialog` now.

// Custom-Step-Dialog — add an org-specific step to a journey.
//
// Use case: the journey is already running, but the org notices that an
// additional step is needed (e.g. an internal approval process before the
// Stage 1 audit) that is not contained in the standard template. Instead of
// forking the template, the admin adds the step directly to the journey.
//
// API: POST /api/v1/programmes/journeys/[id]/steps
// Permissions: admin / risk_manager (enforced on the backend side)

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Loader2, Plus } from "lucide-react";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

interface Phase {
  id: string;
  name: string;
  pdcaPhase?: string;
}

interface OrgUser {
  id: string;
  name: string | null;
  email: string;
}

interface Props {
  journeyId: string;
  phases: Phase[];
  /** Optional callback after successful creation */
  onCreated?: () => void;
  buttonLabel?: string;
  buttonVariant?: "default" | "outline";
  buttonSize?: "default" | "sm";
}

const OWNER_ROLES = [
  "admin",
  "risk_manager",
  "control_owner",
  "process_owner",
  "auditor",
  "dpo",
  "viewer",
];

export function CustomStepDialog({
  journeyId,
  phases,
  onCreated,
  buttonLabel,
  buttonVariant = "outline",
  buttonSize = "default",
}: Props) {
  const t = useTranslations("programme.customStepDialog");
  const apiErrorMessage = useApiErrorMessage();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Form state
  const [phaseId, setPhaseId] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isoClause, setIsoClause] = useState("");
  const [defaultOwnerRole, setDefaultOwnerRole] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [isMilestone, setIsMilestone] = useState(false);
  const [isMandatory, setIsMandatory] = useState(false);
  const [requiredEvidenceCount, setRequiredEvidenceCount] = useState<number>(0);

  // Org users for owner picker
  const [users, setUsers] = useState<OrgUser[]>([]);

  useEffect(() => {
    if (!open) return;
    // Load org users for owner picker on dialog open
    (async () => {
      try {
        const r = await fetch("/api/v1/programmes/users");
        if (r.ok) {
          const j = await r.json();
          setUsers(j.data ?? []);
        }
      } catch {
        // [WP12 · S12-21] Deliberately silent: this is a best-effort prefetch
        // for a picker. A failure leaves the list empty, which the component
        // already renders as "no entries"; surfacing a toast here would fire
        // on every transient network blip while the dialog is opening.
      }
    })();
  }, [open]);

  function reset() {
    setPhaseId(phases[0]?.id ?? "");
    setName("");
    setDescription("");
    setIsoClause("");
    setDefaultOwnerRole("");
    setOwnerId("");
    setDueDate("");
    setIsMilestone(false);
    setIsMandatory(false);
    setRequiredEvidenceCount(0);
    setError(null);
  }

  function handleOpenChange(next: boolean) {
    if (next) reset();
    setOpen(next);
  }

  async function handleSubmit() {
    if (!phaseId) {
      setError(t("errors.phaseRequired"));
      return;
    }
    if (name.trim().length < 2) {
      setError(t("errors.nameTooShort"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/v1/programmes/journeys/${journeyId}/steps`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phaseId,
          name: name.trim(),
          description: description.trim() || undefined,
          isoClause: isoClause.trim() || undefined,
          defaultOwnerRole: defaultOwnerRole || undefined,
          ownerId: ownerId || null,
          dueDate: dueDate || null,
          isMilestone,
          isMandatory,
          requiredEvidenceCount,
        }),
      });
      if (!r.ok) throw await apiErrorFromResponse(r);
      setOpen(false);
      onCreated?.();
    } catch (err) {
      setError(apiErrorMessage(err, t("errors.failed")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant={buttonVariant}
        size={buttonSize}
        onClick={() => handleOpenChange(true)}
      >
        <Plus className="mr-2 size-4" />
        {buttonLabel ?? t("buttonLabel")}
      </Button>

      <AlertDialog open={open} onOpenChange={handleOpenChange}>
        <AlertDialogContent className="max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("description")}</AlertDialogDescription>
          </AlertDialogHeader>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="cs-phase">{t("phaseLabel")}</Label>
              <select
                id="cs-phase"
                value={phaseId}
                onChange={(e) => setPhaseId(e.target.value)}
                className="flex h-9 w-full rounded-lg border border-slate-200 bg-transparent px-3 py-1 text-sm dark:border-slate-800"
              >
                <option value="">{t("selectPlaceholder")}</option>
                {phases.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.pdcaPhase ? ` (${p.pdcaPhase.toUpperCase()})` : ""}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="cs-name">{t("nameLabel")}</Label>
              <Input
                id="cs-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                minLength={2}
                maxLength={300}
                placeholder={t("namePlaceholder")}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="cs-desc">{t("descriptionLabel")}</Label>
              <Textarea
                id="cs-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                maxLength={5000}
                placeholder={t("descriptionPlaceholder")}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cs-iso">{t("isoClauseLabel")}</Label>
              <Input
                id="cs-iso"
                value={isoClause}
                onChange={(e) => setIsoClause(e.target.value)}
                placeholder={t("isoClausePlaceholder")}
                maxLength={50}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cs-role">{t("ownerRoleLabel")}</Label>
              <select
                id="cs-role"
                value={defaultOwnerRole}
                onChange={(e) => setDefaultOwnerRole(e.target.value)}
                className="flex h-9 w-full rounded-lg border border-slate-200 bg-transparent px-3 py-1 text-sm dark:border-slate-800"
              >
                <option value="">{t("noRole")}</option>
                {OWNER_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {t.has(`roles.${r}`) ? t(`roles.${r}`) : r}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cs-owner">{t("ownerLabel")}</Label>
              <select
                id="cs-owner"
                value={ownerId}
                onChange={(e) => setOwnerId(e.target.value)}
                className="flex h-9 w-full rounded-lg border border-slate-200 bg-transparent px-3 py-1 text-sm dark:border-slate-800"
              >
                <option value="">{t("unassigned")}</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name || u.email}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cs-due">{t("dueDateLabel")}</Label>
              <Input
                id="cs-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cs-evidence">{t("evidenceCountLabel")}</Label>
              <Input
                id="cs-evidence"
                type="number"
                min="0"
                max="20"
                value={requiredEvidenceCount}
                onChange={(e) =>
                  setRequiredEvidenceCount(parseInt(e.target.value, 10) || 0)
                }
              />
            </div>

            <div className="flex items-center gap-2 sm:col-span-2">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isMilestone}
                  onChange={(e) => setIsMilestone(e.target.checked)}
                  className="size-4 rounded border-slate-300"
                />
                {t("milestone")}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={isMandatory}
                  onChange={(e) => setIsMandatory(e.target.checked)}
                  className="size-4 rounded border-slate-300"
                />
                {t("mandatory")}
              </label>
            </div>
          </div>

          {error && (
            <div className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800">
              {error}
            </div>
          )}

          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleSubmit();
              }}
              disabled={busy || !phaseId || name.trim().length < 2}
            >
              {busy && <Loader2 className="mr-2 size-4 animate-spin" />}
              {t("submit")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
