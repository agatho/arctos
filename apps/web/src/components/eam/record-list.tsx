"use client";

// [OP-389] Shared list-and-create view for the EAM master data pages (org
// units, contexts, data objects, keywords). Those pages showed "Loading..."
// forever next to a create button that did nothing, although their routes
// list and create records. Labels arrive translated from the page.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromResponse } from "@/lib/api-client";

type Row = Record<string, unknown>;

interface RecordColumn {
  key: string;
  label: string;
  render?: (row: Row) => React.ReactNode;
}

interface RecordField {
  name: string;
  label: string;
  type: "text" | "number" | "date" | "select";
  required?: boolean;
  options?: Array<{ value: string; label: string }>;
}

interface RecordListLabels {
  title: string;
  subtitle: string;
  empty: string;
  create: string;
  loadFailed: string;
  createFailed: string;
  none: string;
}

export function EamRecordList({
  endpoint,
  queryKey,
  columns,
  fields,
  labels,
  canCreate = true,
}: {
  endpoint: string;
  queryKey: string;
  columns: RecordColumn[];
  fields: RecordField[];
  labels: RecordListLabels;
  canCreate?: boolean;
}) {
  const apiErrorMessage = useApiErrorMessage();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const list = useQuery<Row[]>({
    queryKey: ["eam", queryKey],
    queryFn: async () => {
      const res = await fetch(endpoint);
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as Row[];
    },
  });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const body: Record<string, unknown> = {};
      for (const f of fields) {
        const v = (values[f.name] ?? "").trim();
        if (v === "") continue;
        body[f.name] = f.type === "number" ? Number(v) : v;
      }
      const res = await fetch(endpoint.split("?")[0]!, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setMessage(
          apiErrorMessage(await apiErrorFromResponse(res), labels.createFailed),
        );
        return;
      }
      setValues({});
      await list.refetch();
    } finally {
      setBusy(false);
    }
  }

  const rows = list.data ?? [];
  const missing = fields.some(
    (f) => f.required && (values[f.name] ?? "").trim() === "",
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{labels.title}</h1>
        <p className="mt-1 text-sm text-gray-500">{labels.subtitle}</p>
      </div>
      {list.isError && (
        <p role="alert" className="text-sm text-red-700">
          {labels.loadFailed}
        </p>
      )}
      <Card>
        <CardContent className="pt-6">
          {list.isPending ? (
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{labels.empty}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    {columns.map((c) => (
                      <th key={c.key} className="py-2 pr-4 font-medium">
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr
                      key={String(r.id ?? i)}
                      className="border-b last:border-0"
                    >
                      {columns.map((c) => (
                        <td key={c.key} className="py-2 pr-4">
                          {c.render
                            ? c.render(r)
                            : r[c.key] === null || r[c.key] === undefined
                              ? labels.none
                              : String(r[c.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {canCreate && (
        <Card>
          <CardHeader>
            <CardTitle>{labels.create}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={create}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:items-end"
            >
              {fields.map((f) => (
                <label key={f.name} className="flex flex-col gap-1 text-sm">
                  {f.label}
                  {f.type === "select" ? (
                    <select
                      className="rounded border px-2 py-1.5"
                      value={values[f.name] ?? ""}
                      onChange={(e) =>
                        setValues((v) => ({ ...v, [f.name]: e.target.value }))
                      }
                      required={f.required}
                    >
                      <option value="">{labels.none}</option>
                      {(f.options ?? []).map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={f.type}
                      className="rounded border px-2 py-1.5"
                      value={values[f.name] ?? ""}
                      onChange={(e) =>
                        setValues((v) => ({ ...v, [f.name]: e.target.value }))
                      }
                      required={f.required}
                    />
                  )}
                </label>
              ))}
              <div className="flex items-center gap-3 lg:col-span-3">
                <Button type="submit" size="sm" disabled={busy || missing}>
                  {labels.create}
                </Button>
                {message && (
                  <span role="status" className="text-sm text-red-700">
                    {message}
                  </span>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
