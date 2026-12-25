"use client";

import { useState, useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  Shield,
  KeyRound,
  Loader2,
  ExternalLink,
  AlertTriangle,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { safeExternalHref } from "@grc/ui";
import { useEnumLabel } from "@/lib/enum-label";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse, apiErrorFromBody } from "@/lib/api-client";

// ── Types ─────────────────────────────────────────────────────

interface SsoConfigData {
  id: string;
  provider: "saml" | "oidc";
  displayName: string | null;
  samlMetadataUrl: string | null;
  samlEntityId: string | null;
  samlSsoUrl: string | null;
  samlCertificate: string | null;
  samlAttributeMapping: Record<string, string> | null;
  oidcDiscoveryUrl: string | null;
  oidcClientId: string | null;
  oidcClientSecret: string | null;
  oidcScopes: string | null;
  oidcClaimMapping: Record<string, string> | null;
  isActive: boolean;
  enforceSSO: boolean;
  defaultRole: string;
  groupRoleMapping: Record<string, string>;
  autoProvision: boolean;
}

type TabKey = "saml" | "oidc";

// [OP-496] Labels come from the shared `roles` catalogue.
const ROLES = [
  "viewer",
  "admin",
  "risk_manager",
  "control_owner",
  "auditor",
  "dpo",
  "process_owner",
];

// [OP-245 · Shape A] The page made its fetch in an effect and wrote the
// result back via `setConfig` and `populateForm` into fourteen form fields
// (`react-hooks/set-state-in-effect`); `populateForm` was located
// below its first use (`react-hooks/immutability`). The fetch
// now lives in `@tanstack/react-query`. The form is — as in Wave 7b
// for `processes/[id]/ropa` — a component of its own that is MOUNTED with the
// loaded state: the server state is the SEED of the form, React
// sets the initial values on mount, a mirroring effect is no longer needed.
// The feedback messages (`error`/`success`) stay on the page, so that
// remounting after saving does not erase the success message.
export default function SsoConfigPage() {
  const t = useTranslations("identity");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  // As before, the response is read regardless of the status; without `data`
  // there is no configuration yet (`null` → the form saves via POST).
  // A network or parse error ends up in the query's error state and is
  // shown below as `loadError`.
  const {
    data: config = null,
    isPending: loading,
    isError,
    refetch,
  } = useQuery<SsoConfigData | null>({
    queryKey: ["admin", "sso"],
    queryFn: async () => {
      const res = await fetch("/api/v1/admin/sso");
      const json = await res.json();
      return (json.data ?? null) as SsoConfigData | null;
    },
  });

  // The key is incremented ONLY via `fetchConfig()` — since OP-249 only
  // after saving, no longer when toggling "active" (see
  // `handleToggleActive`). A background fetch leaves the inputs in place.
  const [seedVersion, setSeedVersion] = useState(0);
  const fetchConfig = useCallback(async () => {
    await refetch();
    setSeedVersion((v) => v + 1);
  }, [refetch]);

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <SsoConfigForm
      key={seedVersion}
      config={config}
      error={error || (isError ? t("loadError") : "")}
      success={success}
      setError={setError}
      setSuccess={setSuccess}
      fetchConfig={fetchConfig}
    />
  );
}

function SsoConfigForm({
  config,
  error,
  success,
  setError,
  setSuccess,
  fetchConfig,
}: {
  config: SsoConfigData | null;
  error: string;
  success: string;
  setError: (message: string) => void;
  setSuccess: (message: string) => void;
  fetchConfig: () => Promise<void>;
}) {
  const t = useTranslations("identity");
  const apiErrorMessage = useApiErrorMessage();
  const label = useEnumLabel();
  const [activeTab, setActiveTab] = useState<TabKey>(
    config?.provider ?? "saml",
  );
  const [saving, setSaving] = useState(false);
  const [showEnforceDialog, setShowEnforceDialog] = useState(false);

  // [OP-249] Deliberate change of behaviour: the "active" switch keeps its
  // OWN state and no longer reloads the form. Until now
  // `handleToggleActive` called `fetchConfig()`, which incremented the page's
  // `seedVersion` key and remounted this component — in the process every
  // field was reseeded from the server state and everything the administrator
  // had not yet saved was lost. Toggling now only changes the
  // active state; all other inputs stay untouched. A real
  // reload of the page (and saving) still seeds from the server.
  const [isActive, setIsActive] = useState(config?.isActive ?? false);

  // Form state — seeded from `config` exactly as `populateForm` did.
  const [displayName, setDisplayName] = useState(config?.displayName ?? "");
  const [defaultRole, setDefaultRole] = useState(
    config?.defaultRole ?? "viewer",
  );
  const [autoProvision, setAutoProvision] = useState(
    config?.autoProvision ?? true,
  );
  const [enforceSSO, setEnforceSSO] = useState(config?.enforceSSO ?? false);
  // SAML
  const [samlMetadataUrl, setSamlMetadataUrl] = useState(
    config?.samlMetadataUrl ?? "",
  );
  const [samlEntityId, setSamlEntityId] = useState(config?.samlEntityId ?? "");
  const [samlSsoUrl, setSamlSsoUrl] = useState(config?.samlSsoUrl ?? "");
  const [samlCertificate, setSamlCertificate] = useState(
    config?.samlCertificate ?? "",
  );
  // OIDC — as before, the secret is never played back into the field.
  const [oidcDiscoveryUrl, setOidcDiscoveryUrl] = useState(
    config?.oidcDiscoveryUrl ?? "",
  );
  const [oidcClientId, setOidcClientId] = useState(config?.oidcClientId ?? "");
  const [oidcClientSecret, setOidcClientSecret] = useState("");
  const [oidcScopes, setOidcScopes] = useState(
    config?.oidcScopes ?? "openid profile email",
  );
  // Group mapping
  const [groupMappings, setGroupMappings] = useState<
    Array<{ group: string; role: string }>
  >(() =>
    Object.entries(config?.groupRoleMapping ?? {}).map(([group, role]) => ({
      group,
      role,
    })),
  );

  async function handleLoadMetadata() {
    if (!samlMetadataUrl) return;
    setError("");
    try {
      const res = await fetch("/api/v1/admin/sso/metadata", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ metadataUrl: samlMetadataUrl }),
      });
      const json = await res.json();
      if (!res.ok) throw apiErrorFromBody(res.status, json);
      setSamlEntityId(json.data.entityId);
      setSamlSsoUrl(json.data.ssoUrl);
      setSamlCertificate(json.data.certificate);
      setSuccess(t("metadataLoaded"));
    } catch (err) {
      setError(apiErrorMessage(err, t("metadataError")));
    }
  }

  async function handleAutoDiscover() {
    if (!oidcDiscoveryUrl) return;
    setError("");
    try {
      const res = await fetch("/api/v1/admin/sso/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ discoveryUrl: oidcDiscoveryUrl }),
      });
      const json = await res.json();
      if (!res.ok) throw apiErrorFromBody(res.status, json);
      setSuccess(t("discoverySuccess"));
    } catch (err) {
      setError(apiErrorMessage(err, t("discoveryError")));
    }
  }

  async function handleSave() {
    setSaving(true);
    setError("");
    setSuccess("");

    const groupRoleMapping: Record<string, string> = {};
    for (const m of groupMappings) {
      if (m.group.trim()) groupRoleMapping[m.group.trim()] = m.role;
    }

    const payload = {
      provider: activeTab,
      displayName: displayName || null,
      defaultRole,
      autoProvision,
      enforceSSO,
      groupRoleMapping,
      ...(activeTab === "saml"
        ? {
            samlMetadataUrl: samlMetadataUrl || null,
            samlEntityId: samlEntityId || null,
            samlSsoUrl: samlSsoUrl || null,
            samlCertificate: samlCertificate || null,
          }
        : {
            oidcDiscoveryUrl: oidcDiscoveryUrl || null,
            oidcClientId: oidcClientId || null,
            ...(oidcClientSecret ? { oidcClientSecret } : {}),
            oidcScopes: oidcScopes || null,
          }),
    };

    try {
      const method = config ? "PUT" : "POST";
      const res = await fetch("/api/v1/admin/sso", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw apiErrorFromBody(res.status, json);
      setSuccess(t("saveSuccess"));
      fetchConfig();
    } catch (err) {
      setError(apiErrorMessage(err, t("saveError")));
    } finally {
      setSaving(false);
    }
  }

  async function handleTestLogin() {
    setError("");
    try {
      const res = await fetch("/api/v1/admin/sso/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: activeTab }),
      });
      const json = await res.json();
      if (!res.ok) throw apiErrorFromBody(res.status, json);
      // [ARCTOS-FULL-2026-08-31 / WP12 · S12-12] `window.open()` executes a
      // `javascript:` target in the OPENER's origin. `redirectUrl` derives
      // from the IdP login URL that an org admin configures, so one admin
      // could plant a payload that runs in a second admin's session the
      // moment they click "test SSO". An IdP endpoint is always an absolute
      // https(/http) URL, so the scheme allow-list costs nothing here.
      const target = safeExternalHref(json.data.redirectUrl);
      if (!target) throw new Error(t("testError"));
      window.open(target, "sso-test", "width=600,height=700");
    } catch (err) {
      setError(apiErrorMessage(err, t("testError")));
    }
  }

  async function handleToggleActive() {
    const newActive = !isActive;
    try {
      const res = await fetch("/api/v1/admin/sso", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: newActive }),
      });
      if (!res.ok) throw await apiErrorFromResponse(res);
      // [OP-249] Previously this read `fetchConfig()`, which remounted the
      // component and thereby discarded unsaved inputs. The switch
      // now only takes over its own state — it has already been persisted by
      // the PUT above.
      setIsActive(newActive);
    } catch (err) {
      setError(apiErrorMessage(err, t("toggleError")));
    }
  }

  function addGroupMapping() {
    setGroupMappings([...groupMappings, { group: "", role: "viewer" }]);
  }

  function removeGroupMapping(index: number) {
    setGroupMappings(groupMappings.filter((_, i) => i !== index));
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("ssoTitle")}</h1>
          <p className="text-sm text-gray-500">{t("ssoDescription")}</p>
        </div>
        {config && (
          <div className="flex items-center gap-3">
            <Badge
              variant="outline"
              className={
                isActive
                  ? "border-green-200 bg-green-50 text-green-700"
                  : "border-gray-200 bg-gray-50 text-gray-500"
              }
            >
              {isActive ? t("active") : t("inactive")}
            </Badge>
            <Switch checked={isActive} onCheckedChange={handleToggleActive} />
          </div>
        )}
      </div>

      {/* Feedback messages */}
      {error && (
        <div className="rounded-md bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded-md bg-green-50 p-3 text-sm text-green-700">
          {success}
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b">
        <button
          onClick={() => setActiveTab("saml")}
          className={`px-4 py-2 text-sm font-medium ${
            activeTab === "saml"
              ? "border-b-2 border-blue-600 text-blue-600"
              : "text-gray-500 hover:text-gray-700"
          }`}
        >
          <Shield className="mr-2 inline h-4 w-4" />
          SAML 2.0
        </button>
        <button
          onClick={() => setActiveTab("oidc")}
          className={`px-4 py-2 text-sm font-medium ${
            activeTab === "oidc"
              ? "border-b-2 border-blue-600 text-blue-600"
              : "text-gray-500 hover:text-gray-700"
          }`}
        >
          <KeyRound className="mr-2 inline h-4 w-4" />
          OIDC
        </button>
      </div>

      {/* SAML Configuration */}
      {activeTab === "saml" && (
        <Card>
          <CardHeader>
            <CardTitle>{t("samlConfig")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700">
                {t("metadataUrl")}
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  type="url"
                  value={samlMetadataUrl}
                  onChange={(e) => setSamlMetadataUrl(e.target.value)}
                  className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm"
                  placeholder="https://idp.example.com/metadata.xml"
                />
                <button
                  onClick={handleLoadMetadata}
                  className="rounded-md bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200"
                >
                  {t("loadMetadata")}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">
                  {t("entityId")}
                </label>
                <input
                  type="text"
                  value={samlEntityId}
                  onChange={(e) => setSamlEntityId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">
                  {t("ssoUrl")}
                </label>
                <input
                  type="url"
                  value={samlSsoUrl}
                  onChange={(e) => setSamlSsoUrl(e.target.value)}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700">
                {t("certificate")}
              </label>
              <textarea
                value={samlCertificate}
                onChange={(e) => setSamlCertificate(e.target.value)}
                rows={4}
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 font-mono text-xs"
                placeholder="MIICx..."
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* OIDC Configuration */}
      {activeTab === "oidc" && (
        <Card>
          <CardHeader>
            <CardTitle>{t("oidcConfig")}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700">
                {t("discoveryUrl")}
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  type="url"
                  value={oidcDiscoveryUrl}
                  onChange={(e) => setOidcDiscoveryUrl(e.target.value)}
                  className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm"
                  placeholder="https://accounts.example.com/.well-known/openid-configuration"
                />
                <button
                  onClick={handleAutoDiscover}
                  className="rounded-md bg-gray-100 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-200"
                >
                  {t("autoDiscover")}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700">
                  {t("clientId")}
                </label>
                <input
                  type="text"
                  value={oidcClientId}
                  onChange={(e) => setOidcClientId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">
                  {t("clientSecret")}
                </label>
                <input
                  type="password"
                  value={oidcClientSecret}
                  onChange={(e) => setOidcClientSecret(e.target.value)}
                  className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                  placeholder={config?.oidcClientSecret ? "********" : ""}
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700">
                {t("scopes")}
              </label>
              <input
                type="text"
                value={oidcScopes}
                onChange={(e) => setOidcScopes(e.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Common Settings */}
      <Card>
        <CardHeader>
          <CardTitle>{t("commonSettings")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700">
                {t("displayName")}
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
                placeholder={t("displayNamePlaceholder")}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700">
                {t("defaultRole")}
              </label>
              <select
                value={defaultRole}
                onChange={(e) => setDefaultRole(e.target.value)}
                className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {label("role", r)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Group-to-Role Mapping */}
          <div>
            <label className="block text-sm font-medium text-gray-700">
              {t("groupRoleMapping")}
            </label>
            <div className="mt-2 space-y-2">
              {groupMappings.map((m, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={m.group}
                    onChange={(e) => {
                      const next = [...groupMappings];
                      next[i] = { ...next[i], group: e.target.value };
                      setGroupMappings(next);
                    }}
                    placeholder={t("idpGroupName")}
                    className="flex-1 rounded-md border border-gray-300 px-3 py-2 text-sm"
                  />
                  <span className="text-gray-400">&rarr;</span>
                  <select
                    value={m.role}
                    onChange={(e) => {
                      const next = [...groupMappings];
                      next[i] = { ...next[i], role: e.target.value };
                      setGroupMappings(next);
                    }}
                    className="rounded-md border border-gray-300 px-3 py-2 text-sm"
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {label("role", r)}
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => removeGroupMapping(i)}
                    className="text-red-500 hover:text-red-700"
                  >
                    &times;
                  </button>
                </div>
              ))}
              <button
                onClick={addGroupMapping}
                className="text-sm text-blue-600 hover:text-blue-800"
              >
                + {t("addMapping")}
              </button>
            </div>
          </div>

          {/* Toggles */}
          <div className="flex items-center justify-between rounded-md border p-3">
            <div>
              <p className="text-sm font-medium">{t("autoProvisionLabel")}</p>
              <p className="text-xs text-gray-500">{t("autoProvisionDesc")}</p>
            </div>
            <Switch
              checked={autoProvision}
              onCheckedChange={setAutoProvision}
            />
          </div>

          <div className="flex items-center justify-between rounded-md border border-amber-200 bg-amber-50 p-3">
            <div>
              <p className="text-sm font-medium">{t("enforceSsoLabel")}</p>
              <p className="text-xs text-gray-500">{t("enforceSsoDesc")}</p>
            </div>
            <Switch
              checked={enforceSSO}
              onCheckedChange={(val) => {
                if (val) {
                  setShowEnforceDialog(true);
                } else {
                  setEnforceSSO(false);
                }
              }}
            />
          </div>
        </CardContent>
      </Card>

      {/* Actions */}
      <div className="flex justify-between">
        <button
          onClick={handleTestLogin}
          disabled={!config}
          className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          <ExternalLink className="mr-2 inline h-4 w-4" />
          {t("testLogin")}
        </button>
        <button
          onClick={handleSave}
          disabled={saving}
          className="rounded-md bg-blue-600 px-6 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="mr-2 inline h-4 w-4 animate-spin" />
          ) : null}
          {t("save")}
        </button>
      </div>

      {/* Enforce SSO confirmation dialog */}
      <Dialog open={showEnforceDialog} onOpenChange={setShowEnforceDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("enforceSsoDialogTitle")}</DialogTitle>
            <DialogDescription>{t("enforceSsoDialogDesc")}</DialogDescription>
          </DialogHeader>
          <div className="flex items-start gap-2 rounded-md bg-amber-50 p-3">
            <AlertTriangle className="h-5 w-5 text-amber-600" />
            <p className="text-sm text-amber-800">{t("enforceSsoWarning")}</p>
          </div>
          <DialogFooter>
            <button
              onClick={() => setShowEnforceDialog(false)}
              className="rounded-md border px-4 py-2 text-sm"
            >
              {t("cancel")}
            </button>
            <button
              onClick={() => {
                setEnforceSSO(true);
                setShowEnforceDialog(false);
              }}
              className="rounded-md bg-amber-600 px-4 py-2 text-sm text-white"
            >
              {t("confirmEnforce")}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
