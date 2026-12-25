"use client";

// [OP-470] Form controls shared by the platform administration workflow
// dialogs: labelled fields, a native select, an entity-record picker built
// from /api/v1/workflow-entities, and user pickers.

import { useEffect, useId, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  useOrgUsers,
  useWorkflowEntities,
  type OrgUser,
} from "@/components/admin-workflows/api";

const SELECT_CLASS =
  "flex h-9 w-full rounded-md border border-gray-300 bg-white px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/20 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-950";

export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={htmlFor}>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function NativeSelect({
  id,
  value,
  onChange,
  options,
  placeholder,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<{ value: string; label: string }>;
  placeholder?: string;
  disabled?: boolean;
}) {
  return (
    <select
      id={id}
      className={SELECT_CLASS}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
    >
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md bg-red-50 p-2 text-sm text-red-700">
      {message}
    </p>
  );
}

/** Translated label of an entity type, the raw key when unknown. */
export function useEntityTypeLabel() {
  const t = useTranslations("admin");
  return (type: string | null | undefined) =>
    type && t.has(`workflowForms.entityTypes.${type}`)
      ? t(`workflowForms.entityTypes.${type}`)
      : (type ?? "");
}

/**
 * [OP-477] Translated label of a registry field (column name), the raw name
 * when unknown. The reminder, data-quality and data-links pages showed
 * `review_date` where a reader expects "Review date".
 */
export function useWorkflowFieldLabel() {
  const t = useTranslations("admin");
  return (field: string | null | undefined) =>
    field && t.has(`workflowForms.fields.${field}`)
      ? t(`workflowForms.fields.${field}`)
      : (field ?? "");
}

export interface EntityRef {
  entityType: string;
  entityId: string;
}

/**
 * Record type + record. `fixedType` locks the type (a workflow bound to one
 * entity type); `types` limits the offered types.
 */
export function EntityPicker({
  value,
  onChange,
  fixedType,
  types,
}: {
  value: EntityRef;
  onChange: (value: EntityRef) => void;
  fixedType?: string | null;
  types?: readonly string[];
}) {
  const t = useTranslations("admin");
  const typeLabel = useEntityTypeLabel();
  const id = useId();
  const { data: entities = [] } = useWorkflowEntities();
  const [search, setSearch] = useState("");
  const type = fixedType || value.entityType;

  useEffect(() => {
    if (fixedType && value.entityType !== fixedType) {
      onChange({ entityType: fixedType, entityId: "" });
    }
  }, [fixedType, value.entityType, onChange]);

  const { data: records = [], isFetching } = useQuery<
    Array<{ id: string; label: string }>
  >({
    queryKey: ["workflow-entities", type, "records", search],
    enabled: !!type,
    queryFn: async () => {
      const q = search.trim() ? `?q=${encodeURIComponent(search.trim())}` : "";
      const res = await fetch(`/api/v1/workflow-entities/${type}/records${q}`);
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as Array<{ id: string; label: string }>;
    },
  });

  const offered = entities.filter((e) => !types || types.includes(e.type));

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={t("workflowForms.entityType")} htmlFor={`${id}-type`}>
        <NativeSelect
          id={`${id}-type`}
          value={type}
          disabled={!!fixedType}
          placeholder={t("workflowForms.select")}
          onChange={(v) => onChange({ entityType: v, entityId: "" })}
          options={offered.map((e) => ({
            value: e.type,
            label: typeLabel(e.type),
          }))}
        />
      </Field>
      <Field label={t("workflowForms.record")} htmlFor={`${id}-record`}>
        <Input
          aria-label={t("workflowForms.searchRecord")}
          placeholder={t("workflowForms.searchRecord")}
          value={search}
          disabled={!type}
          onChange={(e) => setSearch(e.target.value)}
          className="mb-1"
        />
        <NativeSelect
          id={`${id}-record`}
          value={value.entityId}
          disabled={!type || isFetching}
          placeholder={
            records.length === 0 && type
              ? t("workflowForms.noRecords")
              : t("workflowForms.select")
          }
          onChange={(v) => onChange({ entityType: type, entityId: v })}
          options={records.map((r) => ({
            value: r.id,
            label: r.label || r.id,
          }))}
        />
      </Field>
    </div>
  );
}

function userLabel(u: OrgUser): string {
  return u.name ? `${u.name} (${u.email})` : u.email;
}

export function UserSelect({
  id,
  value,
  onChange,
  allowEmpty,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  allowEmpty?: boolean;
}) {
  const t = useTranslations("admin");
  const { data: users = [] } = useOrgUsers();
  return (
    <NativeSelect
      id={id}
      value={value}
      onChange={onChange}
      placeholder={
        allowEmpty ? t("workflowForms.nobody") : t("workflowForms.select")
      }
      options={users.map((u) => ({ value: u.id, label: userLabel(u) }))}
    />
  );
}

/**
 * Several users, in the order they were ticked (the order matters for review
 * cycles: it is the reviewing order).
 */
export function UserMultiSelect({
  value,
  onChange,
  label,
}: {
  value: readonly string[];
  onChange: (value: string[]) => void;
  label: string;
}) {
  const { data: users = [] } = useOrgUsers();
  const id = useId();
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{label}</legend>
      <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">
        {users.map((u) => {
          const index = value.indexOf(u.id);
          return (
            <label
              key={u.id}
              htmlFor={`${id}-${u.id}`}
              className="flex items-center gap-2 text-sm"
            >
              <input
                id={`${id}-${u.id}`}
                type="checkbox"
                checked={index >= 0}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [...value, u.id]
                      : value.filter((v) => v !== u.id),
                  )
                }
              />
              {index >= 0 && (
                <span className="font-mono text-xs text-muted-foreground">
                  {index + 1}.
                </span>
              )}
              {userLabel(u)}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
