"use client";

// [OP-520] The organisation's API keys. The developer portal linked here and
// to /developer-portal/api-keys/new, but neither page existed. Creating a key
// happens in a dialog on this page; `?new=1` opens it, which is where the
// portal's "Create API key" button now points.
//
// Every /api/v1/api-keys route admits only `admin` (GET included), so a
// non-admin sees the route's refusal as an error state and no actions. The
// list route returns no scopes; they come from GET /api-keys/:id per key and
// are named via GET /api-keys/scopes.

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowLeft, Ban, Loader2, Plus } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ApiKeyCreateDialog } from "@/components/developer-portal/api-key-create-dialog";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import {
  apiErrorFromResponse,
  fetchAllPages,
  fetchJson,
} from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { useEnumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";

// Mirrors withAuth("admin") on every /api/v1/api-keys handler.
const ROLES = ["admin"] as const;

interface ApiScopeRow {
  id: string;
  key: string;
  name: string;
  readWrite: string;
}

interface ApiKeyRow {
  id: string;
  name: string;
  description: string | null;
  keyPrefix: string;
  keyLast4: string;
  status: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  rateLimitPerMinute: number;
  rateLimitPerDay: number;
  createdAt: string;
}

interface ApiKeyWithScopes extends ApiKeyRow {
  scopeIds: string[];
  /** The stored status, or "expired" for an active key past its expiry. */
  displayStatus: string;
}

export default function ApiKeysPage() {
  const t = useTranslations("developerPortal");
  const label = useEnumLabel();
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate, formatNumber } = useDateFormat();
  const searchParams = useSearchParams();
  const canManage = useHasOrgRole(ROLES);

  const [createOpen, setCreateOpen] = useState(
    searchParams?.get("new") === "1",
  );
  const [revokeTarget, setRevokeTarget] = useState<ApiKeyRow | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const keysQuery = useQuery<ApiKeyWithScopes[]>({
    queryKey: ["developer-portal", "api-keys"],
    queryFn: async () => {
      const keys = await fetchAllPages<ApiKeyRow>("/api/v1/api-keys");
      // Read the clock once per load, not during render.
      const now = Date.now();
      return Promise.all(
        keys.map(async (key) => {
          const detail = await fetchJson<{
            data?: { scopes?: { scopeId: string }[] };
          }>(`/api/v1/api-keys/${key.id}`);
          return {
            ...key,
            scopeIds: (detail.data?.scopes ?? []).map((s) => s.scopeId),
            displayStatus:
              key.status === "active" &&
              key.expiresAt !== null &&
              new Date(key.expiresAt).getTime() < now
                ? "expired"
                : key.status,
          };
        }),
      );
    },
  });

  const scopesQuery = useQuery<ApiScopeRow[]>({
    queryKey: ["developer-portal", "api-scopes"],
    queryFn: async () => {
      const body = await fetchJson<{ data?: ApiScopeRow[] }>(
        "/api/v1/api-keys/scopes",
      );
      return body.data ?? [];
    },
  });

  const scopeKeyById = new Map(
    (scopesQuery.data ?? []).map((s) => [s.id, s.key]),
  );

  const revoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/api-keys/${revokeTarget.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setActionError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("keys.revokeFailed"),
          ),
        );
        return;
      }
      setRevokeTarget(null);
      await keysQuery.refetch();
    } finally {
      setRevoking(false);
    }
  };

  const keys = keysQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            href="/developer-portal"
            className="mb-1 inline-flex items-center text-sm text-muted-foreground hover:underline"
          >
            <ArrowLeft className="mr-1 h-4 w-4" />
            {t("backToPortal")}
          </Link>
          <h1 className="text-3xl font-bold tracking-tight">
            {t("keys.title")}
          </h1>
          <p className="text-muted-foreground">{t("keys.subtitle")}</p>
        </div>
        {canManage && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            {t("createApiKey")}
          </Button>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("apiKeysTable.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          {keysQuery.isPending ? (
            <div className="flex h-32 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : keysQuery.isError ? (
            <div role="alert" className="space-y-3 py-6 text-center">
              <p className="text-sm text-red-700">
                {apiErrorMessage(keysQuery.error, t("keys.loadFailed"))}
              </p>
              <Button
                variant="outline"
                onClick={() => void keysQuery.refetch()}
              >
                {t("retry")}
              </Button>
            </div>
          ) : keys.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">
              {t("apiKeysTable.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="px-3 py-2 text-left font-medium">
                      {t("apiKeysTable.name")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("apiKeysTable.key")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("keys.scopes")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("keys.created")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("apiKeysTable.lastUsed")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("keys.expires")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("apiKeysTable.rateLimit")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("apiKeysTable.status")}
                    </th>
                    {canManage && (
                      <th className="px-3 py-2 text-right font-medium">
                        {t("apiKeysTable.actions")}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {keys.map((key) => {
                    const status = key.displayStatus;
                    return (
                      <tr key={key.id} className="border-b align-top">
                        <td className="px-3 py-2">
                          <div className="font-medium">{key.name}</div>
                          {key.description && (
                            <div className="text-xs text-muted-foreground">
                              {key.description}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs">
                          {key.keyPrefix}…{key.keyLast4}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            {key.scopeIds.length === 0
                              ? "—"
                              : key.scopeIds.map((id) => (
                                  <Badge
                                    key={id}
                                    variant="outline"
                                    className="font-mono text-[11px]"
                                  >
                                    {scopeKeyById.get(id) ??
                                      t("keys.unknownScope")}
                                  </Badge>
                                ))}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          {formatDate(key.createdAt)}
                        </td>
                        <td className="px-3 py-2">
                          {key.lastUsedAt
                            ? formatDate(key.lastUsedAt)
                            : t("apiKeysTable.neverUsed")}
                        </td>
                        <td className="px-3 py-2">
                          {key.expiresAt
                            ? formatDate(key.expiresAt)
                            : t("keys.noExpiry")}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {t("keys.rateLimitValue", {
                            perMinute: formatNumber(key.rateLimitPerMinute),
                            perDay: formatNumber(key.rateLimitPerDay),
                          })}
                        </td>
                        <td className="px-3 py-2">
                          <Badge
                            variant={
                              status === "active" ? "default" : "destructive"
                            }
                          >
                            {label("status", status)}
                          </Badge>
                        </td>
                        {canManage && (
                          <td className="px-3 py-2 text-right">
                            {key.status === "active" && (
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={t("keys.revokeKey", {
                                  name: key.name,
                                })}
                                onClick={() => {
                                  setActionError(null);
                                  setRevokeTarget(key);
                                }}
                              >
                                <Ban className="mr-1 h-4 w-4" />
                                {t("keys.revoke")}
                              </Button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {canManage && (
        <ApiKeyCreateDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          scopes={scopesQuery.data ?? []}
          onCreated={async () => {
            await keysQuery.refetch();
          }}
        />
      )}

      <AlertDialog
        open={revokeTarget !== null}
        onOpenChange={(next) => {
          if (!next && !revoking) setRevokeTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("keys.revokeTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("keys.revokeConfirm", { name: revokeTarget?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {actionError && (
            <p role="alert" className="text-sm text-red-700">
              {actionError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoking}>
              {t("keys.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={revoking}
              onClick={(e) => {
                e.preventDefault();
                void revoke();
              }}
            >
              {t("keys.revoke")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
