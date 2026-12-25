"use client";

// [OP-515] Status actions on the finding page. The page was read-only: a
// finding could be raised but never moved through remediation from the UI,
// although `PUT /api/v1/findings/:id/status` exists. The buttons follow
// VALID_FINDING_TRANSITIONS and the role rules of the route (OP-513:
// verified, accepted and closed are set by the second or third line).

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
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
import {
  INDEPENDENT_FINDING_ROLES,
  INDEPENDENT_FINDING_TARGETS,
  hasAnyRole,
  useOrgRoles,
} from "@/lib/use-org-roles";
import { VALID_FINDING_TRANSITIONS } from "@grc/shared";
import type { FindingStatus } from "@grc/shared";

/** Roles of `PUT /api/v1/findings/:id/status`. */
const FINDING_STATUS_ROLES = [
  "admin",
  "risk_manager",
  "auditor",
  "control_owner",
  "process_owner",
  "ciso",
] as const;

/** The statuses the user may move a finding to from `status`. */
export function allowedFindingTargets(
  status: string,
  roles: readonly string[],
): string[] {
  if (!hasAnyRole(roles, FINDING_STATUS_ROLES)) return [];
  const independent = hasAnyRole(roles, INDEPENDENT_FINDING_ROLES);
  return (VALID_FINDING_TRANSITIONS[status] ?? []).filter(
    (target) => independent || !INDEPENDENT_FINDING_TARGETS.includes(target),
  );
}

export function FindingStatusActions({
  findingId,
  status,
  onChanged,
}: {
  findingId: string;
  status: FindingStatus;
  onChanged: () => void | Promise<unknown>;
}) {
  const t = useTranslations("findings");
  const apiErrorMessage = useApiErrorMessage();
  const me = useOrgRoles();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Closing is final (no transition leaves "closed"), so it is confirmed.
  const [confirmClose, setConfirmClose] = useState(false);

  const targets = allowedFindingTargets(status, me.roles);
  if (targets.length === 0) return null;

  const move = async (target: string) => {
    setBusy(target);
    setError(null);
    try {
      const res = await fetch(`/api/v1/findings/${findingId}/status`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: target }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("transitions.failed"),
          ),
        );
        return;
      }
      toast.success(t("transitions.done"));
      await onChanged();
    } catch (err) {
      setError(apiErrorMessage(err, t("transitions.failed")));
    } finally {
      setBusy(null);
      setConfirmClose(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {targets.map((target) => (
          <Button
            key={target}
            type="button"
            size="sm"
            variant={target === "closed" ? "outline" : "default"}
            disabled={busy !== null}
            onClick={() =>
              target === "closed" ? setConfirmClose(true) : void move(target)
            }
          >
            {busy === target && <Loader2 size={14} className="animate-spin" />}
            {t(`transitions.to.${target}`)}
          </Button>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <Dialog open={confirmClose} onOpenChange={setConfirmClose}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("transitions.closeTitle")}</DialogTitle>
            <DialogDescription>
              {t("transitions.closeDescription")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmClose(false)}>
              {t("transitions.cancel")}
            </Button>
            <Button
              onClick={() => void move("closed")}
              disabled={busy !== null}
            >
              {busy === "closed" && (
                <Loader2 size={14} className="animate-spin" />
              )}
              {t("transitions.confirmClose")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
