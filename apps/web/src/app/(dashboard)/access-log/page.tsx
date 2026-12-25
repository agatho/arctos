"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDateFormat } from "@/lib/format-date";
import { useTranslations } from "next-intl";
import { enumLabel } from "@/lib/enum-label";
import type { LegacyColumnDef as ColumnDef } from "@tanstack/react-table/legacy";
import { Loader2 } from "lucide-react";

import { DataTable, SortableHeader } from "@/components/ui/data-table";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

// ──────────────────────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────────────────────

interface AccessLogEntry {
  id: string;
  userId: string | null;
  emailAttempted: string | null;
  eventType: string;
  authMethod: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  geoLocation: string | null;
  failureReason: string | null;
  sessionId: string | null;
  createdAt: string;
}

// ──────────────────────────────────────────────────────────────
// Constants
// ──────────────────────────────────────────────────────────────

const ACCESS_EVENT_TYPES = [
  "login_success",
  "login_failed",
  "logout",
  "token_refresh",
  "password_change",
  "mfa_challenge",
  "mfa_success",
  "mfa_failed",
  "account_locked",
  "sso_login",
  "api_key_used",
  "session_expired",
] as const;

const EVENT_TYPE_COLORS: Record<string, string> = {
  login_success: "bg-green-100 text-green-800 border-green-200",
  login_failed: "bg-red-100 text-red-800 border-red-200",
  logout: "bg-gray-100 text-gray-600 border-gray-200",
  token_refresh: "bg-slate-100 text-slate-700 border-slate-200",
  password_change: "bg-yellow-100 text-yellow-800 border-yellow-200",
  mfa_challenge: "bg-blue-100 text-blue-800 border-blue-200",
  mfa_success: "bg-emerald-100 text-emerald-800 border-emerald-200",
  mfa_failed: "bg-rose-100 text-rose-800 border-rose-200",
  account_locked: "bg-red-200 text-red-900 border-red-300",
  sso_login: "bg-indigo-100 text-indigo-800 border-indigo-200",
  api_key_used: "bg-purple-100 text-purple-800 border-purple-200",
  session_expired: "bg-orange-100 text-orange-800 border-orange-200",
};

// ──────────────────────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────────────────────

/**
 * [ARCTOS-FULL-2026-08-31 · OP-070] Locale as a parameter instead of a
 * constant. The log is the view in which timestamps are densest —
 * rendering all of them in German format while the columns next to them
 * are labelled in English is the most visible form of this defect.
 */
function formatTimestamp(locale: string, iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString(locale, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

// ──────────────────────────────────────────────────────────────
// Main Page
// ──────────────────────────────────────────────────────────────

function AccessLogPageContent() {
  const { locale: numberLocale } = useDateFormat();
  const t = useTranslations("accessLog");

  const [eventTypeFilter, setEventTypeFilter] = useState<string>("__all__");

  // Fetch access log entries
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The event filter is part of the key. A
  // non-ok response yields an empty list as before; a network error ends up
  // in the query's error state (table likewise empty).
  const { data: entries = [], isPending: loading } = useQuery<AccessLogEntry[]>(
    {
      queryKey: ["access-log", eventTypeFilter],
      queryFn: async () => {
        const params = new URLSearchParams({ limit: "50" });
        if (eventTypeFilter !== "__all__")
          params.set("event_type", eventTypeFilter);

        const res = await fetch(`/api/v1/access-log?${params.toString()}`);
        if (!res.ok) return [];
        const json = (await res.json()) as { data: AccessLogEntry[] };
        return json.data;
      },
    },
  );

  // Table columns
  const columns = useMemo<ColumnDef<AccessLogEntry, unknown>[]>(
    () => [
      {
        accessorKey: "createdAt",
        header: ({ column }) => (
          <SortableHeader column={column}>{t("timestamp")}</SortableHeader>
        ),
        cell: ({ getValue }) => (
          <span className="whitespace-nowrap text-xs text-gray-600">
            {formatTimestamp(numberLocale, getValue() as string)}
          </span>
        ),
      },
      {
        accessorKey: "emailAttempted",
        header: t("email"),
        cell: ({ getValue }) => {
          const email = getValue() as string | null;
          return <span className="text-sm text-gray-700">{email ?? "-"}</span>;
        },
      },
      {
        accessorKey: "eventType",
        header: t("eventType"),
        cell: ({ getValue }) => {
          const eventType = getValue() as string;
          const colorClass =
            EVENT_TYPE_COLORS[eventType] ??
            "bg-gray-100 text-gray-800 border-gray-200";
          return (
            <Badge
              variant="outline"
              className={`${colorClass} text-xs font-medium`}
            >
              {enumLabel(t, "eventTypes", eventType)}
            </Badge>
          );
        },
      },
      {
        accessorKey: "authMethod",
        header: t("authMethod"),
        cell: ({ getValue }) => {
          const method = getValue() as string | null;
          if (!method) return <span className="text-xs text-gray-400">-</span>;
          return (
            <span className="text-xs text-gray-600">
              {enumLabel(t, "authMethods", method)}
            </span>
          );
        },
      },
      {
        accessorKey: "ipAddress",
        header: t("ipAddress"),
        cell: ({ getValue }) => {
          const ip = getValue() as string | null;
          return (
            <span className="font-mono text-xs text-gray-600">{ip ?? "-"}</span>
          );
        },
      },
      {
        accessorKey: "failureReason",
        header: t("failureReason"),
        cell: ({ getValue }) => {
          const reason = getValue() as string | null;
          if (!reason) return <span className="text-xs text-gray-400">-</span>;
          return (
            <span className="text-xs font-medium text-red-600">{reason}</span>
          );
        },
      },
    ],
    // [Wave 7a · OP-080] `numberLocale` belongs in the dependencies. The
    // column definitions use it to format date and number; without the entry
    // the table stayed in the old notation after a language switch
    // (German "23.05.2026" on the English surface), because the
    // language picker does not remount client components — it only sets a
    // cookie and calls `router.refresh()`.
    [t, numberLocale],
  );

  // Toolbar with event type filter
  const toolbar = (
    <Select value={eventTypeFilter} onValueChange={setEventTypeFilter}>
      <SelectTrigger className="h-8 w-[180px] text-xs">
        <SelectValue placeholder={t("allEventTypes")} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="__all__">{t("allEventTypes")}</SelectItem>
        {ACCESS_EVENT_TYPES.map((et) => (
          <SelectItem key={et} value={et}>
            {enumLabel(t, "eventTypes", et)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900">{t("title")}</h1>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 size={24} className="animate-spin text-gray-400" />
        </div>
      ) : (
        <DataTable
          data={entries}
          columns={columns}
          toolbar={toolbar}
          searchKey="emailAttempted"
          searchPlaceholder={t("email") + "..."}
          pageSize={15}
        />
      )}
    </div>
  );
}

export default function AccessLogPage() {
  return (
    <>
      <ModuleTabNav />
      <AccessLogPageContent />
    </>
  );
}
