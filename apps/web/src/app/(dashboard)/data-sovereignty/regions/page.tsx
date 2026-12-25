"use client";

// Data regions of the platform.
//
// [OP-522] The page offered an "Add region" button without a handler. Every
// member may read the regions (GET withAuth()); creating and editing them
// (POST /regions, PATCH /regions/:id) needs withAuth("admin") AND a platform
// administrator (requirePlatformAdmin), because a region is platform-wide
// configuration without org_id. The page learns the second condition from
// GET /api/v1/users/me (`isPlatformAdmin`) and offers the actions only when
// both hold. A region is retired through its status ("decommissioned");
// there is no DELETE route.
//
// No ModuleGate: module-guard.ts maps `/data-sovereignty` to "platform", not
// to a licensable module.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Globe, Loader2, Pencil, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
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
  RegionDialog,
  type DataRegionRecord,
} from "@/components/data-sovereignty/region-dialog";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { fetchJson } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";

// [OP-522] withAuth("admin") of POST and PATCH; requirePlatformAdmin on top.
const REGION_WRITE_ROLES = ["admin"] as const;

const statusVariant = (s: string) => {
  switch (s) {
    case "active":
      return "default" as const;
    case "maintenance":
      return "outline" as const;
    case "decommissioned":
      return "destructive" as const;
    default:
      return "secondary" as const;
  }
};

export default function DataRegionsPage() {
  const t = useTranslations("dataSovereignty");
  const apiErrorMessage = useApiErrorMessage();
  const { formatNumber } = useDateFormat();
  const isOrgAdmin = useHasOrgRole(REGION_WRITE_ROLES);
  // `undefined` = dialog closed, `null` = create, a record = edit.
  const [editing, setEditing] = useState<DataRegionRecord | null | undefined>(
    undefined,
  );

  const regionsQuery = useQuery({
    queryKey: ["data-sovereignty", "regions", "all"],
    queryFn: () =>
      fetchJson<{ data: DataRegionRecord[] }>(
        "/api/v1/data-sovereignty/regions?limit=100",
      ),
  });

  const meQuery = useQuery({
    queryKey: ["users", "me"],
    queryFn: () =>
      fetchJson<{ data: { isPlatformAdmin?: boolean } }>("/api/v1/users/me"),
    enabled: isOrgAdmin,
  });
  const canWrite = isOrgAdmin && meQuery.data?.data.isPlatformAdmin === true;

  const regions = regionsQuery.data?.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">{t("regionsTitle")}</h1>
          <p className="text-muted-foreground">{t("regionsDescription")}</p>
        </div>
        {canWrite && (
          <Button onClick={() => setEditing(null)}>
            <Plus className="mr-2 h-4 w-4" />
            {t("addRegion")}
          </Button>
        )}
      </div>

      {regionsQuery.isPending ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : regionsQuery.error ? (
        <ErrorRetry
          message={apiErrorMessage(
            regionsQuery.error,
            t("regionForm.loadFailed"),
          )}
          onRetry={() => void regionsQuery.refetch()}
        />
      ) : regions.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("regionForm.empty")}</p>
      ) : (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("regionCode")}</TableHead>
                <TableHead>{t("name")}</TableHead>
                <TableHead>{t("location")}</TableHead>
                <TableHead>{t("provider")}</TableHead>
                <TableHead>{t("status")}</TableHead>
                <TableHead>{t("tenants")}</TableHead>
                {canWrite && (
                  <TableHead>
                    <span className="sr-only">{t("regionForm.actions")}</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {regions.map((region) => (
                <TableRow key={region.id}>
                  <TableCell className="font-mono">
                    <div className="flex items-center gap-2">
                      <Globe className="h-4 w-4 text-muted-foreground" />
                      {enumLabel(t, "regionCodes", region.code)}
                      {region.isDefault && (
                        <Badge variant="outline">{t("default")}</Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>{region.name}</TableCell>
                  <TableCell>{region.location}</TableCell>
                  <TableCell>{region.provider}</TableCell>
                  <TableCell>
                    <Badge variant={statusVariant(region.status)}>
                      {enumLabel(t, "regionStatus", region.status)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {formatNumber(region.currentTenants)}
                    {region.maxTenants
                      ? ` / ${formatNumber(region.maxTenants)}`
                      : ""}
                  </TableCell>
                  {canWrite && (
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={t("regionForm.edit", {
                          name: region.name,
                        })}
                        onClick={() => setEditing(region)}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {editing !== undefined && (
        <RegionDialog
          region={editing}
          usedCodes={regions.map((r) => r.code)}
          onClose={() => setEditing(undefined)}
          onSaved={async () => {
            await regionsQuery.refetch();
          }}
        />
      )}
    </div>
  );
}
