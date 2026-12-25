"use client";

import { useCallback } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2, RefreshCcw, XCircle } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";
import { useEnumLabel } from "@/lib/enum-label";

interface SessionItem {
  id: string;
  externalEmail: string;
  externalName: string | null;
  externalOrg: string | null;
  status: string;
  mfaVerified: boolean;
  language: string;
  expiresAt: string;
  createdAt: string;
}

export default function SessionsPage() {
  return (
    <ModuleGate moduleKey="portals">
      <SessionsList />
    </ModuleGate>
  );
}

function SessionsList() {
  const t = useTranslations("portals");
  const label = useEnumLabel();
  const { formatDateTime } = useDateFormat();
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`).
  const {
    data: sessions = [],
    isPending: loading,
    isFetching,
    refetch,
  } = useQuery<SessionItem[]>({
    queryKey: ["portals", "sessions"],
    queryFn: async () => {
      const res = await fetch("/api/v1/portals/sessions?limit=50");
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as SessionItem[];
    },
  });

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const handleRevoke = async (id: string) => {
    await fetch(`/api/v1/portals/sessions/${id}`, { method: "DELETE" });
    void fetchData();
  };

  const statusColors: Record<string, string> = {
    active: "bg-green-50 text-green-700",
    expired: "bg-gray-50 text-gray-600",
    revoked: "bg-red-50 text-red-700",
    completed: "bg-blue-50 text-blue-700",
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">
            {t("sessionsTitle")}
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            {t("sessionsDescription")}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={fetchData}
          disabled={isFetching}
        >
          <RefreshCcw size={14} className={isFetching ? "animate-spin" : ""} />
        </Button>
      </div>

      {loading && sessions.length === 0 ? (
        <div className="flex items-center justify-center h-64">
          <Loader2 size={24} className="animate-spin text-gray-400" />
        </div>
      ) : sessions.length === 0 ? (
        <div className="text-center py-12 text-gray-400">{t("noSessions")}</div>
      ) : (
        <div className="space-y-3">
          {sessions.map((s) => (
            <div
              key={s.id}
              className="flex items-center justify-between rounded-lg border border-gray-200 bg-white p-4"
            >
              <div>
                <span className="text-sm font-medium text-gray-900">
                  {s.externalEmail}
                </span>
                {s.externalName && (
                  <span className="text-xs text-gray-500 ml-2">
                    ({s.externalName})
                  </span>
                )}
                {s.externalOrg && (
                  <span className="text-xs text-gray-500 ml-1">
                    - {s.externalOrg}
                  </span>
                )}
                <div className="flex items-center gap-2 mt-1">
                  <Badge
                    variant="outline"
                    className={statusColors[s.status] ?? ""}
                  >
                    {label("status", s.status)}
                  </Badge>
                  {s.mfaVerified && (
                    <Badge
                      variant="outline"
                      className="text-[10px] bg-blue-50 text-blue-700"
                    >
                      MFA
                    </Badge>
                  )}
                  <span className="text-xs text-gray-400">
                    {t("expiresAt")}: {formatDateTime(s.expiresAt)}
                  </span>
                </div>
              </div>
              {s.status === "active" && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRevoke(s.id)}
                >
                  <XCircle size={14} className="text-red-500" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
