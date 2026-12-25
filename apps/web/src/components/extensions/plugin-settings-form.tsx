"use client";

// [OP-520] The settings of one plugin installation (`plugin_setting` rows,
// GET/PUT /plugins/installations/:id/settings).
//
// The route upserts by key and has no delete, so the form edits existing
// values and adds new keys; it does not remove a setting. Secret values come
// back masked: their input starts empty and a secret is only sent when a new
// value is typed. Only changed rows are sent (the route needs at least one).

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import {
  VALUE_KINDS,
  kindOf,
  parseValue,
  textOf,
  type ValueKind,
} from "@/components/extensions/json-value";

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";

export interface PluginSettingRecord {
  id: string;
  key: string;
  value: unknown;
  isSecret: boolean;
}

interface Row {
  id: string;
  key: string;
  kind: ValueKind;
  text: string;
  isSecret: boolean;
  isNew: boolean;
  originalKind: ValueKind;
  originalText: string;
}

function rowsOf(settings: PluginSettingRecord[]): Row[] {
  return settings.map((s) => {
    const kind = s.isSecret ? "string" : kindOf(s.value);
    const text = s.isSecret ? "" : textOf(s.value);
    return {
      id: s.id,
      key: s.key,
      kind,
      text,
      isSecret: s.isSecret,
      isNew: false,
      originalKind: kind,
      originalText: text,
    };
  });
}

function isChanged(r: Row): boolean {
  if (r.isNew) return true;
  if (r.isSecret) return r.text !== "";
  return r.text !== r.originalText || r.kind !== r.originalKind;
}

export function PluginSettingsForm({
  installationId,
  settings,
  canEdit,
  onSaved,
}: {
  installationId: string;
  settings: PluginSettingRecord[];
  canEdit: boolean;
  onSaved: () => void | Promise<void>;
}) {
  const tSettings = useTranslations("extensions");
  const apiErrorMessage = useApiErrorMessage();
  const [rows, setRows] = useState<Row[]>(() => rowsOf(settings));
  const [nextId, setNextId] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const changed = rows.filter(isChanged);

  const update = (id: string, patch: Partial<Row>) =>
    setRows((prev) => prev.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const save = async () => {
    setError(null);
    setSaved(false);
    const keys = new Set(rows.filter((r) => !r.isNew).map((r) => r.key));
    const body: Array<{ key: string; value: unknown; isSecret: boolean }> = [];
    for (const r of changed) {
      const key = r.key.trim();
      if (!key) {
        setError(tSettings("detail.settings.emptyKey"));
        return;
      }
      if (r.isNew) {
        if (keys.has(key)) {
          setError(tSettings("detail.settings.duplicateKey", { key }));
          return;
        }
        keys.add(key);
      }
      const parsed = parseValue(r.kind, r.text);
      if (!parsed.ok) {
        setError(tSettings("detail.settings.invalidValue", { key }));
        return;
      }
      body.push({ key, value: parsed.value, isSecret: r.isSecret });
    }
    if (body.length === 0) return;
    setSaving(true);
    try {
      const res = await fetch(
        `/api/v1/plugins/installations/${installationId}/settings`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ settings: body }),
        },
      );
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            tSettings("detail.settings.saveFailed"),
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
        if (canEdit && !saving && changed.length > 0) void save();
      }}
    >
      {rows.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {tSettings("detail.settings.empty")}
        </p>
      )}
      {rows.map((r) => (
        <div
          key={r.id}
          className="grid gap-2 sm:grid-cols-[1fr_8rem_2fr_auto] items-start"
        >
          {r.isNew ? (
            <Input
              aria-label={tSettings("detail.settings.key")}
              value={r.key}
              onChange={(e) => update(r.id, { key: e.target.value })}
            />
          ) : (
            <span className="py-1.5 font-mono text-sm">{r.key}</span>
          )}
          <select
            aria-label={tSettings("detail.settings.kind")}
            className={SELECT_CLASS}
            disabled={!canEdit || r.isSecret}
            value={r.kind}
            onChange={(e) =>
              update(r.id, { kind: e.target.value as ValueKind })
            }
          >
            {VALUE_KINDS.map((k) => (
              <option key={k} value={k}>
                {tSettings(`detail.valueKind.${k}`)}
              </option>
            ))}
          </select>
          {r.kind === "json" ? (
            <Textarea
              aria-label={tSettings("detail.settings.valueOf", { key: r.key })}
              rows={3}
              className="font-mono text-xs"
              disabled={!canEdit}
              value={r.text}
              onChange={(e) => update(r.id, { text: e.target.value })}
            />
          ) : r.kind === "boolean" ? (
            <select
              aria-label={tSettings("detail.settings.valueOf", { key: r.key })}
              className={SELECT_CLASS}
              disabled={!canEdit}
              value={r.text}
              onChange={(e) => update(r.id, { text: e.target.value })}
            >
              <option value="">{tSettings("detail.config.choose")}</option>
              <option value="true">{tSettings("detail.boolean.true")}</option>
              <option value="false">{tSettings("detail.boolean.false")}</option>
            </select>
          ) : (
            <Input
              aria-label={tSettings("detail.settings.valueOf", { key: r.key })}
              type={
                r.isSecret
                  ? "password"
                  : r.kind === "number"
                    ? "number"
                    : "text"
              }
              placeholder={
                r.isSecret && !r.isNew
                  ? tSettings("detail.settings.secretUnchanged")
                  : undefined
              }
              disabled={!canEdit}
              value={r.text}
              onChange={(e) => update(r.id, { text: e.target.value })}
            />
          )}
          <label className="flex items-center gap-2 py-1.5 text-sm">
            <input
              type="checkbox"
              disabled={!canEdit || !r.isNew}
              checked={r.isSecret}
              onChange={(e) =>
                update(r.id, {
                  isSecret: e.target.checked,
                  kind: e.target.checked ? "string" : r.kind,
                })
              }
            />
            {tSettings("detail.settings.secret")}
          </label>
        </div>
      ))}
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {saved && !error && (
        <p className="text-sm text-green-700">
          {tSettings("detail.settings.saved")}
        </p>
      )}
      {canEdit && (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              const id = `new-${nextId}`;
              setNextId((n) => n + 1);
              setRows((prev) => [
                ...prev,
                {
                  id,
                  key: "",
                  kind: "string",
                  text: "",
                  isSecret: false,
                  isNew: true,
                  originalKind: "string",
                  originalText: "",
                },
              ]);
            }}
          >
            <Plus className="mr-1 h-4 w-4" />
            {tSettings("detail.settings.addRow")}
          </Button>
          <Button type="submit" disabled={saving || changed.length === 0}>
            {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
            {tSettings("detail.settings.save")}
          </Button>
        </div>
      )}
    </form>
  );
}
