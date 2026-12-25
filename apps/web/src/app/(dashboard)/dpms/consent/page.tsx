"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Plus, Shield } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { ConsentType } from "@grc/shared";
import { enumLabel } from "@/lib/enum-label";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { ConsentTypeDialog } from "@/components/dpms/consent-type-dialog";

// [OP-516] POST /dpms/consent-types admits these roles.
const CONSENT_TYPE_CREATE_ROLES = ["admin", "dpo"] as const;

export default function ConsentDashboardPage() {
  return (
    <ModuleGate moduleKey="dpms">
      <ModuleTabNav />
      <ConsentDashboardInner />
    </ModuleGate>
  );
}

function ConsentDashboardInner() {
  const t = useTranslations("dpmsAdvanced");
  const [types, setTypes] = useState<ConsentType[]>([]);
  const [loading, setLoading] = useState(true);
  // [OP-516] The page could only list consent types; the create dialog
  // posts a new one and reloads the list (reloadKey).
  const [createOpen, setCreateOpen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const canCreate = useHasOrgRole(CONSENT_TYPE_CREATE_ROLES);

  useEffect(() => {
    fetch("/api/v1/dpms/consent-types?limit=100")
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((json) => setTypes(json.data ?? []))
      .finally(() => setLoading(false));
  }, [reloadKey]);

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  const totalActive = types.reduce((a, t) => a + t.activeConsents, 0);
  const totalWithdrawn = types.reduce((a, t) => a + t.totalWithdrawn, 0);
  const avgRate =
    types.length > 0
      ? types.reduce((a, t) => a + t.withdrawalRate, 0) / types.length
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("consentDashboard")}</h1>
        {canCreate && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-2 h-4 w-4" />
            {t("addConsentType")}
          </Button>
        )}
      </div>

      <ConsentTypeDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={() => setReloadKey((k) => k + 1)}
      />

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">{t("activeConsents")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-green-600">
              {totalActive}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">{t("totalWithdrawals")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold text-red-600">
              {totalWithdrawn}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">{t("avgWithdrawalRate")}</CardTitle>
          </CardHeader>
          <CardContent>
            <div
              className={`text-3xl font-bold ${avgRate > 30 ? "text-red-600" : "text-green-600"}`}
            >
              {avgRate.toFixed(1)}%
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-2">
        {types.map((ct) => (
          <Card key={ct.id}>
            <CardContent className="flex items-center gap-4 py-4">
              <Shield className="h-5 w-5 text-muted-foreground" />
              <div className="flex-1">
                <p className="font-medium">{ct.name}</p>
                <p className="text-sm text-muted-foreground">
                  {enumLabel(t, "consentPurpose", ct.purpose)} /{" "}
                  {enumLabel(t, "collectionPoint", ct.collectionPoint)}
                </p>
              </div>
              <div className="text-right text-sm">
                <div>
                  {t("active")}: <strong>{ct.activeConsents}</strong>
                </div>
                <div
                  className={
                    ct.withdrawalRate > 30
                      ? "text-red-600"
                      : "text-muted-foreground"
                  }
                >
                  {t("withdrawalRate")}: {ct.withdrawalRate}%
                </div>
              </div>
              {ct.freelyGivenStatus && (
                <Badge
                  variant={
                    ct.freelyGivenStatus === "valid"
                      ? "default"
                      : ct.freelyGivenStatus === "questionable"
                        ? "secondary"
                        : "destructive"
                  }
                >
                  {t("freelyGiven", {
                    status: enumLabel(t, "validity", ct.freelyGivenStatus),
                  })}
                </Badge>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
