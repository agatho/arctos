"use client";

// [OP-520] The organisation's OAuth2 developer apps. The developer portal
// linked here, but the page did not exist. Register, edit and revoke run
// against /api/v1/developer-apps(/:id), all of which admit only `admin`
// (GET included), so a non-admin sees the route's refusal as an error state
// and no actions. DELETE on the route does not remove the row; it sets the
// status to "revoked", which is what the page calls it.

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ArrowLeft, Ban, Loader2, Pencil, Plus } from "lucide-react";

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
import { DeveloperAppDialog } from "@/components/developer-portal/developer-app-dialog";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { apiErrorFromResponse, fetchAllPages } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";

// Mirrors withAuth("admin") on every /api/v1/developer-apps handler.
const ROLES = ["admin"] as const;

interface DeveloperAppRow {
  id: string;
  name: string;
  description: string | null;
  clientId: string;
  clientSecretLast4: string;
  redirectUris: string[] | null;
  grantTypes: string[] | null;
  status: string;
  createdAt: string;
}

interface DeveloperAppDetail extends DeveloperAppRow {
  homepageUrl: string | null;
  privacyUrl: string | null;
  tosUrl: string | null;
  logoUrl: string | null;
}

export default function DeveloperAppsPage() {
  const t = useTranslations("developerPortal");
  const label = useEnumLabel();
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate } = useDateFormat();
  const canManage = useHasOrgRole(ROLES);

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<DeveloperAppDetail | null>(null);
  const [loadingEditId, setLoadingEditId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<DeveloperAppRow | null>(
    null,
  );
  const [revoking, setRevoking] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);

  const appsQuery = useQuery<DeveloperAppRow[]>({
    queryKey: ["developer-portal", "developer-apps"],
    queryFn: () => fetchAllPages<DeveloperAppRow>("/api/v1/developer-apps"),
  });

  const openEdit = async (app: DeveloperAppRow) => {
    setPageError(null);
    setLoadingEditId(app.id);
    try {
      const res = await fetch(`/api/v1/developer-apps/${app.id}`);
      if (!res.ok) {
        setPageError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("apps.loadOneFailed"),
          ),
        );
        return;
      }
      const json = (await res.json()) as { data?: DeveloperAppDetail };
      if (json.data) setEditing(json.data);
    } finally {
      setLoadingEditId(null);
    }
  };

  const revoke = async () => {
    if (!revokeTarget) return;
    setRevoking(true);
    setRevokeError(null);
    try {
      const res = await fetch(`/api/v1/developer-apps/${revokeTarget.id}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        setRevokeError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("apps.revokeFailed"),
          ),
        );
        return;
      }
      setRevokeTarget(null);
      await appsQuery.refetch();
    } finally {
      setRevoking(false);
    }
  };

  const apps = appsQuery.data ?? [];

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
            {t("apps.title")}
          </h1>
          <p className="text-muted-foreground">{t("apps.subtitle")}</p>
        </div>
        {canManage && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            {t("apps.register")}
          </Button>
        )}
      </div>

      {pageError && (
        <p role="alert" className="text-sm text-red-700">
          {pageError}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("apps.tableTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {appsQuery.isPending ? (
            <div className="flex h-32 items-center justify-center">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : appsQuery.isError ? (
            <div role="alert" className="space-y-3 py-6 text-center">
              <p className="text-sm text-red-700">
                {apiErrorMessage(appsQuery.error, t("apps.loadFailed"))}
              </p>
              <Button
                variant="outline"
                onClick={() => void appsQuery.refetch()}
              >
                {t("retry")}
              </Button>
            </div>
          ) : apps.length === 0 ? (
            <p className="py-8 text-center text-muted-foreground">
              {t("apps.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="px-3 py-2 text-left font-medium">
                      {t("apps.name")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("apps.clientId")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("apps.grantTypes")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("apps.redirectUris")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("apps.created")}
                    </th>
                    <th className="px-3 py-2 text-left font-medium">
                      {t("apiKeysTable.status")}
                    </th>
                    {canManage && (
                      <th className="px-3 py-2 text-right font-medium">
                        {t("apps.actions")}
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {apps.map((app) => (
                    <tr key={app.id} className="border-b align-top">
                      <td className="px-3 py-2">
                        <div className="font-medium">{app.name}</div>
                        {app.description && (
                          <div className="text-xs text-muted-foreground">
                            {app.description}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs break-all">
                        {app.clientId}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {(app.grantTypes ?? []).map((g) => (
                            <Badge key={g} variant="outline">
                              {enumLabel(t, "apps.grantType", g)}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-xs break-all">
                        {(app.redirectUris ?? []).map((u) => (
                          <div key={u}>{u}</div>
                        ))}
                      </td>
                      <td className="px-3 py-2">{formatDate(app.createdAt)}</td>
                      <td className="px-3 py-2">
                        <Badge
                          variant={
                            app.status === "active" ? "default" : "destructive"
                          }
                        >
                          {label("status", app.status)}
                        </Badge>
                      </td>
                      {canManage && (
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {app.status === "active" && (
                            <>
                              <Button
                                variant="ghost"
                                size="sm"
                                disabled={loadingEditId === app.id}
                                aria-label={t("apps.editApp", {
                                  name: app.name,
                                })}
                                onClick={() => void openEdit(app)}
                              >
                                <Pencil className="mr-1 h-4 w-4" />
                                {t("apps.edit")}
                              </Button>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-label={t("apps.revokeApp", {
                                  name: app.name,
                                })}
                                onClick={() => {
                                  setRevokeError(null);
                                  setRevokeTarget(app);
                                }}
                              >
                                <Ban className="mr-1 h-4 w-4" />
                                {t("apps.revoke")}
                              </Button>
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {canManage && (
        <DeveloperAppDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          onSaved={async () => {
            await appsQuery.refetch();
          }}
        />
      )}
      {canManage && editing && (
        <DeveloperAppDialog
          key={editing.id}
          open
          app={editing}
          onOpenChange={(next) => {
            if (!next) setEditing(null);
          }}
          onSaved={async () => {
            await appsQuery.refetch();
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
            <AlertDialogTitle>{t("apps.revokeTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("apps.revokeConfirm", { name: revokeTarget?.name ?? "" })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {revokeError && (
            <p role="alert" className="text-sm text-red-700">
              {revokeError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={revoking}>
              {t("apps.cancel")}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={revoking}
              onClick={(e) => {
                e.preventDefault();
                void revoke();
              }}
            >
              {t("apps.revoke")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
