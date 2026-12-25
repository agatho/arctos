"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import {
  Key,
  Plus,
  Shield,
  Activity,
  Code2,
  AppWindow,
  Loader2,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useDateFormat } from "@/lib/format-date";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useEnumLabel } from "@/lib/enum-label";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { apiErrorFromResponse } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";

// [OP-520] Mirrors withAuth("admin") on POST and DELETE /api/v1/api-keys.
const ROLES = ["admin"] as const;

interface ApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  keyLast4: string;
  status: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  rateLimitPerMinute: number;
  createdAt: string;
}

interface UsageStats {
  totalRequests: number;
  avgResponseTime: number;
  successRate: string;
  errorCount: number;
}

export default function DeveloperPortalPage() {
  const t = useTranslations("developerPortal");
  const label = useEnumLabel();
  const { formatDate, formatNumber } = useDateFormat();
  const apiErrorMessage = useApiErrorMessage();
  const canManage = useHasOrgRole(ROLES);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). Both requests always ran together and are
  // read together, hence one query with one result object. A non-ok
  // response yields the initial value as before (empty list or null).
  const {
    data: portal,
    isPending: loading,
    refetch,
  } = useQuery<{ apiKeys: ApiKeyRow[]; stats: UsageStats | null }>({
    queryKey: ["developer-portal", "overview"],
    queryFn: async () => {
      const [keysRes, statsRes] = await Promise.all([
        fetch("/api/v1/api-keys"),
        fetch("/api/v1/api-keys/usage/stats"),
      ]);
      let apiKeys: ApiKeyRow[] = [];
      let stats: UsageStats | null = null;
      if (keysRes.ok) {
        const keysData = await keysRes.json();
        apiKeys = (keysData.data ?? []) as ApiKeyRow[];
      }
      if (statsRes.ok) {
        const statsData = await statsRes.json();
        stats = (statsData.data ?? null) as UsageStats | null;
      }
      return { apiKeys, stats };
    },
  });
  const apiKeys = portal?.apiKeys ?? [];
  const stats = portal?.stats ?? null;

  const fetchData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  // [OP-520] The revoke result was ignored; a refusal now says so.
  const handleRevoke = async (id: string) => {
    setRevokeError(null);
    const res = await fetch(`/api/v1/api-keys/${id}`, { method: "DELETE" });
    if (!res.ok) {
      setRevokeError(
        apiErrorMessage(
          await apiErrorFromResponse(res),
          t("keys.revokeFailed"),
        ),
      );
      return;
    }
    fetchData();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">{t("title")}</h1>
          <p className="text-muted-foreground">{t("subtitle")}</p>
        </div>
        <div className="flex gap-2">
          <Link href="/developer-portal/playground">
            <Button variant="outline">
              <Code2 className="mr-2 h-4 w-4" />
              {t("playground")}
            </Button>
          </Link>
          {/* [OP-520] There is no /api-keys/new page; the list opens its
              create dialog for ?new=1. */}
          {canManage && (
            <Link href="/developer-portal/api-keys?new=1">
              <Button>
                <Plus className="mr-2 h-4 w-4" />
                {t("createApiKey")}
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              {t("stats.totalRequests")}
            </CardTitle>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatNumber(stats?.totalRequests ?? 0)}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              {t("stats.avgResponseTime")}
            </CardTitle>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {stats?.avgResponseTime
                ? `${Math.round(stats.avgResponseTime)}ms`
                : "N/A"}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              {t("stats.successRate")}
            </CardTitle>
            <Shield className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {stats?.successRate ?? "0"}%
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              {t("stats.apiKeys")}
            </CardTitle>
            <Key className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {apiKeys.filter((k) => k.status === "active").length}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Navigation Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <Link href="/developer-portal/api-keys">
          <Card className="cursor-pointer hover:border-primary transition-colors">
            <CardHeader>
              <Key className="h-8 w-8 text-primary mb-2" />
              <CardTitle>{t("nav.apiKeys")}</CardTitle>
              <CardDescription>{t("nav.apiKeysDesc")}</CardDescription>
            </CardHeader>
          </Card>
        </Link>
        <Link href="/developer-portal/apps">
          <Card className="cursor-pointer hover:border-primary transition-colors">
            <CardHeader>
              <AppWindow className="h-8 w-8 text-primary mb-2" />
              <CardTitle>{t("nav.developerApps")}</CardTitle>
              <CardDescription>{t("nav.developerAppsDesc")}</CardDescription>
            </CardHeader>
          </Card>
        </Link>
        <Link href="/developer-portal/playground">
          <Card className="cursor-pointer hover:border-primary transition-colors">
            <CardHeader>
              <Code2 className="h-8 w-8 text-primary mb-2" />
              <CardTitle>{t("nav.playground")}</CardTitle>
              <CardDescription>{t("nav.playgroundDesc")}</CardDescription>
            </CardHeader>
          </Card>
        </Link>
      </div>

      {/* API Keys Table */}
      <Card>
        <CardHeader>
          <CardTitle>{t("apiKeysTable.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          {revokeError && (
            <p role="alert" className="mb-3 text-sm text-red-700">
              {revokeError}
            </p>
          )}
          {apiKeys.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">
              {t("apiKeysTable.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="text-left py-2 px-3 font-medium">
                      {t("apiKeysTable.name")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium">
                      {t("apiKeysTable.key")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium">
                      {t("apiKeysTable.status")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium">
                      {t("apiKeysTable.lastUsed")}
                    </th>
                    <th className="text-left py-2 px-3 font-medium">
                      {t("apiKeysTable.rateLimit")}
                    </th>
                    <th className="text-right py-2 px-3 font-medium">
                      {t("apiKeysTable.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {apiKeys.map((key) => (
                    <tr key={key.id} className="border-b">
                      <td className="py-2 px-3 font-medium">{key.name}</td>
                      <td className="py-2 px-3 font-mono text-xs">
                        {key.keyPrefix}...{key.keyLast4}
                      </td>
                      <td className="py-2 px-3">
                        <Badge
                          variant={
                            key.status === "active" ? "default" : "destructive"
                          }
                        >
                          {label("status", key.status)}
                        </Badge>
                      </td>
                      <td className="py-2 px-3">
                        {key.lastUsedAt
                          ? formatDate(key.lastUsedAt)
                          : t("apiKeysTable.neverUsed")}
                      </td>
                      <td className="py-2 px-3">
                        {key.rateLimitPerMinute}/min
                      </td>
                      <td className="py-2 px-3 text-right">
                        {canManage && key.status === "active" && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRevoke(key.id)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
