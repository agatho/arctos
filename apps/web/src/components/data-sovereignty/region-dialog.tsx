"use client";

// [OP-522] Create or edit a data region (POST /data-sovereignty/regions,
// PATCH .../regions/:id). Both routes need a platform administrator
// (requirePlatformAdmin, after withAuth("admin")); the regions page opens
// this dialog only for them. Fields and choices are those of
// createDataRegionSchema / updateDataRegionSchema. The code identifies the
// region and is set once. The update schema cannot clear the endpoint URL or
// the tenant limit, so an empty field leaves the stored value as it is. A
// region is retired by setting its status to "decommissioned"; there is no
// DELETE route.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  complianceFrameworkTagValues,
  dataRegionCodeValues,
  regionStatusValues,
} from "@grc/shared";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";

export interface DataRegionRecord {
  id: string;
  code: string;
  name: string;
  location: string;
  provider: string;
  status: string;
  endpointUrl: string | null;
  complianceTags: string[] | null;
  currentTenants: number;
  maxTenants: number | null;
  isDefault: boolean;
}

function toggle(list: string[], value: string, on: boolean): string[] {
  return on
    ? [...list.filter((v) => v !== value), value]
    : list.filter((v) => v !== value);
}

export function RegionDialog({
  region,
  usedCodes,
  onClose,
  onSaved,
}: {
  /** The region to edit; `null` creates a new one. */
  region: DataRegionRecord | null;
  /** Codes already taken; a new region cannot reuse one (unique). */
  usedCodes: string[];
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const t = useTranslations("dataSovereignty");
  const apiErrorMessage = useApiErrorMessage();
  const [code, setCode] = useState(region?.code ?? "");
  const [name, setName] = useState(region?.name ?? "");
  const [location, setLocation] = useState(region?.location ?? "");
  const [provider, setProvider] = useState(region?.provider ?? "");
  const [endpointUrl, setEndpointUrl] = useState(region?.endpointUrl ?? "");
  const [maxTenants, setMaxTenants] = useState(
    region?.maxTenants ? String(region.maxTenants) : "",
  );
  const [tags, setTags] = useState<string[]>(region?.complianceTags ?? []);
  const [isDefault, setIsDefault] = useState(region?.isDefault ?? false);
  const [status, setStatus] = useState(region?.status ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const freeCodes = dataRegionCodeValues.filter(
    (c) => c === region?.code || !usedCodes.includes(c),
  );
  const maxTenantsValid =
    maxTenants === "" ||
    (Number.isInteger(Number(maxTenants)) && Number(maxTenants) >= 1);
  const complete =
    code !== "" &&
    name.trim() !== "" &&
    location.trim() !== "" &&
    provider.trim() !== "" &&
    maxTenantsValid;

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        name: name.trim(),
        location: location.trim(),
        provider: provider.trim(),
        complianceTags: tags,
        isDefault,
      };
      if (!region) body.code = code;
      if (region && status && status !== region.status) body.status = status;
      if (endpointUrl.trim()) body.endpointUrl = endpointUrl.trim();
      if (maxTenants !== "") body.maxTenants = Number(maxTenants);
      const res = await fetch(
        region
          ? `/api/v1/data-sovereignty/regions/${region.id}`
          : "/api/v1/data-sovereignty/regions",
        {
          method: region ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("regionForm.saveFailed"),
          ),
        );
        return;
      }
      onClose();
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {region ? t("regionForm.editTitle") : t("regionForm.createTitle")}
          </DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (complete && !saving) void submit();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              {t("regionCode")}
              <select
                className={SELECT_CLASS}
                value={code}
                required
                disabled={!!region}
                onChange={(e) => setCode(e.target.value)}
              >
                <option value="">{t("regionForm.choose")}</option>
                {freeCodes.map((c) => (
                  <option key={c} value={c}>
                    {enumLabel(t, "regionCodes", c)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("name")}
              <Input
                value={name}
                maxLength={200}
                required
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("location")}
              <Input
                value={location}
                maxLength={200}
                required
                onChange={(e) => setLocation(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("provider")}
              <Input
                value={provider}
                maxLength={100}
                required
                onChange={(e) => setProvider(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("regionForm.endpointUrl")}
              <Input
                type="url"
                value={endpointUrl}
                maxLength={500}
                onChange={(e) => setEndpointUrl(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("regionForm.maxTenants")}
              <Input
                type="number"
                min={1}
                step={1}
                value={maxTenants}
                onChange={(e) => setMaxTenants(e.target.value)}
              />
            </label>
            {region && (
              <label className="flex flex-col gap-1 text-sm">
                {t("status")}
                <select
                  className={SELECT_CLASS}
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  {regionStatusValues.map((s) => (
                    <option key={s} value={s}>
                      {enumLabel(t, "regionStatus", s)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex items-center gap-2 pt-6 text-sm">
              <input
                type="checkbox"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
              />
              {t("regionForm.isDefault")}
            </label>
          </div>
          <fieldset className="text-sm">
            <legend className="mb-1 font-medium">
              {t("regionForm.complianceTags")}
            </legend>
            <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
              {complianceFrameworkTagValues.map((tag) => (
                <label key={tag} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={tags.includes(tag)}
                    onChange={(e) =>
                      setTags(toggle(tags, tag, e.target.checked))
                    }
                  />
                  {enumLabel(t, "complianceFrameworks", tag)}
                </label>
              ))}
            </div>
          </fieldset>
          {region && (
            <p className="text-xs text-muted-foreground">
              {t("regionForm.retireHint")}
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
              {region ? t("regionForm.save") : t("regionForm.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
