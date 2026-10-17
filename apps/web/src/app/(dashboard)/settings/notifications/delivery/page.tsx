"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import type { LegacyColumnDef as ColumnDef } from "@tanstack/react-table/legacy";
import { Ban, Eye, Loader2, Mail, RotateCcw, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { DataTable } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDateFormat } from "@/lib/format-date";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

// Operator-facing ledger view over `email_delivery` (OP-281). Field names
// bind verbatim to the list projection from Task 14
// (apps/web/src/app/api/v1/notifications/deliveries/route.ts) — twelve
// fields, `templateData` deliberately excluded because it is personal data.
type DeliveryStatus = "queued" | "sending" | "sent" | "skipped" | "failed";

interface DeliveryRow {
  id: string;
  createdAt: string;
  status: DeliveryStatus;
  priority: number;
  templateKey: string;
  toAddress: string;
  attemptCount: number;
  nextAttemptAt: string;
  providerMessageId: string | null;
  failureReason: string | null;
  deliveredAt: string | null;
  bouncedAt: string | null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Status semantics (spec §5): `sent` is success, `queued`/`sending` are
// neutral in-flight states, `skipped` is muted — it means "not sent,
// deliberately" (delivery switched off, or the address is suppressed), NOT
// an error — and `failed` is destructive.
function statusBadgeClass(status: DeliveryStatus): string {
  switch (status) {
    case "sent":
      return "bg-green-100 text-green-800 border-green-200";
    case "queued":
    case "sending":
      return "bg-blue-100 text-blue-800 border-blue-200";
    case "skipped":
      return "bg-gray-100 text-gray-500 border-gray-200";
    case "failed":
      return "bg-red-100 text-red-800 border-red-200";
    default:
      return "";
  }
}

// ---------------------------------------------------------------------------
// Details dialog — failureReason / providerMessageId / deliveredAt /
// bouncedAt live here, never in the table (spec §4.3 / brief hard
// requirement: template_data-adjacent failure detail is not a table column).
// ---------------------------------------------------------------------------

function DetailsDialog({
  row,
  onOpenChange,
}: {
  row: DeliveryRow | null;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations("settings.delivery");
  const { formatDateTime } = useDateFormat();

  return (
    <Dialog open={row !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("details.title")}</DialogTitle>
        </DialogHeader>
        {row ? (
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="font-medium text-gray-500">
                {t("details.failureReason")}
              </dt>
              <dd className="text-gray-900">
                {row.failureReason ?? t("details.notAvailable")}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-gray-500">
                {t("details.providerMessageId")}
              </dt>
              <dd className="text-gray-900 break-all">
                {row.providerMessageId ?? t("details.notAvailable")}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-gray-500">
                {t("details.deliveredAt")}
              </dt>
              <dd className="text-gray-900">
                {row.deliveredAt
                  ? formatDateTime(row.deliveredAt)
                  : t("details.notAvailable")}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-gray-500">
                {t("details.bouncedAt")}
              </dt>
              <dd className="text-gray-900">
                {row.bouncedAt
                  ? formatDateTime(row.bouncedAt)
                  : t("details.notAvailable")}
              </dd>
            </div>
          </dl>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("details.close")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Confirmation dialog — shared shape for retry and cancel. Never a browser
// `confirm()`: a native dialog blocks the event loop and is untestable.
// ---------------------------------------------------------------------------

function ConfirmActionDialog({
  open,
  title,
  description,
  confirmLabel,
  busy,
  onConfirm,
  onOpenChange,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  busy: boolean;
  onConfirm: () => void;
  onOpenChange: (open: boolean) => void;
}) {
  const tActions = useTranslations("actions");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={busy}
          >
            {tActions("cancel")}
          </Button>
          <Button onClick={onConfirm} disabled={busy}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export default function MailDeliveryPage() {
  const t = useTranslations("settings.delivery");
  const { formatDateTime } = useDateFormat();
  const { data: session } = useSession();

  const [detailsRow, setDetailsRow] = useState<DeliveryRow | null>(null);
  const [retryTarget, setRetryTarget] = useState<DeliveryRow | null>(null);
  const [cancelTarget, setCancelTarget] = useState<DeliveryRow | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  const isAdmin = (session?.user?.roles ?? []).some((r) => r.role === "admin");

  // [OP-245 · Gestalt A] Fetch-on-mount via `@tanstack/react-query`, same
  // idiom as settings/notifications/scheduled/page.tsx.
  const {
    data: deliveries = [],
    isPending,
    isFetching,
    isError: error,
    refetch,
  } = useQuery<DeliveryRow[]>({
    queryKey: ["notifications", "deliveries"],
    queryFn: async () => {
      const res = await fetch("/api/v1/notifications/deliveries");
      if (!res.ok) throw new Error("Failed");
      const json = await res.json();
      return (json.data ?? []) as DeliveryRow[];
    },
  });
  const loading = isPending || (error && isFetching);

  const fetchDeliveries = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleRetry = async () => {
    if (!retryTarget) return;
    setActingId(retryTarget.id);
    try {
      const res = await fetch(
        `/api/v1/notifications/deliveries/${retryTarget.id}/retry`,
        { method: "POST" },
      );
      if (!res.ok) throw new Error("Failed");
      toast.success(t("retryDialog.success"));
      setRetryTarget(null);
      await fetchDeliveries();
    } catch {
      toast.error(t("retryDialog.error"));
    } finally {
      setActingId(null);
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget) return;
    setActingId(cancelTarget.id);
    try {
      const res = await fetch(
        `/api/v1/notifications/deliveries/${cancelTarget.id}/cancel`,
        { method: "POST" },
      );
      if (!res.ok) throw new Error("Failed");
      toast.success(t("cancelDialog.success"));
      setCancelTarget(null);
      await fetchDeliveries();
    } catch {
      toast.error(t("cancelDialog.error"));
    } finally {
      setActingId(null);
    }
  };

  const columns: ColumnDef<DeliveryRow, unknown>[] = [
    {
      accessorKey: "createdAt",
      header: t("columns.createdAt"),
      cell: ({ row }) => (
        <span className="text-sm text-gray-600">
          {formatDateTime(row.original.createdAt)}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: t("columns.status"),
      cell: ({ row }) => (
        <Badge
          variant="outline"
          className={statusBadgeClass(row.original.status)}
        >
          {t(`statuses.${row.original.status}`)}
        </Badge>
      ),
    },
    {
      accessorKey: "templateKey",
      header: t("columns.template"),
      cell: ({ row }) => (
        <span className="text-sm text-gray-600">
          {row.original.templateKey}
        </span>
      ),
    },
    {
      accessorKey: "toAddress",
      header: t("columns.recipient"),
      cell: ({ row }) => (
        <span className="text-sm text-gray-600">{row.original.toAddress}</span>
      ),
    },
    {
      accessorKey: "priority",
      header: t("columns.priority"),
      cell: ({ row }) => (
        <span className="text-sm text-gray-600">{row.original.priority}</span>
      ),
    },
    {
      accessorKey: "attemptCount",
      header: t("columns.attempts"),
      cell: ({ row }) => (
        <span className="text-sm text-gray-600">
          {row.original.attemptCount}
        </span>
      ),
    },
    {
      accessorKey: "nextAttemptAt",
      header: t("columns.nextAttempt"),
      cell: ({ row }) => (
        <span className="text-sm text-gray-600">
          {formatDateTime(row.original.nextAttemptAt)}
        </span>
      ),
    },
    {
      id: "actions",
      header: t("columns.actions"),
      cell: ({ row }) => {
        const d = row.original;
        const canRetry = d.status === "failed" || d.status === "skipped";
        const canCancel = d.status === "queued" || d.status === "sending";
        return (
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setDetailsRow(d)}
              aria-label={t("detailsAction")}
            >
              <Eye size={14} />
            </Button>
            {canRetry && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRetryTarget(d)}
                disabled={actingId === d.id}
                className="text-blue-600 hover:text-blue-700"
                aria-label={t("retryAction")}
              >
                {actingId === d.id ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <RotateCcw size={14} />
                )}
              </Button>
            )}
            {canCancel && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setCancelTarget(d)}
                disabled={actingId === d.id}
                className="text-red-600 hover:text-red-700"
                aria-label={t("cancelAction")}
              >
                {actingId === d.id ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Ban size={14} />
                )}
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  // Admin guard, same shape as the scheduled-notifications page — the API
  // is admin-only (`withAuth("admin")`), so a non-admin gets a friendly
  // in-app message rather than a raw 403 from the fetch.
  if (!isAdmin) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-gray-400">
        <ShieldAlert size={32} className="mb-2" />
        <p className="text-sm font-medium">{t("adminOnly")}</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">{t("title")}</h1>
        <p className="text-sm text-gray-500 mt-1">{t("subtitle")}</p>
      </div>

      {error ? (
        <div className="flex flex-col items-center justify-center h-48 text-gray-400">
          <Mail size={32} className="mb-2" />
          <p className="text-sm">{t("loadError")}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={fetchDeliveries}
          >
            {t("retry")}
          </Button>
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={deliveries}
          searchKey="toAddress"
          searchPlaceholder={t("searchPlaceholder")}
        />
      )}

      <DetailsDialog
        row={detailsRow}
        onOpenChange={(open) => !open && setDetailsRow(null)}
      />

      <ConfirmActionDialog
        open={retryTarget !== null}
        title={t("retryDialog.title")}
        description={t("retryDialog.description")}
        confirmLabel={t("retryDialog.confirm")}
        busy={actingId === retryTarget?.id}
        onConfirm={handleRetry}
        onOpenChange={(open) => !open && setRetryTarget(null)}
      />

      <ConfirmActionDialog
        open={cancelTarget !== null}
        title={t("cancelDialog.title")}
        description={t("cancelDialog.description")}
        confirmLabel={t("cancelDialog.confirm")}
        busy={actingId === cancelTarget?.id}
        onConfirm={handleCancel}
        onOpenChange={(open) => !open && setCancelTarget(null)}
      />
    </div>
  );
}
