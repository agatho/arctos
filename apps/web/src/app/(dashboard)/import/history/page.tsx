"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import type { LegacyColumnDef as ColumnDef } from "@tanstack/react-table/legacy";
import {
  Download,
  Loader2,
  FileSpreadsheet,
  CheckCircle2,
  XCircle,
  Clock,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { DataTable, SortableHeader } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useDateFormat } from "@/lib/format-date";
import { enumLabel } from "@/lib/enum-label";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ImportJobRow {
  id: string;
  entityType: string;
  fileName: string;
  totalRows: number | null;
  importedRows: number | null;
  errorRows: number | null;
  status: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Status badge component
// ---------------------------------------------------------------------------

function StatusBadge({ status }: { status: string }) {
  const t = useTranslations("import");
  const variants: Record<string, string> = {
    completed: "bg-green-100 text-green-800",
    failed: "bg-red-100 text-red-800",
    executing: "bg-blue-100 text-blue-800",
    validating: "bg-yellow-100 text-yellow-800",
    validated: "bg-emerald-100 text-emerald-800",
    mapping: "bg-purple-100 text-purple-800",
    uploaded: "bg-gray-100 text-gray-800",
  };
  const icons: Record<string, React.ReactNode> = {
    completed: <CheckCircle2 className="mr-1 h-3 w-3" />,
    failed: <XCircle className="mr-1 h-3 w-3" />,
    executing: <Loader2 className="mr-1 h-3 w-3 animate-spin" />,
    validating: <Clock className="mr-1 h-3 w-3" />,
  };

  return (
    <Badge className={variants[status] ?? "bg-gray-100 text-gray-800"}>
      {icons[status] ?? null}
      {enumLabel(t, "status", status)}
    </Badge>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function ImportHistoryPage() {
  const { formatDate } = useDateFormat();
  const t = useTranslations("import");
  // [OP-497] The error report is downloaded in the UI language.
  const locale = useLocale();
  const router = useRouter();

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The toast on error stays as before, and
  // the list then stays empty. The never-read `_total` was dropped.
  const { data: jobs = [], isPending: loading } = useQuery<ImportJobRow[]>({
    queryKey: ["import", "jobs", 50],
    queryFn: async () => {
      try {
        const res = await fetch("/api/v1/import?limit=50");
        if (!res.ok) throw new Error("Failed to fetch");
        const data = await res.json();
        return data.data as ImportJobRow[];
      } catch {
        toast.error(t("toasts.historyLoadFailed"));
        return [];
      }
    },
  });

  const columns: ColumnDef<ImportJobRow>[] = [
    {
      accessorKey: "createdAt",
      header: ({ column }) => (
        <SortableHeader column={column}>
          {t("history.columns.date")}
        </SortableHeader>
      ),
      cell: ({ row }) => formatDate(row.original.createdAt),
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
      accessorKey: "fileName",
      header: t("history.columns.fileName"),
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <FileSpreadsheet className="h-3 w-3" />
          <span className="max-w-[200px] truncate">
            {row.original.fileName}
          </span>
        </div>
      ),
    },
    {
      accessorKey: "totalRows",
      header: t("history.columns.totalRows"),
    },
    {
      accessorKey: "importedRows",
      header: t("history.columns.importedRows"),
      cell: ({ row }) => (
        <span className="text-green-700">
          {row.original.importedRows ?? "-"}
        </span>
      ),
    },
    {
      accessorKey: "errorRows",
      header: t("history.columns.errorRows"),
      cell: ({ row }) => (
        <span className={row.original.errorRows ? "text-red-600" : ""}>
          {row.original.errorRows ?? "-"}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: t("history.columns.status"),
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      id: "actions",
      cell: ({ row }) => (
        <div className="flex gap-1">
          <Link href={`/import/${row.original.id}`}>
            <Button variant="ghost" size="sm">
              {t("history.details")}
            </Button>
          </Link>
          {(row.original.errorRows ?? 0) > 0 && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                window.open(
                  `/api/v1/import/${row.original.id}/log?format=csv&lang=${encodeURIComponent(locale)}`,
                  "_blank",
                )
              }
            >
              <Download className="h-3 w-3" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">{t("history.title")}</h1>
          <p className="text-muted-foreground">{t("history.subtitle")}</p>
        </div>
        <Button onClick={() => router.push("/import")}>
          <FileSpreadsheet className="mr-2 h-4 w-4" />
          {t("title")}
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          {t("loading")}
        </div>
      ) : jobs.length === 0 ? (
        <div className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          {t("history.noJobs")}
        </div>
      ) : (
        <DataTable columns={columns} data={jobs} />
      )}
    </div>
  );
}
