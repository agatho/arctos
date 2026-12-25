"use client";

// [OP-540] "Add AI system" on the AI system inventory was a button without a
// handler, so the inventory could only be filled by seed data. The AI system
// pickers of the AI Act forms send the user here when no system exists yet;
// the button now opens a dialog that posts to POST /api/v1/ai-act/systems
// (createAiSystemSchema) and is shown only to the roles that route admits.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { useHasOrgRole } from "@/hooks/use-has-org-role";

// Roles of `withAuth(...)` on the POST route.
const CREATE_ROLES = ["admin", "risk_manager", "dpo"] as const;

const RISK_CLASSES = ["unacceptable", "high", "limited", "minimal"] as const;
const ROLES = ["provider", "deployer", "both"] as const;

const FIELD = "mt-1 w-full rounded-md border border-input px-3 py-2 text-sm";

export function CreateAiSystemButton({ onCreated }: { onCreated: () => void }) {
  const t = useTranslations("aiAct");
  const tCommon = useTranslations("common");
  const apiErrorMessage = useApiErrorMessage();
  const canCreate = useHasOrgRole(CREATE_ROLES);

  const [open, setOpen] = useState(false);
  const [systemCode, setSystemCode] = useState("");
  const [name, setName] = useState("");
  const [riskClassification, setRiskClassification] = useState("");
  const [providerOrDeployer, setProviderOrDeployer] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  if (!canCreate) return null;

  const openDialog = () => {
    setSystemCode("");
    setName("");
    setRiskClassification("");
    setProviderOrDeployer("");
    setDescription("");
    setFailure(null);
    setOpen(true);
  };

  const canSubmit =
    systemCode.trim() !== "" &&
    name.trim() !== "" &&
    riskClassification !== "" &&
    providerOrDeployer !== "";

  const submit = async () => {
    setSaving(true);
    setFailure(null);
    try {
      const res = await fetch("/api/v1/ai-act/systems", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemCode: systemCode.trim(),
          name: name.trim(),
          riskClassification,
          providerOrDeployer,
          ...(description.trim() ? { description: description.trim() } : {}),
        }),
      });
      if (!res.ok) {
        setFailure(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("systemCreate.failed"),
          ),
        );
        return;
      }
      toast.success(t("systemCreate.created"));
      setOpen(false);
      onCreated();
    } catch {
      setFailure(t("systemCreate.failed"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button onClick={openDialog}>
        <Plus className="h-4 w-4 mr-2" />
        {t("addSystem")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("addSystem")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <label className="block text-sm font-medium">
              {t("systemDetail.systemCode")}
              <input
                required
                value={systemCode}
                maxLength={30}
                placeholder={t("systemCreate.codePlaceholder")}
                onChange={(e) => setSystemCode(e.target.value)}
                className={FIELD}
              />
            </label>
            <label className="block text-sm font-medium">
              {t("shared.name")}
              <input
                required
                value={name}
                maxLength={500}
                onChange={(e) => setName(e.target.value)}
                className={FIELD}
              />
            </label>
            <label className="block text-sm font-medium">
              {t("systemDetail.riskClass")}
              <select
                required
                value={riskClassification}
                onChange={(e) => setRiskClassification(e.target.value)}
                className={FIELD}
              >
                <option value="">{t("shared.selectPlaceholder")}</option>
                {RISK_CLASSES.map((v) => (
                  <option key={v} value={v}>
                    {t(`systemDetail.riskOption.${v}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              {t("systemDetail.role")}
              <select
                required
                value={providerOrDeployer}
                onChange={(e) => setProviderOrDeployer(e.target.value)}
                className={FIELD}
              >
                <option value="">{t("shared.selectPlaceholder")}</option>
                {ROLES.map((v) => (
                  <option key={v} value={v}>
                    {t(`systemDetail.roleOption.${v}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-medium">
              {t("shared.description")}
              <textarea
                value={description}
                rows={3}
                maxLength={5000}
                onChange={(e) => setDescription(e.target.value)}
                className={FIELD}
              />
            </label>
            {failure && (
              <p role="alert" className="text-sm text-destructive">
                {failure}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {tCommon("actions.cancel")}
            </Button>
            <Button
              onClick={() => void submit()}
              disabled={!canSubmit || saving}
            >
              {saving && <Loader2 size={14} className="animate-spin" />}
              {tCommon("actions.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
