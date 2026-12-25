"use client";

// [OP-520] The organisation's region assignment (PUT
// /data-sovereignty/tenant-config, withAuth("admin"); the GET admits every
// member). The PUT upserts the whole row and its schema defaults
// `retentionPolicy` and `encryptionConfig` to `{}`, so the stored values of
// those two are sent back unchanged instead of being wiped by a save.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { useDateFormat } from "@/lib/format-date";
import type { RegionOption } from "@/components/data-sovereignty/replication-dialog";

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";

export interface TenantConfigRecord {
  primaryRegionId: string;
  backupRegionId: string | null;
  isRegionLocked: boolean;
  lockReason: string | null;
  dataClassification: string;
  retentionPolicy: Record<string, unknown> | null;
  encryptionConfig: Record<string, unknown> | null;
  approvedAt: string | null;
}

export function TenantConfigForm({
  config,
  regions,
  canEdit,
  onSaved,
}: {
  config: TenantConfigRecord | null;
  regions: RegionOption[];
  canEdit: boolean;
  onSaved: () => void | Promise<void>;
}) {
  const tConfig = useTranslations("dataSovereignty");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDateTime } = useDateFormat();
  const [primaryRegionId, setPrimaryRegionId] = useState(
    config?.primaryRegionId ?? "",
  );
  const [backupRegionId, setBackupRegionId] = useState(
    config?.backupRegionId ?? "",
  );
  const [isRegionLocked, setIsRegionLocked] = useState(
    config?.isRegionLocked ?? true,
  );
  const [lockReason, setLockReason] = useState(config?.lockReason ?? "");
  const [dataClassification, setDataClassification] = useState(
    config?.dataClassification ?? "confidential",
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const regionName = (id: string | null | undefined) =>
    regions.find((r) => r.id === id)?.name ?? "—";

  if (!canEdit) {
    if (!config) {
      return (
        <p className="text-sm text-muted-foreground">
          {tConfig("tenantConfig.notConfigured")}
        </p>
      );
    }
    return (
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">
            {tConfig("tenantConfig.primaryRegion")}
          </dt>
          <dd>{regionName(config.primaryRegionId)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {tConfig("tenantConfig.backupRegion")}
          </dt>
          <dd>{regionName(config.backupRegionId)}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {tConfig("tenantConfig.regionLocked")}
          </dt>
          <dd>
            {config.isRegionLocked
              ? tConfig("tenantConfig.yes")
              : tConfig("tenantConfig.no")}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">
            {tConfig("tenantConfig.dataClassification")}
          </dt>
          <dd>{config.dataClassification}</dd>
        </div>
        {config.lockReason && (
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">
              {tConfig("tenantConfig.lockReason")}
            </dt>
            <dd>{config.lockReason}</dd>
          </div>
        )}
        {config.approvedAt && (
          <div>
            <dt className="text-muted-foreground">
              {tConfig("tenantConfig.approvedAt")}
            </dt>
            <dd>{formatDateTime(config.approvedAt)}</dd>
          </div>
        )}
      </dl>
    );
  }

  const complete =
    primaryRegionId !== "" &&
    dataClassification.trim() !== "" &&
    primaryRegionId !== backupRegionId;

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch("/api/v1/data-sovereignty/tenant-config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          primaryRegionId,
          backupRegionId: backupRegionId || null,
          isRegionLocked,
          lockReason: lockReason.trim(),
          dataClassification: dataClassification.trim(),
          retentionPolicy: config?.retentionPolicy ?? {},
          encryptionConfig: config?.encryptionConfig ?? {},
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            tConfig("tenantConfig.saveFailed"),
          ),
        );
        return;
      }
      setSaved(true);
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (complete && !saving) void save();
      }}
    >
      {!config && (
        <p className="text-sm text-muted-foreground">
          {tConfig("tenantConfig.notConfigured")}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          {tConfig("tenantConfig.primaryRegion")}
          <select
            className={SELECT_CLASS}
            value={primaryRegionId}
            required
            onChange={(e) => setPrimaryRegionId(e.target.value)}
          >
            <option value="">{tConfig("tenantConfig.choose")}</option>
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {tConfig("tenantConfig.backupRegion")}
          <select
            className={SELECT_CLASS}
            value={backupRegionId}
            onChange={(e) => setBackupRegionId(e.target.value)}
          >
            <option value="">{tConfig("tenantConfig.none")}</option>
            {regions.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {tConfig("tenantConfig.dataClassification")}
          <Input
            value={dataClassification}
            maxLength={100}
            required
            onChange={(e) => setDataClassification(e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 pt-6 text-sm">
          <input
            type="checkbox"
            checked={isRegionLocked}
            onChange={(e) => setIsRegionLocked(e.target.checked)}
          />
          {tConfig("tenantConfig.regionLocked")}
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm">
        {tConfig("tenantConfig.lockReason")}
        <Input
          value={lockReason}
          maxLength={500}
          onChange={(e) => setLockReason(e.target.value)}
        />
      </label>
      {primaryRegionId !== "" && primaryRegionId === backupRegionId && (
        <p className="text-sm text-red-700">
          {tConfig("tenantConfig.sameRegion")}
        </p>
      )}
      {config?.approvedAt && (
        <p className="text-xs text-muted-foreground">
          {tConfig("tenantConfig.lastApproved", {
            date: formatDateTime(config.approvedAt),
          })}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {saved && !error && (
        <p className="text-sm text-green-700">
          {tConfig("tenantConfig.saved")}
        </p>
      )}
      <div>
        <Button type="submit" disabled={saving || !complete}>
          {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
          {tConfig("tenantConfig.save")}
        </Button>
      </div>
    </form>
  );
}
