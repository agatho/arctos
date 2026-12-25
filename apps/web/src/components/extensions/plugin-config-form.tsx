"use client";

// [OP-520] The configuration of one plugin installation
// (`plugin_installation.config`, PATCH /plugins/installations/:id).
//
// When the plugin declares a JSON-Schema-like `configSchema` with
// `properties`, each property gets an input of its type; keys the schema does
// not name are kept as they are. Without a schema the whole object is edited
// as key/value rows, each with its value kind, so a save round-trips the
// object unchanged. The route replaces `config` as a whole, so the complete
// object is sent.

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import {
  VALUE_KINDS,
  kindOf,
  parseValue,
  schemaFields,
  textOf,
  type SchemaField,
  type ValueKind,
} from "@/components/extensions/json-value";

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";

interface Row {
  id: number;
  key: string;
  kind: ValueKind;
  text: string;
}

function rowsOf(config: Record<string, unknown>): Row[] {
  return Object.entries(config).map(([key, value], i) => ({
    id: i,
    key,
    kind: kindOf(value),
    text: textOf(value),
  }));
}

function fieldTextOf(field: SchemaField, value: unknown): string {
  if (value === undefined || value === null) {
    return field.kind === "boolean" ? "false" : "";
  }
  return textOf(value);
}

export function PluginConfigForm({
  installationId,
  schema,
  config,
  canEdit,
  onSaved,
}: {
  installationId: string;
  schema: unknown;
  config: Record<string, unknown>;
  canEdit: boolean;
  onSaved: () => void | Promise<void>;
}) {
  const t = useTranslations("extensions");
  const apiErrorMessage = useApiErrorMessage();
  const fields = useMemo(() => schemaFields(schema), [schema]);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      fields.map((f) => [f.key, fieldTextOf(f, config[f.key])]),
    ),
  );
  const [rows, setRows] = useState<Row[]>(() => rowsOf(config));
  const [nextId, setNextId] = useState(() => Object.keys(config).length);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const build = (): Record<string, unknown> | null => {
    if (fields.length > 0) {
      const out: Record<string, unknown> = { ...config };
      for (const f of fields) {
        const text = values[f.key] ?? "";
        if (text.trim() === "") {
          if (f.required) {
            setError(t("detail.config.required", { key: f.title ?? f.key }));
            return null;
          }
          delete out[f.key];
          continue;
        }
        const parsed = parseValue(f.kind, text);
        if (!parsed.ok || (f.integer && !Number.isInteger(parsed.value))) {
          setError(t("detail.config.invalidValue", { key: f.title ?? f.key }));
          return null;
        }
        out[f.key] = parsed.value;
      }
      return out;
    }
    const out: Record<string, unknown> = {};
    for (const r of rows) {
      const key = r.key.trim();
      if (!key) {
        setError(t("detail.config.emptyKey"));
        return null;
      }
      if (key in out) {
        setError(t("detail.config.duplicateKey", { key }));
        return null;
      }
      const parsed = parseValue(r.kind, r.text);
      if (!parsed.ok) {
        setError(t("detail.config.invalidValue", { key }));
        return null;
      }
      out[key] = parsed.value;
    }
    return out;
  };

  const save = async () => {
    setError(null);
    setSaved(false);
    const next = build();
    if (!next) return;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/v1/plugins/installations/${installationId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ config: next }),
        },
      );
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("detail.config.saveFailed"),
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

  const editor =
    fields.length > 0 ? (
      <div className="grid gap-3">
        {fields.map((f) => {
          const label = f.title ?? f.key;
          const value = values[f.key] ?? "";
          const set = (v: string) =>
            setValues((prev) => ({ ...prev, [f.key]: v }));
          return (
            <div key={f.key} className="grid gap-1 text-sm">
              {f.kind === "boolean" ? (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={value === "true"}
                    onChange={(e) => set(e.target.checked ? "true" : "false")}
                  />
                  {label}
                </label>
              ) : (
                <label className="flex flex-col gap-1">
                  <span>
                    {label}
                    {f.required && " *"}
                  </span>
                  {f.options ? (
                    <select
                      className={SELECT_CLASS}
                      disabled={!canEdit}
                      value={value}
                      onChange={(e) => set(e.target.value)}
                    >
                      <option value="">{t("detail.config.choose")}</option>
                      {f.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : f.kind === "json" ? (
                    <Textarea
                      rows={4}
                      className="font-mono text-xs"
                      disabled={!canEdit}
                      value={value}
                      onChange={(e) => set(e.target.value)}
                    />
                  ) : (
                    <Input
                      type={f.kind === "number" ? "number" : "text"}
                      disabled={!canEdit}
                      value={value}
                      onChange={(e) => set(e.target.value)}
                    />
                  )}
                </label>
              )}
              {f.description && (
                <p className="text-xs text-muted-foreground">{f.description}</p>
              )}
            </div>
          );
        })}
      </div>
    ) : (
      <div className="grid gap-2">
        {rows.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {t("detail.config.empty")}
          </p>
        )}
        {rows.map((r) => {
          const update = (patch: Partial<Row>) =>
            setRows((prev) =>
              prev.map((x) => (x.id === r.id ? { ...x, ...patch } : x)),
            );
          return (
            <div
              key={r.id}
              className="grid gap-2 sm:grid-cols-[1fr_8rem_2fr_auto] items-start"
            >
              <Input
                aria-label={t("detail.config.key")}
                disabled={!canEdit}
                value={r.key}
                onChange={(e) => update({ key: e.target.value })}
              />
              <select
                aria-label={t("detail.config.kind")}
                className={SELECT_CLASS}
                disabled={!canEdit}
                value={r.kind}
                onChange={(e) => update({ kind: e.target.value as ValueKind })}
              >
                {VALUE_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {t(`detail.valueKind.${k}`)}
                  </option>
                ))}
              </select>
              {r.kind === "json" ? (
                <Textarea
                  aria-label={t("detail.config.value")}
                  rows={3}
                  className="font-mono text-xs"
                  disabled={!canEdit}
                  value={r.text}
                  onChange={(e) => update({ text: e.target.value })}
                />
              ) : r.kind === "boolean" ? (
                <select
                  aria-label={t("detail.config.value")}
                  className={SELECT_CLASS}
                  disabled={!canEdit}
                  value={r.text}
                  onChange={(e) => update({ text: e.target.value })}
                >
                  <option value="true">{t("detail.boolean.true")}</option>
                  <option value="false">{t("detail.boolean.false")}</option>
                </select>
              ) : (
                <Input
                  aria-label={t("detail.config.value")}
                  type={r.kind === "number" ? "number" : "text"}
                  disabled={!canEdit}
                  value={r.text}
                  onChange={(e) => update({ text: e.target.value })}
                />
              )}
              {canEdit && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t("detail.config.removeRow")}
                  onClick={() =>
                    setRows((prev) => prev.filter((x) => x.id !== r.id))
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          );
        })}
        {canEdit && (
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setRows((prev) => [
                  ...prev,
                  { id: nextId, key: "", kind: "string", text: "" },
                ]);
                setNextId((n) => n + 1);
              }}
            >
              <Plus className="mr-1 h-4 w-4" />
              {t("detail.config.addRow")}
            </Button>
          </div>
        )}
      </div>
    );

  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (canEdit && !saving) void save();
      }}
    >
      {editor}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {saved && !error && (
        <p className="text-sm text-green-700">{t("detail.config.saved")}</p>
      )}
      {canEdit && (
        <div>
          <Button type="submit" disabled={saving}>
            {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
            {t("detail.config.save")}
          </Button>
        </div>
      )}
    </form>
  );
}
