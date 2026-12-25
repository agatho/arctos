"use client";

// [OP-423] Texts were hard-coded (the default locale is English); they come from `programme.createRemediationButton` now.

// Create-Remediation-Button — Audit-Finding → Mini-Programme.
//
// Drop-in button for every finding detail page. Opens a small dialog where
// the user confirms the severity mapping, optionally adjusts owner + due
// date, then calls POST /api/v1/programmes/reverse-from-finding and
// navigates to the newly created mini journey.

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Loader2, Wrench } from "lucide-react";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

type FindingSeverity =
  | "positive"
  | "conforming"
  | "opportunity_for_improvement"
  | "minor_nonconformity"
  | "major_nonconformity"
  | "observation"
  | "recommendation"
  | "improvement_requirement"
  | "insignificant_nonconformity"
  | "significant_nonconformity";

type RemediationSeverity = "major" | "minor" | "observation";

function mapSeverity(s: FindingSeverity): RemediationSeverity {
  switch (s) {
    case "major_nonconformity":
    case "significant_nonconformity":
      return "major";
    case "minor_nonconformity":
    case "insignificant_nonconformity":
    case "improvement_requirement":
      return "minor";
    case "observation":
    case "opportunity_for_improvement":
    case "recommendation":
    default:
      return "observation";
  }
}

const REMEDIATION_SEVERITIES: readonly RemediationSeverity[] = [
  "major",
  "minor",
  "observation",
];

const DEFAULT_DUE_DAYS: Record<RemediationSeverity, number> = {
  major: 30,
  minor: 90,
  observation: 180,
};

interface Props {
  findingId: string;
  findingTitle: string;
  findingSeverity: FindingSeverity;
  /** Optional inline variant (smaller, for table rows) */
  variant?: "default" | "outline";
  size?: "default" | "sm";
}

export function CreateRemediationButton({
  findingId,
  findingTitle,
  findingSeverity,
  variant = "outline",
  size = "default",
}: Props) {
  const t = useTranslations("programme.createRemediationButton");
  const apiErrorMessage = useApiErrorMessage();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [severity, setSeverity] = useState<RemediationSeverity>(
    mapSeverity(findingSeverity),
  );
  const [dueInDays, setDueInDays] = useState<number>(
    DEFAULT_DUE_DAYS[mapSeverity(findingSeverity)],
  );
  const [description, setDescription] = useState("");

  // When severity changes, update default dueInDays
  function changeSeverity(s: RemediationSeverity) {
    setSeverity(s);
    setDueInDays(DEFAULT_DUE_DAYS[s]);
  }

  async function handleSubmit() {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/v1/programmes/reverse-from-finding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          findingId,
          findingTitle,
          severity,
          dueInDays,
          description: description.trim() || undefined,
        }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw apiErrorFromBody(r.status, j);
      const journeyId = j?.data?.journey?.id;
      if (!journeyId) {
        setError(t("errors.noJourneyId"));
        setBusy(false);
        return;
      }
      // Navigate to the new mini-journey
      router.push(`/programmes/${journeyId}`);
    } catch (err) {
      setError(apiErrorMessage(err, t("errors.failed")));
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        variant={variant}
        size={size}
        onClick={() => {
          // Reset state when opening
          const mapped = mapSeverity(findingSeverity);
          setSeverity(mapped);
          setDueInDays(DEFAULT_DUE_DAYS[mapped]);
          setDescription("");
          setError(null);
          setOpen(true);
        }}
      >
        <Wrench className="mr-2 size-4" />
        {t("trigger")}
      </Button>

      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("title")}</AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <span className="block">
                {t.rich("description", {
                  strong: (chunks) => <strong>{chunks}</strong>,
                })}
              </span>
              <span className="block text-xs text-slate-500">
                {t.rich("source", {
                  title: findingTitle,
                  em: (chunks) => <em>{chunks}</em>,
                })}
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="rem-severity">{t("severityLabel")}</Label>
              <select
                id="rem-severity"
                value={severity}
                onChange={(e) =>
                  changeSeverity(e.target.value as RemediationSeverity)
                }
                className="flex h-9 w-full rounded-lg border border-slate-200 bg-transparent px-3 py-1 text-sm dark:border-slate-800"
              >
                {REMEDIATION_SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {t(`severityOptions.${s}`, { days: DEFAULT_DUE_DAYS[s] })}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500">
                {t("autoMapped", { severity: findingSeverity })}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rem-due">{t("dueLabel")}</Label>
              <Input
                id="rem-due"
                type="number"
                min="1"
                max="365"
                value={dueInDays}
                onChange={(e) =>
                  setDueInDays(parseInt(e.target.value, 10) || 30)
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rem-desc">{t("descriptionLabel")}</Label>
              <textarea
                id="rem-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                maxLength={5000}
                placeholder={t("descriptionPlaceholder")}
                className="flex w-full rounded-lg border border-slate-200 bg-transparent p-2 text-sm dark:border-slate-800"
              />
            </div>

            {error && (
              <div className="rounded-md border border-red-200 bg-red-50 p-2 text-sm text-red-800">
                {error}
              </div>
            )}
          </div>

          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                handleSubmit();
              }}
              disabled={busy}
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
