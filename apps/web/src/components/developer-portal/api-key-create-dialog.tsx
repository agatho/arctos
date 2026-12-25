"use client";

// [OP-520] Create an API key. The overview's "Create API key" button pointed
// at /developer-portal/api-keys/new, a page that never existed; it now opens
// this dialog on the API key list. The fields are those of
// createApiKeySchema (POST /api/v1/api-keys, admin only). The plaintext
// secret the route returns is shown once, then dropped from state when the
// dialog closes.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import { SecretReveal } from "@/components/developer-portal/secret-reveal";

interface ScopeOption {
  id: string;
  key: string;
  name: string;
  readWrite: string;
}

const isIntInRange = (raw: string, min: number, max: number) => {
  const n = Number(raw);
  return raw.trim() !== "" && Number.isInteger(n) && n >= min && n <= max;
};

export function ApiKeyCreateDialog({
  open,
  onOpenChange,
  scopes,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scopes: ScopeOption[];
  onCreated: () => void | Promise<void>;
}) {
  const t = useTranslations("developerPortal");
  const apiErrorMessage = useApiErrorMessage();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [perMinute, setPerMinute] = useState("60");
  const [perDay, setPerDay] = useState("10000");
  const [allowedIps, setAllowedIps] = useState("");
  const [scopeIds, setScopeIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);

  const ipList = allowedIps
    .split(/[\s,]+/)
    .map((ip) => ip.trim())
    .filter(Boolean);
  const complete =
    name.trim() !== "" &&
    scopeIds.length > 0 &&
    isIntInRange(perMinute, 1, 10000) &&
    isIntInRange(perDay, 1, 1000000) &&
    ipList.length <= 50 &&
    ipList.every((ip) => ip.length <= 45);

  const reset = () => {
    setName("");
    setDescription("");
    setExpiresOn("");
    setPerMinute("60");
    setPerDay("10000");
    setAllowedIps("");
    setScopeIds([]);
    setError(null);
    setSecret(null);
  };

  const close = () => {
    reset();
    onOpenChange(false);
  };

  const toggleScope = (id: string) =>
    setScopeIds((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id],
    );

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/api-keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
          // The key expires at the end of the chosen day, local time.
          ...(expiresOn
            ? { expiresAt: new Date(`${expiresOn}T23:59:59`).toISOString() }
            : {}),
          rateLimitPerMinute: Number(perMinute),
          rateLimitPerDay: Number(perDay),
          allowedIps: ipList,
          scopeIds,
        }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("keyForm.createFailed"),
          ),
        );
        return;
      }
      const body = (await res.json()) as { data?: { secret?: string } };
      setSecret(body.data?.secret ?? null);
      await onCreated();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) close();
        else onOpenChange(true);
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("keyForm.title")}</DialogTitle>
          <DialogDescription>{t("keyForm.description")}</DialogDescription>
        </DialogHeader>
        {secret ? (
          <div className="space-y-4">
            <SecretReveal label={t("keyForm.secretLabel")} value={secret} />
            <DialogFooter>
              <Button type="button" onClick={close}>
                {t("keyForm.done")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (complete && !saving) void submit();
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              {t("keyForm.name")}
              <Input
                value={name}
                maxLength={255}
                required
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("keyForm.descriptionField")}
              <Textarea
                value={description}
                maxLength={2000}
                rows={2}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex flex-col gap-1 text-sm">
                {t("keyForm.expiresOn")}
                <Input
                  type="date"
                  value={expiresOn}
                  onChange={(e) => setExpiresOn(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("keyForm.rateLimitPerMinute")}
                <Input
                  type="number"
                  min={1}
                  max={10000}
                  step={1}
                  value={perMinute}
                  required
                  onChange={(e) => setPerMinute(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("keyForm.rateLimitPerDay")}
                <Input
                  type="number"
                  min={1}
                  max={1000000}
                  step={1}
                  value={perDay}
                  required
                  onChange={(e) => setPerDay(e.target.value)}
                />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm">
              {t("keyForm.allowedIps")}
              <Textarea
                value={allowedIps}
                rows={2}
                placeholder={t("keyForm.allowedIpsHint")}
                onChange={(e) => setAllowedIps(e.target.value)}
              />
            </label>
            <fieldset className="flex flex-col gap-1 text-sm">
              <legend className="mb-1">{t("keyForm.scopes")}</legend>
              {scopes.length === 0 ? (
                <p className="text-muted-foreground">{t("keyForm.noScopes")}</p>
              ) : (
                <div className="grid max-h-48 gap-1 overflow-y-auto rounded border p-2 sm:grid-cols-2">
                  {scopes.map((scope) => (
                    <label
                      key={scope.id}
                      className="flex items-center gap-2"
                      title={scope.name}
                    >
                      <input
                        type="checkbox"
                        checked={scopeIds.includes(scope.id)}
                        onChange={() => toggleScope(scope.id)}
                      />
                      <span className="font-mono text-xs">{scope.key}</span>
                    </label>
                  ))}
                </div>
              )}
            </fieldset>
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
                onClick={close}
              >
                {t("keyForm.cancel")}
              </Button>
              <Button type="submit" disabled={saving || !complete}>
                {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
                {t("keyForm.create")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
