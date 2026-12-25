"use client";

// [OP-520] Data sovereignty overview. The settings page linked here, but only
// /data-sovereignty/regions existed.
//
// Roles, mirroring the routes:
//   - tenant-config, residency-rules, replications: GET withAuth() (every
//     member), every write withAuth("admin").
//   - audit-log: GET withAuth("admin"), so the log is only loaded for admins.
//   - regions: read here for the selects only. Region writes need a platform
//     administrator (PLATFORM_SCOPED_WRITE_PREFIXES); the page offers none.
// Replications have no DELETE route; they are activated or paused instead.
//
// No ModuleGate: module-guard.ts maps `/data-sovereignty` to "platform", not
// to a licensable module, like the regions page next to it.

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Globe, Loader2, Pencil, Plus, Trash2 } from "lucide-react";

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
import {
  ReplicationDialog,
  type RegionOption,
} from "@/components/data-sovereignty/replication-dialog";
import {
  ResidencyRuleDialog,
  type ResidencyRuleRecord,
} from "@/components/data-sovereignty/residency-rule-dialog";
import {
  TenantConfigForm,
  type TenantConfigRecord,
} from "@/components/data-sovereignty/tenant-config-form";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { apiErrorFromResponse, fetchJson } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";

// [OP-520] withAuth("admin") on every write and on the audit-log read.
const SOVEREIGNTY_ADMIN_ROLES = ["admin"] as const;

const PAGE_SIZE = 20;

interface Paged<T> {
  data: T[];
  pagination: { page: number; totalPages: number; total: number };
}

interface Replication {
  id: string;
  sourceRegionId: string;
  targetRegionId: string;
  status: string;
  replicationType: string;
  lastSyncAt: string | null;
  lagSeconds: number | null;
}

interface AuditEntry {
  id: string;
  eventType: string;
  regionCode: string | null;
  targetRegionCode: string | null;
  description: string;
  isViolation: boolean;
  createdAt: string;
}

export default function DataSovereigntyPage() {
  const t = useTranslations("dataSovereignty");
  const label = useEnumLabel();
  const apiErrorMessage = useApiErrorMessage();
  const { formatDateTime, formatNumber } = useDateFormat();
  const isAdmin = useHasOrgRole(SOVEREIGNTY_ADMIN_ROLES);

  const [rulePage, setRulePage] = useState(1);
  const [replicationPage, setReplicationPage] = useState(1);
  const [auditPage, setAuditPage] = useState(1);
  const [violationsOnly, setViolationsOnly] = useState(false);
  const [editingRule, setEditingRule] = useState<
    ResidencyRuleRecord | "new" | null
  >(null);
  const [deletingRule, setDeletingRule] = useState<ResidencyRuleRecord | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);
  const [creatingReplication, setCreatingReplication] = useState(false);
  const [busyReplication, setBusyReplication] = useState<string | null>(null);
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [replicationError, setReplicationError] = useState<string | null>(null);

  const regionsQuery = useQuery({
    queryKey: ["data-sovereignty", "regions", "options"],
    queryFn: () =>
      fetchJson<{ data: RegionOption[] }>(
        "/api/v1/data-sovereignty/regions?limit=100",
      ),
  });
  const regions = regionsQuery.data?.data ?? [];

  const tenantQuery = useQuery({
    queryKey: ["data-sovereignty", "tenant-config"],
    queryFn: () =>
      fetchJson<{ data: TenantConfigRecord | null }>(
        "/api/v1/data-sovereignty/tenant-config",
      ),
  });

  const rulesQuery = useQuery({
    queryKey: ["data-sovereignty", "residency-rules", rulePage],
    queryFn: () =>
      fetchJson<Paged<ResidencyRuleRecord>>(
        `/api/v1/data-sovereignty/residency-rules?page=${rulePage}&limit=${PAGE_SIZE}`,
      ),
  });

  const replicationsQuery = useQuery({
    queryKey: ["data-sovereignty", "replications", replicationPage],
    queryFn: () =>
      fetchJson<Paged<Replication>>(
        `/api/v1/data-sovereignty/replications?page=${replicationPage}&limit=${PAGE_SIZE}`,
      ),
  });

  const auditQuery = useQuery({
    queryKey: ["data-sovereignty", "audit-log", auditPage, violationsOnly],
    queryFn: () =>
      fetchJson<Paged<AuditEntry>>(
        `/api/v1/data-sovereignty/audit-log?page=${auditPage}&limit=${PAGE_SIZE}${
          violationsOnly ? "&isViolation=true" : ""
        }`,
      ),
    enabled: isAdmin,
  });

  const regionName = (id: string) =>
    regions.find((r) => r.id === id)?.name ?? "—";

  const pager = (
    page: { page: number; totalPages: number } | undefined,
    setPage: (fn: (p: number) => number) => void,
  ) =>
    page && page.totalPages > 1 ? (
      <div className="flex items-center justify-end gap-2 text-sm">
        <Button
          variant="outline"
          size="sm"
          disabled={page.page <= 1}
          onClick={() => setPage((p) => p - 1)}
        >
          {t("pager.previous")}
        </Button>
        <span>
          {t("pager.page", { page: page.page, total: page.totalPages })}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={page.page >= page.totalPages}
          onClick={() => setPage((p) => p + 1)}
        >
          {t("pager.next")}
        </Button>
      </div>
    ) : null;

  const loading = (
    <div className="flex justify-center py-6">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );

  const deleteRule = async () => {
    if (!deletingRule) return;
    setDeleting(true);
    setRuleError(null);
    try {
      const res = await fetch(
        `/api/v1/data-sovereignty/residency-rules/${deletingRule.id}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        setRuleError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("residencyRules.deleteFailed"),
          ),
        );
        return;
      }
      await rulesQuery.refetch();
    } finally {
      setDeleting(false);
      setDeletingRule(null);
    }
  };

  const setReplicationStatus = async (id: string, status: string) => {
    setBusyReplication(id);
    setReplicationError(null);
    try {
      const res = await fetch(`/api/v1/data-sovereignty/replications/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        setReplicationError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("replications.actionFailed"),
          ),
        );
        return;
      }
      await replicationsQuery.refetch();
    } finally {
      setBusyReplication(null);
    }
  };

  const regionList = (codes: string[] | null) =>
    codes && codes.length > 0
      ? codes.map((c) => enumLabel(t, "regionCodes", c)).join(", ")
      : "—";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">{t("overview.title")}</h1>
          <p className="text-muted-foreground">{t("overview.description")}</p>
        </div>
        <Button variant="outline" asChild>
          <Link href="/data-sovereignty/regions">
            <Globe className="mr-2 h-4 w-4" />
            {t("overview.regionsLink")}
          </Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("tenantConfig.title")}</CardTitle>
          <CardDescription>{t("tenantConfig.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          {tenantQuery.isPending || regionsQuery.isPending ? (
            loading
          ) : tenantQuery.error || regionsQuery.error ? (
            <ErrorRetry
              className=""
              message={apiErrorMessage(
                tenantQuery.error ?? regionsQuery.error,
                t("tenantConfig.loadFailed"),
              )}
              onRetry={() => {
                void tenantQuery.refetch();
                void regionsQuery.refetch();
              }}
            />
          ) : (
            <TenantConfigForm
              key={tenantQuery.dataUpdatedAt}
              config={tenantQuery.data?.data ?? null}
              regions={regions}
              canEdit={isAdmin}
              onSaved={async () => {
                await tenantQuery.refetch();
              }}
            />
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>{t("residencyRules.title")}</CardTitle>
            <CardDescription>{t("residencyRules.description")}</CardDescription>
          </div>
          {isAdmin && (
            <Button onClick={() => setEditingRule("new")}>
              <Plus className="mr-2 h-4 w-4" />
              {t("residencyRules.addRule")}
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {ruleError && (
            <p role="alert" className="text-sm text-red-700">
              {ruleError}
            </p>
          )}
          {rulesQuery.isPending ? (
            loading
          ) : rulesQuery.error ? (
            <ErrorRetry
              className=""
              message={apiErrorMessage(
                rulesQuery.error,
                t("residencyRules.loadFailed"),
              )}
              onRetry={() => void rulesQuery.refetch()}
            />
          ) : rulesQuery.data.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("residencyRules.empty")}
            </p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("name")}</TableHead>
                    <TableHead>{t("residencyRules.ruleType")}</TableHead>
                    <TableHead>{t("residencyRules.allowedRegions")}</TableHead>
                    <TableHead>{t("residencyRules.deniedRegions")}</TableHead>
                    <TableHead>
                      {t("residencyRules.complianceFramework")}
                    </TableHead>
                    <TableHead>{t("residencyRules.violationAction")}</TableHead>
                    <TableHead>{t("residencyRules.enforced")}</TableHead>
                    {isAdmin && <TableHead />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rulesQuery.data.data.map((rule) => (
                    <TableRow key={rule.id}>
                      <TableCell className="font-medium">{rule.name}</TableCell>
                      <TableCell>
                        {enumLabel(t, "ruleTypes", rule.ruleType)}
                      </TableCell>
                      <TableCell>{regionList(rule.allowedRegions)}</TableCell>
                      <TableCell>{regionList(rule.deniedRegions)}</TableCell>
                      <TableCell>
                        {enumLabel(
                          t,
                          "complianceFrameworks",
                          rule.complianceFramework,
                        )}
                      </TableCell>
                      <TableCell>
                        {enumLabel(t, "violationActions", rule.violationAction)}
                      </TableCell>
                      <TableCell>
                        {label("yesNo", rule.isEnforced ? "yes" : "no")}
                      </TableCell>
                      {isAdmin && (
                        <TableCell className="whitespace-nowrap text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("residencyRules.edit", {
                              name: rule.name,
                            })}
                            onClick={() => setEditingRule(rule)}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("residencyRules.delete", {
                              name: rule.name,
                            })}
                            onClick={() => setDeletingRule(rule)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {pager(rulesQuery.data.pagination, setRulePage)}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>{t("replications.title")}</CardTitle>
            <CardDescription>{t("replications.description")}</CardDescription>
          </div>
          {isAdmin && (
            <Button
              disabled={regions.length < 2}
              onClick={() => setCreatingReplication(true)}
            >
              <Plus className="mr-2 h-4 w-4" />
              {t("replications.addReplication")}
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {replicationError && (
            <p role="alert" className="text-sm text-red-700">
              {replicationError}
            </p>
          )}
          {replicationsQuery.isPending ? (
            loading
          ) : replicationsQuery.error ? (
            <ErrorRetry
              className=""
              message={apiErrorMessage(
                replicationsQuery.error,
                t("replications.loadFailed"),
              )}
              onRetry={() => void replicationsQuery.refetch()}
            />
          ) : replicationsQuery.data.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("replications.empty")}
            </p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("replications.sourceRegion")}</TableHead>
                    <TableHead>{t("replications.targetRegion")}</TableHead>
                    <TableHead>{t("replications.type")}</TableHead>
                    <TableHead>{t("status")}</TableHead>
                    <TableHead>{t("replications.lastSync")}</TableHead>
                    <TableHead>{t("replications.lag")}</TableHead>
                    {isAdmin && <TableHead />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {replicationsQuery.data.data.map((rep) => (
                    <TableRow key={rep.id}>
                      <TableCell>{regionName(rep.sourceRegionId)}</TableCell>
                      <TableCell>{regionName(rep.targetRegionId)}</TableCell>
                      <TableCell>
                        {enumLabel(t, "replicationTypes", rep.replicationType)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            rep.status === "active"
                              ? "default"
                              : rep.status === "failed"
                                ? "destructive"
                                : "secondary"
                          }
                        >
                          {label("status", rep.status)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {rep.lastSyncAt ? formatDateTime(rep.lastSyncAt) : "—"}
                      </TableCell>
                      <TableCell>
                        {rep.lagSeconds === null
                          ? "—"
                          : formatNumber(rep.lagSeconds)}
                      </TableCell>
                      {isAdmin && (
                        <TableCell className="text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busyReplication !== null}
                            onClick={() =>
                              void setReplicationStatus(
                                rep.id,
                                rep.status === "active" ? "paused" : "active",
                              )
                            }
                          >
                            {rep.status === "active"
                              ? t("replications.pause")
                              : t("replications.activate")}
                          </Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {pager(replicationsQuery.data.pagination, setReplicationPage)}
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>{t("auditLog.title")}</CardTitle>
            <CardDescription>{t("auditLog.description")}</CardDescription>
          </div>
          {isAdmin && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={violationsOnly}
                onChange={(e) => {
                  setViolationsOnly(e.target.checked);
                  setAuditPage(1);
                }}
              />
              {t("auditLog.isViolation")}
            </label>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {!isAdmin ? (
            <p className="text-sm text-muted-foreground">
              {t("auditLog.adminOnly")}
            </p>
          ) : auditQuery.isPending ? (
            loading
          ) : auditQuery.error ? (
            <ErrorRetry
              className=""
              message={apiErrorMessage(
                auditQuery.error,
                t("auditLog.loadFailed"),
              )}
              onRetry={() => void auditQuery.refetch()}
            />
          ) : auditQuery.data.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("auditLog.empty")}
            </p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("auditLog.time")}</TableHead>
                    <TableHead>{t("auditLog.eventType")}</TableHead>
                    <TableHead>{t("auditLog.regions")}</TableHead>
                    <TableHead>{t("auditLog.entry")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditQuery.data.data.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="whitespace-nowrap">
                        {formatDateTime(entry.createdAt)}
                      </TableCell>
                      <TableCell>
                        <span className="flex items-center gap-2">
                          {enumLabel(t, "eventTypes", entry.eventType)}
                          {entry.isViolation && (
                            <Badge variant="destructive">
                              {t("auditLog.violation")}
                            </Badge>
                          )}
                        </span>
                      </TableCell>
                      <TableCell>
                        {entry.targetRegionCode
                          ? t("auditLog.transfer", {
                              from: enumLabel(
                                t,
                                "regionCodes",
                                entry.regionCode,
                              ),
                              to: enumLabel(
                                t,
                                "regionCodes",
                                entry.targetRegionCode,
                              ),
                            })
                          : enumLabel(t, "regionCodes", entry.regionCode)}
                      </TableCell>
                      <TableCell>{entry.description}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {pager(auditQuery.data.pagination, setAuditPage)}
            </>
          )}
        </CardContent>
      </Card>

      {editingRule !== null && (
        <ResidencyRuleDialog
          rule={editingRule === "new" ? null : editingRule}
          onClose={() => setEditingRule(null)}
          onSaved={async () => {
            await rulesQuery.refetch();
          }}
        />
      )}

      {creatingReplication && (
        <ReplicationDialog
          regions={regions}
          onClose={() => setCreatingReplication(false)}
          onCreated={async () => {
            await replicationsQuery.refetch();
          }}
        />
      )}

      <AlertDialog
        open={deletingRule !== null}
        onOpenChange={(open) => !open && setDeletingRule(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("residencyRules.deleteConfirmTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("residencyRules.deleteConfirmText", {
                name: deletingRule?.name ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>
              {t("cancel")}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={deleting}
              onClick={() => void deleteRule()}
            >
              {deleting && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("residencyRules.deleteConfirm")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
