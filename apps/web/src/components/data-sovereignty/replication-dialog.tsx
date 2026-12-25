"use client";

// [OP-520] Create a cross-region replication (POST
// /data-sovereignty/replications, withAuth("admin")). Fields are those of
// createCrossRegionReplicationSchema that a person chooses; the table lists
// and GDPR safeguards keep their schema defaults. A new replication starts
// as `pending_approval` and is activated from the list.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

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
import { enumLabel } from "@/lib/enum-label";

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";
const REPLICATION_TYPES = ["async", "sync"] as const;

export interface RegionOption {
  id: string;
  code: string;
  name: string;
}

export function ReplicationDialog({
  regions,
  onClose,
  onCreated,
}: {
  regions: RegionOption[];
  onClose: () => void;
  onCreated: () => void | Promise<void>;
}) {
  const t = useTranslations("dataSovereignty");
  const apiErrorMessage = useApiErrorMessage();
  const [sourceRegionId, setSourceRegionId] = useState("");
  const [targetRegionId, setTargetRegionId] = useState("");
  const [replicationType, setReplicationType] = useState<string>("async");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const sameRegion = sourceRegionId !== "" && sourceRegionId === targetRegionId;
  const complete =
    sourceRegionId !== "" && targetRegionId !== "" && !sameRegion;

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/data-sovereignty/replications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceRegionId,
          targetRegionId,
          replicationType,
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("replications.form.saveFailed"),
          ),
        );
        return;
      }
      onClose();
      await onCreated();
    } finally {
      setSaving(false);
    }
  };

  const regionSelect = (
    labelText: string,
    value: string,
    set: (v: string) => void,
  ) => (
    <label className="flex flex-col gap-1 text-sm">
      {labelText}
      <select
        className={SELECT_CLASS}
        value={value}
        required
        onChange={(e) => set(e.target.value)}
      >
        <option value="">{t("replications.form.choose")}</option>
        {regions.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("replications.form.title")}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete && !saving) void submit();
          }}
        >
          {regionSelect(
            t("replications.sourceRegion"),
            sourceRegionId,
            setSourceRegionId,
          )}
          {regionSelect(
            t("replications.targetRegion"),
            targetRegionId,
            setTargetRegionId,
          )}
          <label className="flex flex-col gap-1 text-sm">
            {t("replications.type")}
            <select
              className={SELECT_CLASS}
              value={replicationType}
              onChange={(e) => setReplicationType(e.target.value)}
            >
              {REPLICATION_TYPES.map((v) => (
                <option key={v} value={v}>
                  {enumLabel(t, "replicationTypes", v)}
                </option>
              ))}
            </select>
          </label>
          {sameRegion && (
            <p className="text-sm text-red-700">
              {t("replications.form.sameRegion")}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={onClose}
            >
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={saving || !complete}>
              {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("replications.form.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
