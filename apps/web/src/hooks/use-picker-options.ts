"use client";

// [OP-472] Options for the person and object pickers of the ICS and audit
// create dialogs, read completely (all pages) through `fetchAllPages` so a
// picker never pretends a list is complete when it was cut off.

import { useQuery } from "@tanstack/react-query";
import { fetchAllPages } from "@/lib/api-client";

export type PickerKind =
  "users" | "controls" | "findings" | "risks" | "aiSystems";

interface PickerOption {
  id: string;
  label: string;
}

const SOURCES: Record<PickerKind, string> = {
  users: "/api/v1/users",
  controls: "/api/v1/controls",
  findings: "/api/v1/findings",
  risks: "/api/v1/risks",
  // [OP-540] The AI Act forms (QMS, Art. 5 screening, incidents, corrective
  // actions) asked for the system id as free text.
  aiSystems: "/api/v1/ai-act/systems",
};

interface Row {
  id: string;
  title?: string | null;
  name?: string | null;
  email?: string | null;
  systemCode?: string | null;
}

/** An AI system reads "AIS-001 · Name"; everything else its title or name. */
function rowLabel(r: Row): string {
  if (r.systemCode && r.name) return `${r.systemCode} · ${r.name}`;
  return r.title ?? r.name ?? r.email ?? r.id;
}

export function usePickerOptions(kind: PickerKind, enabled = true) {
  return useQuery<PickerOption[]>({
    queryKey: ["picker-options", kind],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const rows = await fetchAllPages<Row>(SOURCES[kind], { maxPages: 20 });
      return rows
        .map((r) => ({
          id: r.id,
          label: rowLabel(r),
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
    },
  });
}
