"use client";

// [OP-520] Detail page of one installed extension. The extensions overview
// linked every installation here, but the page did not exist.
//
// Every route behind this page admits `admin` only (withAuth("admin")), for
// reading as well as writing. The `/plugins` prefix is platform-scoped for
// writes to the global plugin registry; installations are tenant-scoped and
// exempt (module-guard.ts, TENANT_SCOPED_WRITE_EXCEPTIONS).
//
// What the routes allow and therefore what the page offers:
//   - PATCH /plugins/installations/:id takes `config`, `hookBindings` and
//     [OP-522] `status`: the installation is activated and deactivated along
//     PLUGIN_INSTALLATION_TRANSITIONS (@grc/shared), and each hook binding
//     can be switched on and off. Only an active installation runs hooks.
//   - DELETE /plugins/installations/:id uninstalls (behind a confirmation).
//   - GET/PUT .../settings edits the plugin settings.
//   - GET .../logs lists the execution log, newest first.
//
// No ModuleGate: `/plugins` belongs to no licensable module (module-guard.ts
// maps it to "platform"), like the extensions overview itself.

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Power,
  PowerOff,
  Puzzle,
  Trash2,
} from "lucide-react";
import {
  canTransitionPluginInstallation,
  pluginInstallationRunsHooks,
} from "@grc/shared";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ErrorRetry } from "@/components/ui/error-retry";
import { PluginConfigForm } from "@/components/extensions/plugin-config-form";
import {
  PluginSettingsForm,
  type PluginSettingRecord,
} from "@/components/extensions/plugin-settings-form";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { apiErrorFromResponse, fetchJson } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";

// [OP-520] withAuth("admin") on every route of this page.
const INSTALLATION_ADMIN_ROLES = ["admin"] as const;

const LOG_PAGE_SIZE = 20;

interface HookBinding {
  hookKey: string;
  priority: number;
  enabled: boolean;
}

interface Installation {
  id: string;
  pluginId: string;
  status: string;
  config: Record<string, unknown> | null;
  hookBindings: HookBinding[] | null;
  installedAt: string;
  updatedAt: string;
  disabledAt: string | null;
}

interface Plugin {
  id: string;
  key: string;
  name: string;
  description: string | null;
  version: string;
  author: string | null;
  category: string;
  executionMode: string;
  isVerified: boolean;
  permissions: string[] | null;
  configSchema: unknown;
}

interface ExecutionLog {
  id: string;
  hookKey: string;
  status: string;
  durationMs: number | null;
  errorMessage: string | null;
  createdAt: string;
}

interface LogPage {
  data: ExecutionLog[];
  pagination: { page: number; totalPages: number; total: number };
}

export default function ExtensionInstallationPage() {
  const t = useTranslations("extensions");
  const label = useEnumLabel();
  const apiErrorMessage = useApiErrorMessage();
  const { formatDateTime, formatNumber } = useDateFormat();
  const router = useRouter();
  const queryClient = useQueryClient();
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const canEdit = useHasOrgRole(INSTALLATION_ADMIN_ROLES);
  const base = `/api/v1/plugins/installations/${id}`;

  const [logPage, setLogPage] = useState(1);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [uninstalling, setUninstalling] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [togglingHook, setTogglingHook] = useState<string | null>(null);
  const [changingStatus, setChangingStatus] = useState(false);

  const installationQuery = useQuery({
    queryKey: ["plugins", "installation", id],
    queryFn: () => fetchJson<{ data: Installation }>(base),
    enabled: !!id,
  });
  const installation = installationQuery.data?.data;

  const pluginQuery = useQuery({
    queryKey: ["plugins", "plugin", installation?.pluginId],
    queryFn: () =>
      fetchJson<{ data: Plugin }>(`/api/v1/plugins/${installation?.pluginId}`),
    enabled: !!installation?.pluginId,
  });
  const plugin = pluginQuery.data?.data;

  const settingsQuery = useQuery({
    queryKey: ["plugins", "installation", id, "settings"],
    queryFn: () =>
      fetchJson<{ data: PluginSettingRecord[] }>(`${base}/settings`),
    enabled: !!id,
  });

  const logsQuery = useQuery({
    queryKey: ["plugins", "installation", id, "logs", logPage],
    queryFn: () =>
      fetchJson<LogPage>(`${base}/logs?page=${logPage}&limit=${LOG_PAGE_SIZE}`),
    enabled: !!id,
  });

  if (installationQuery.isPending || (installation && pluginQuery.isPending)) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const loadError = installationQuery.error ?? pluginQuery.error;
  if (loadError || !installation || !plugin) {
    return (
      <ErrorRetry
        message={apiErrorMessage(loadError, t("detail.loadFailed"))}
        onRetry={() => {
          void installationQuery.refetch();
          void pluginQuery.refetch();
        }}
      />
    );
  }

  const hookBindings = installation.hookBindings ?? [];
  const permissions = plugin.permissions ?? [];

  const uninstall = async () => {
    setUninstalling(true);
    setActionError(null);
    try {
      const res = await fetch(base, { method: "DELETE" });
      if (!res.ok) {
        setConfirmOpen(false);
        setActionError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("detail.uninstallFailed"),
          ),
        );
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["plugins"] });
      router.push("/extensions");
    } finally {
      setUninstalling(false);
    }
  };

  // [OP-522] Activate or deactivate the installation.
  const changeStatus = async (status: "active" | "disabled") => {
    setChangingStatus(true);
    setActionError(null);
    try {
      const res = await fetch(base, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        setActionError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("detail.statusChangeFailed"),
          ),
        );
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["plugins"] });
    } finally {
      setChangingStatus(false);
    }
  };
  const canActivate =
    canEdit && canTransitionPluginInstallation(installation.status, "active");
  const canDeactivate =
    canEdit && canTransitionPluginInstallation(installation.status, "disabled");
  const runsHooks = pluginInstallationRunsHooks(installation.status);

  const toggleHook = async (hookKey: string, enabled: boolean) => {
    setTogglingHook(hookKey);
    setActionError(null);
    try {
      const next = hookBindings.map((b) =>
        b.hookKey === hookKey ? { ...b, enabled } : b,
      );
      const res = await fetch(base, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hookBindings: next }),
      });
      if (!res.ok) {
        setActionError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("detail.hooks.toggleFailed"),
          ),
        );
        return;
      }
      await installationQuery.refetch();
    } finally {
      setTogglingHook(null);
    }
  };

  const logs = logsQuery.data;

  return (
    <div className="space-y-6">
      <Link
        href="/extensions"
        className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="mr-1 h-4 w-4" />
        {t("detail.back")}
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="h-12 w-12 rounded-lg bg-primary/10 flex items-center justify-center">
            <Puzzle className="h-6 w-6 text-primary" />
          </div>
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
              {plugin.name}
              {plugin.isVerified && (
                <CheckCircle2
                  className="h-5 w-5 text-green-500"
                  aria-label={t("detail.verified")}
                />
              )}
            </h1>
            <p className="text-muted-foreground">
              {t("detail.versionBy", {
                version: plugin.version,
                author: plugin.author ?? t("featured.unknown"),
              })}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Badge
            variant={installation.status === "active" ? "default" : "secondary"}
          >
            {label("status", installation.status)}
          </Badge>
          {canActivate && (
            <Button
              variant="outline"
              disabled={changingStatus}
              onClick={() => void changeStatus("active")}
            >
              <Power className="mr-2 h-4 w-4" />
              {t("detail.activate")}
            </Button>
          )}
          {canDeactivate && (
            <Button
              variant="outline"
              disabled={changingStatus}
              onClick={() => void changeStatus("disabled")}
            >
              <PowerOff className="mr-2 h-4 w-4" />
              {t("detail.deactivate")}
            </Button>
          )}
          {canEdit && (
            <Button
              variant="destructive"
              onClick={() => {
                setActionError(null);
                setConfirmOpen(true);
              }}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              {t("detail.uninstall")}
            </Button>
          )}
        </div>
      </div>

      {actionError && (
        <p role="alert" className="text-sm text-red-700">
          {actionError}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("detail.about.title")}</CardTitle>
          {plugin.description && (
            <CardDescription>{plugin.description}</CardDescription>
          )}
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">
                {t("detail.about.category")}
              </dt>
              <dd>{enumLabel(t, "category", plugin.category)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t("detail.about.executionMode")}
              </dt>
              <dd>{enumLabel(t, "executionMode", plugin.executionMode)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">
                {t("detail.about.installedAt")}
              </dt>
              <dd>{formatDateTime(installation.installedAt)}</dd>
            </div>
            {installation.status === "disabled" && installation.disabledAt && (
              <div>
                <dt className="text-muted-foreground">
                  {t("detail.about.disabledAt")}
                </dt>
                <dd>{formatDateTime(installation.disabledAt)}</dd>
              </div>
            )}
            <div>
              <dt className="text-muted-foreground">{t("detail.about.key")}</dt>
              <dd className="font-mono">{plugin.key}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">
                {t("detail.about.permissions")}
              </dt>
              <dd className="mt-1 flex flex-wrap gap-1">
                {permissions.length === 0
                  ? t("detail.about.noPermissions")
                  : permissions.map((p) => (
                      <Badge key={p} variant="outline" className="font-mono">
                        {p}
                      </Badge>
                    ))}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("detail.hooks.title")}</CardTitle>
          <CardDescription>{t("detail.hooks.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          {!runsHooks && (
            <p role="status" className="mb-3 text-sm text-amber-800">
              {t("detail.hooks.suspended")}
            </p>
          )}
          {hookBindings.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("detail.hooks.empty")}
            </p>
          ) : (
            <ul className="divide-y">
              {hookBindings.map((b) => (
                <li
                  key={b.hookKey}
                  className="flex items-center justify-between py-2 text-sm"
                >
                  <span>
                    <span className="font-mono">{b.hookKey}</span>{" "}
                    <span className="text-muted-foreground">
                      {t("detail.hooks.priority", { priority: b.priority })}
                    </span>
                  </span>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={b.enabled}
                      disabled={!canEdit || togglingHook !== null}
                      onChange={(e) =>
                        void toggleHook(b.hookKey, e.target.checked)
                      }
                    />
                    {t("detail.hooks.enabled")}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("detail.config.title")}</CardTitle>
          <CardDescription>{t("detail.config.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <PluginConfigForm
            key={installation.updatedAt}
            installationId={installation.id}
            schema={plugin.configSchema}
            config={installation.config ?? {}}
            canEdit={canEdit}
            onSaved={async () => {
              await installationQuery.refetch();
            }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("detail.settings.title")}</CardTitle>
          <CardDescription>{t("detail.settings.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          {settingsQuery.isPending ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : settingsQuery.error ? (
            <ErrorRetry
              className=""
              message={apiErrorMessage(
                settingsQuery.error,
                t("detail.settings.loadFailed"),
              )}
              onRetry={() => void settingsQuery.refetch()}
            />
          ) : (
            <PluginSettingsForm
              key={settingsQuery.dataUpdatedAt}
              installationId={installation.id}
              settings={settingsQuery.data?.data ?? []}
              canEdit={canEdit}
              onSaved={async () => {
                await settingsQuery.refetch();
              }}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("detail.logs.title")}</CardTitle>
        </CardHeader>
        <CardContent>
          {logsQuery.isPending ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : logsQuery.error || !logs ? (
            <ErrorRetry
              className=""
              message={apiErrorMessage(
                logsQuery.error,
                t("detail.logs.loadFailed"),
              )}
              onRetry={() => void logsQuery.refetch()}
            />
          ) : logs.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("detail.logs.empty")}
            </p>
          ) : (
            <div className="space-y-3">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("detail.logs.time")}</TableHead>
                    <TableHead>{t("detail.logs.hook")}</TableHead>
                    <TableHead>{t("detail.logs.status")}</TableHead>
                    <TableHead>{t("detail.logs.duration")}</TableHead>
                    <TableHead>{t("detail.logs.error")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.data.map((log) => (
                    <TableRow key={log.id}>
                      <TableCell>{formatDateTime(log.createdAt)}</TableCell>
                      <TableCell className="font-mono">{log.hookKey}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            log.status === "success" ? "default" : "secondary"
                          }
                        >
                          {label("status", log.status)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {log.durationMs === null
                          ? "—"
                          : t("detail.logs.ms", {
                              value: formatNumber(log.durationMs),
                            })}
                      </TableCell>
                      <TableCell className="max-w-md truncate">
                        {log.errorMessage ?? "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {logs.pagination.totalPages > 1 && (
                <div className="flex items-center justify-end gap-2 text-sm">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={logPage <= 1}
                    onClick={() => setLogPage((p) => p - 1)}
                  >
                    {t("detail.logs.previous")}
                  </Button>
                  <span>
                    {t("detail.logs.page", {
                      page: logs.pagination.page,
                      total: logs.pagination.totalPages,
                    })}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={logPage >= logs.pagination.totalPages}
                    onClick={() => setLogPage((p) => p + 1)}
                  >
                    {t("detail.logs.next")}
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("detail.confirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("detail.confirmText", { name: plugin.name })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={uninstalling}>
              {t("detail.cancel")}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={uninstalling}
              onClick={() => void uninstall()}
            >
              {uninstalling && (
                <Loader2 size={14} className="mr-1 animate-spin" />
              )}
              {t("detail.confirmUninstall")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
