"use client";

// [OP-520] Register or edit an OAuth2 developer app. The fields are those of
// createDeveloperAppSchema (POST /api/v1/developer-apps) and its partial
// (PATCH /api/v1/developer-apps/:id), both admin only. The body is checked
// against the schema before it is sent, so the form cannot submit what the
// route would reject.
//
// An edit always sends `grantTypes`: the update schema is the create schema
// made partial, and that field carries a default, so leaving it out would
// reset it to ["authorization_code"].
//
// The client secret the create route returns is shown once, then dropped
// from state when the dialog closes.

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
import { createDeveloperAppSchema } from "@grc/shared";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";
import { SecretReveal } from "@/components/developer-portal/secret-reveal";

const GRANT_TYPES =
  createDeveloperAppSchema.shape.grantTypes.unwrap().element.options;

type GrantType = (typeof GRANT_TYPES)[number];

const URL_FIELDS = ["homepageUrl", "privacyUrl", "tosUrl", "logoUrl"] as const;
type UrlField = (typeof URL_FIELDS)[number];

interface DeveloperAppValues {
  id: string;
  name: string;
  description: string | null;
  redirectUris: string[] | null;
  grantTypes: string[] | null;
  homepageUrl?: string | null;
  privacyUrl?: string | null;
  tosUrl?: string | null;
  logoUrl?: string | null;
}

interface CreatedCredentials {
  clientId: string;
  clientSecret: string;
}

export function DeveloperAppDialog({
  open,
  onOpenChange,
  app,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The app to edit; absent to register a new one. */
  app?: DeveloperAppValues | null;
  onSaved: () => void | Promise<void>;
}) {
  const t = useTranslations("developerPortal");
  const apiErrorMessage = useApiErrorMessage();
  const editing = Boolean(app);

  const [name, setName] = useState(app?.name ?? "");
  const [description, setDescription] = useState(app?.description ?? "");
  const [redirectUris, setRedirectUris] = useState(
    (app?.redirectUris ?? []).join("\n"),
  );
  const [grantTypes, setGrantTypes] = useState<GrantType[]>(
    app
      ? GRANT_TYPES.filter((g) => (app.grantTypes ?? []).includes(g))
      : ["authorization_code"],
  );
  const [urls, setUrls] = useState<Record<UrlField, string>>({
    homepageUrl: app?.homepageUrl ?? "",
    privacyUrl: app?.privacyUrl ?? "",
    tosUrl: app?.tosUrl ?? "",
    logoUrl: app?.logoUrl ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedCredentials | null>(null);

  const body = {
    name: name.trim(),
    ...(editing || description.trim()
      ? { description: description.trim() }
      : {}),
    redirectUris: redirectUris
      .split(/\s+/)
      .map((u) => u.trim())
      .filter(Boolean),
    grantTypes,
    ...Object.fromEntries(
      URL_FIELDS.filter((f) => urls[f].trim() !== "").map((f) => [
        f,
        urls[f].trim(),
      ]),
    ),
  };
  const complete = createDeveloperAppSchema.safeParse(body).success;
  const urlLabels: [UrlField, string][] = [
    ["homepageUrl", t("appForm.homepageUrl")],
    ["privacyUrl", t("appForm.privacyUrl")],
    ["tosUrl", t("appForm.tosUrl")],
    ["logoUrl", t("appForm.logoUrl")],
  ];

  const close = () => {
    setCreated(null);
    setError(null);
    onOpenChange(false);
  };

  const toggleGrant = (g: GrantType) =>
    setGrantTypes((prev) =>
      prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g],
    );

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(
        app ? `/api/v1/developer-apps/${app.id}` : "/api/v1/developer-apps",
        {
          method: app ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            app ? t("appForm.saveFailed") : t("appForm.createFailed"),
          ),
        );
        return;
      }
      await onSaved();
      if (app) {
        close();
        return;
      }
      const json = (await res.json()) as {
        data?: { clientId?: string; clientSecret?: string };
      };
      if (json.data?.clientId && json.data.clientSecret) {
        setCreated({
          clientId: json.data.clientId,
          clientSecret: json.data.clientSecret,
        });
      } else {
        close();
      }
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
          <DialogTitle>
            {editing ? t("appForm.editTitle") : t("appForm.title")}
          </DialogTitle>
          <DialogDescription>{t("appForm.description")}</DialogDescription>
        </DialogHeader>
        {created ? (
          <div className="space-y-4">
            <div className="space-y-1 text-sm">
              <p className="font-medium">{t("apps.clientId")}</p>
              <code
                data-testid="client-id"
                className="block break-all rounded border px-3 py-2 font-mono text-xs"
              >
                {created.clientId}
              </code>
            </div>
            <SecretReveal
              label={t("appForm.secretLabel")}
              value={created.clientSecret}
            />
            <DialogFooter>
              <Button type="button" onClick={close}>
                {t("appForm.done")}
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
              {t("appForm.name")}
              <Input
                value={name}
                maxLength={255}
                required
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("appForm.descriptionField")}
              <Textarea
                value={description}
                maxLength={2000}
                rows={2}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("appForm.redirectUris")}
              <Textarea
                value={redirectUris}
                rows={3}
                required
                placeholder={t("appForm.redirectUrisHint")}
                onChange={(e) => setRedirectUris(e.target.value)}
              />
            </label>
            <fieldset className="flex flex-col gap-1 text-sm">
              <legend className="mb-1">{t("appForm.grantTypes")}</legend>
              {GRANT_TYPES.map((g) => (
                <label key={g} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={grantTypes.includes(g)}
                    onChange={() => toggleGrant(g)}
                  />
                  {enumLabel(t, "apps.grantType", g)}
                </label>
              ))}
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              {urlLabels.map(([f, fieldLabel]) => (
                <label key={f} className="flex flex-col gap-1 text-sm">
                  {fieldLabel}
                  <Input
                    type="url"
                    value={urls[f]}
                    maxLength={500}
                    onChange={(e) =>
                      setUrls((prev) => ({ ...prev, [f]: e.target.value }))
                    }
                  />
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              {t("appForm.validationHint")}
            </p>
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
                {t("appForm.cancel")}
              </Button>
              <Button type="submit" disabled={saving || !complete}>
                {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
                {editing ? t("appForm.save") : t("appForm.create")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
