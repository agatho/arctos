"use client";

import { useState, useId } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { Plug, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { enumLabel } from "@/lib/enum-label";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

const CONNECTOR_TYPES = [
  {
    key: "aws",
    category: "cloud",
    authMethods: ["service_account", "api_key"],
  },
  {
    key: "azure",
    category: "cloud",
    authMethods: ["oauth2", "service_account"],
  },
  {
    key: "gcp",
    category: "cloud",
    authMethods: ["service_account"],
  },
  {
    key: "entra_id",
    category: "identity",
    authMethods: ["oauth2"],
  },
  {
    key: "google_workspace",
    category: "identity",
    authMethods: ["oauth2", "service_account"],
  },
  { key: "m365", category: "identity", authMethods: ["oauth2"] },
  {
    key: "git_platform",
    category: "devops",
    authMethods: ["api_key", "oauth2"],
  },
  {
    key: "issue_tracker",
    category: "devops",
    authMethods: ["api_key", "oauth2"],
  },
  {
    key: "wiki",
    category: "devops",
    authMethods: ["api_key", "oauth2"],
  },
  {
    key: "endpoint_mgmt",
    category: "it",
    authMethods: ["api_key"],
  },
  {
    key: "network_firewall",
    category: "it",
    authMethods: ["api_key"],
  },
  {
    key: "hr_system",
    category: "identity",
    authMethods: ["api_key", "oauth2"],
  },
  {
    key: "custom_api",
    category: "other",
    authMethods: ["api_key", "basic_auth", "oauth2"],
  },
];

export default function NewConnectorPage() {
  // [ARCTOS-FULL-2026-08-31 / WP12 · S14-09] One id root per component
  // instance, so every <label htmlFor> below points at its own control
  // even when this component is rendered more than once on a page.
  const a11yId = useId();

  const t = useTranslations("connectors");
  const apiErrorMessage = useApiErrorMessage();
  const router = useRouter();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedType, setSelectedType] = useState("");
  const [authMethod, setAuthMethod] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedConnector = CONNECTOR_TYPES.find((c) => c.key === selectedType);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !selectedType || !authMethod) return;

    setSaving(true);
    setError(null);

    try {
      const res = await fetch("/api/v1/connectors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          description: description || undefined,
          connectorType: selectedType,
          providerKey: selectedType,
          authMethod,
          baseUrl: baseUrl || undefined,
        }),
      });

      if (res.ok) {
        const json = await res.json();
        router.push(`/connectors/${json.data.id}`);
      } else {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("newPage.createFailed"),
          ),
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">
          {t("addConnector")}
        </h1>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="rounded-lg border border-gray-200 bg-white p-6 space-y-4">
          <div>
            <label
              htmlFor={`${a11yId}-name`}
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              {t("newPage.name")}
            </label>
            <input
              id={`${a11yId}-name`}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              required
            />
          </div>

          <div>
            <label
              htmlFor={`${a11yId}-description`}
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              {t("newPage.description")}
            </label>
            <textarea
              id={`${a11yId}-description`}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              rows={2}
            />
          </div>

          <div>
            {/* [WP12 · S14-09] The type picker is a grid of buttons acting as
                a radio group; a <label> cannot name a group of buttons.
                role="radiogroup" + aria-labelledby does, and the buttons below
                carry aria-checked. */}
            <span
              id={`${a11yId}-connector-type`}
              className="block text-sm font-medium text-gray-700 mb-2"
            >
              {t("newPage.connectorType")}
            </span>
            <div
              role="radiogroup"
              aria-labelledby={`${a11yId}-connector-type`}
              className="grid grid-cols-3 gap-2"
            >
              {CONNECTOR_TYPES.map((ct) => (
                <button
                  key={ct.key}
                  type="button"
                  onClick={() => {
                    setSelectedType(ct.key);
                    setAuthMethod(ct.authMethods[0]);
                  }}
                  className={`rounded-md border px-3 py-2 text-sm text-left transition-colors ${selectedType === ct.key ? "border-blue-500 bg-blue-50 text-blue-700" : "border-gray-200 hover:bg-gray-50"}`}
                >
                  {enumLabel(t, "connectorTypes", ct.key)}
                </button>
              ))}
            </div>
          </div>

          {selectedConnector && (
            <div>
              <label
                htmlFor={`${a11yId}-auth-method`}
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                {t("newPage.authMethod")}
              </label>
              <select
                id={`${a11yId}-auth-method`}
                value={authMethod}
                onChange={(e) => setAuthMethod(e.target.value)}
                className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              >
                {selectedConnector.authMethods.map((m) => (
                  <option key={m} value={m}>
                    {enumLabel(t, "authMethods", m)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor={`${a11yId}-base-url-optional`}
              className="block text-sm font-medium text-gray-700 mb-1"
            >
              {t("newPage.baseUrl")}
            </label>
            <input
              id={`${a11yId}-base-url-optional`}
              type="url"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              placeholder="https://..."
            />
          </div>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => router.back()}>
            {t("newPage.cancel")}
          </Button>
          <Button
            type="submit"
            disabled={saving || !name || !selectedType || !authMethod}
          >
            {saving ? (
              <Loader2 size={14} className="animate-spin mr-1" />
            ) : (
              <Plug size={14} className="mr-1" />
            )}
            {t("addConnector")}
          </Button>
        </div>
      </form>
    </div>
  );
}
