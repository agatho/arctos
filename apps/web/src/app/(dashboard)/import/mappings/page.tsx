"use client";

import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { LegacyColumnDef as ColumnDef } from "@tanstack/react-table/legacy";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { DataTable } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDateFormat } from "@/lib/format-date";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface MappingRow {
  id: string;
  entityType: string;
  name: string;
  mappingJson: Record<string, string>;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const MAPPINGS_KEY = ["import", "mappings"] as const;

export default function ImportMappingsPage() {
  const t = useTranslations("import");
  const { formatDate } = useDateFormat();
  const queryClient = useQueryClient();

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The toast on error stays as before, and
  // the list then stays empty.
  const { data: mappings = [], isPending: loading } = useQuery<MappingRow[]>({
    queryKey: MAPPINGS_KEY,
    queryFn: async () => {
      try {
        const res = await fetch("/api/v1/import/mappings");
        if (!res.ok) throw new Error("Failed to fetch");
        const data = await res.json();
        return data.data as MappingRow[];
      } catch {
        toast.error(t("toasts.mappingsLoadFailed"));
        return [];
      }
    },
  });

  const handleDelete = useCallback(
    async (id: string, entityType: string) => {
      try {
        const res = await fetch(
          `/api/v1/import/mappings/${entityType}?id=${id}`,
          { method: "DELETE" },
        );
        if (!res.ok) throw new Error("Failed to delete");
        // The query cache IS now the place where the list lives; it is
        // updated locally, as before.
        queryClient.setQueryData<MappingRow[]>(MAPPINGS_KEY, (prev) =>
          (prev ?? []).filter((m) => m.id !== id),
        );
        toast.success(t("toasts.mappingDeleted"));
      } catch {
        toast.error(t("toasts.mappingDeleteFailed"));
      }
    },
    [queryClient, t],
  );

  const columns: ColumnDef<MappingRow>[] = [
    {
      accessorKey: "name",
      header: t("mappings.saveName"),
    },
    {
      accessorKey: "entityType",
      header: t("history.columns.entityType"),
      cell: ({ row }) => (
        <Badge variant="outline">
          {t(`entityTypes.${row.original.entityType}`)}
        </Badge>
      ),
    },
    {
      accessorKey: "mappingJson",
      header: t("mappings.mappingColumn"),
      cell: ({ row }) => (
        <span className="text-xs text-muted-foreground">
          {t("mappings.columnCount", {
            count: Object.keys(row.original.mappingJson).length,
          })}
        </span>
      ),
    },
    {
      accessorKey: "createdAt",
      header: t("history.columns.date"),
      cell: ({ row }) => formatDate(row.original.createdAt),
    },
    {
      id: "actions",
      cell: ({ row }) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => handleDelete(row.original.id, row.original.entityType)}
        >
          <Trash2 className="h-3 w-3 text-destructive" />
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("mappings.title")}</h1>
        <p className="text-muted-foreground">{t("mappings.subtitle")}</p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("loading")}
        </div>
      ) : mappings.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          {t("mappings.noMappings")}
        </div>
      ) : (
        <DataTable columns={columns} data={mappings} />
      )}
    </div>
  );
}
