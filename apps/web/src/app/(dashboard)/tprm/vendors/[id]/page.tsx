"use client";

import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { useParams, useRouter } from "next/navigation";
import {
  Loader2,
  ArrowLeft,
  Building2,
  ClipboardCheck,
  Shield,
  FileText,
  RefreshCcw,
} from "lucide-react";
import Link from "next/link";

import { ModuleGate } from "@/components/module/module-gate";
import { DdSessionsPanel } from "@/components/tprm/dd-sessions-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { useModuleConfig } from "@/hooks/use-module-config";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

const TIER_COLORS: Record<string, string> = {
  critical: "bg-red-100 text-red-800 border-red-200",
  important: "bg-yellow-100 text-yellow-800 border-yellow-200",
  standard: "bg-gray-100 text-gray-800 border-gray-200",
  low_risk: "bg-green-100 text-green-800 border-green-200",
};

const STATUS_COLORS: Record<string, string> = {
  prospect: "bg-gray-100 text-gray-700",
  onboarding: "bg-blue-100 text-blue-900",
  active: "bg-green-100 text-green-900",
  under_review: "bg-yellow-100 text-yellow-900",
  suspended: "bg-red-100 text-red-900",
  terminated: "bg-gray-200 text-gray-500",
};

interface VendorDetailBundle {
  vendor: Record<string, unknown> | null;
  contacts: Array<Record<string, unknown>>;
  ddRecords: Array<Record<string, unknown>>;
  assessments: Array<Record<string, unknown>>;
  lksgRecords: Array<Record<string, unknown>>;
  contracts: Array<Record<string, unknown>>;
  contractsFailed: boolean;
}

export default function VendorDetailPage() {
  return (
    <ModuleGate moduleKey="tprm">
      <ModuleTabNav />
      <VendorDetailInner />
    </ModuleGate>
  );
}

function VendorDetailInner() {
  const t = useTranslations("tprm");
  const label = useEnumLabel();
  const tContracts = useTranslations("contracts");
  const router = useRouter();
  const { id } = useParams<{ id: string }>();

  const [tab, setTab] = useState("overview");
  // [OP-519] Contracts live in their own module. With it switched off the
  // list route answers 404, and the tab said "no linked contracts" -- the
  // tab is now left out, and any other failed load says so.
  const {
    loading: contractModuleLoading,
    error: contractModuleUnknown,
    isAccessible: contractModuleOn,
  } = useModuleConfig("contract");
  const showContracts =
    contractModuleLoading || !!contractModuleUnknown || contractModuleOn;

  // [OP-245 · Shape A] Fetch on mount via `@tanstack/react-query` instead of
  // an effect plus mirrored loading and data state (pattern from Wave 7b,
  // `catalogs/objects/page.tsx`). The six fetches always ran together —
  // hence one query with one object. A network error is no longer swallowed
  // but ends up in the query's error state; the page then shows "not
  // found", as before.
  const {
    data: bundle,
    isPending: loading,
    refetch,
  } = useQuery<VendorDetailBundle>({
    queryKey: ["vendors", id, "detail"],
    queryFn: async () => {
      const [vendorRes, contactRes, ddRes, assessRes, contractRes] =
        await Promise.all([
          fetch(`/api/v1/vendors/${id}`),
          fetch(`/api/v1/vendors/${id}/contacts`),
          fetch(`/api/v1/vendors/${id}/due-diligence`),
          fetch(`/api/v1/vendors/${id}/risk-assessments`),
          fetch(`/api/v1/contracts?vendorId=${id}&limit=50`),
        ]);

      const result: VendorDetailBundle = {
        vendor: null,
        contacts: [],
        ddRecords: [],
        assessments: [],
        lksgRecords: [],
        contracts: [],
        contractsFailed: false,
      };

      if (vendorRes.ok) {
        const json = await vendorRes.json();
        result.vendor = json.data ?? null;

        // Fetch LkSG if relevant
        if (json.data?.isLksgRelevant) {
          const lksgRes = await fetch(`/api/v1/lksg/${id}/assessment`);
          if (lksgRes.ok) {
            const lksgJson = await lksgRes.json();
            result.lksgRecords = lksgJson.data ?? [];
          }
        }
      }
      if (contactRes.ok) result.contacts = (await contactRes.json()).data ?? [];
      if (ddRes.ok) result.ddRecords = (await ddRes.json()).data ?? [];
      if (assessRes.ok)
        result.assessments = (await assessRes.json()).data ?? [];
      if (contractRes.ok)
        result.contracts = (await contractRes.json()).data ?? [];
      else result.contractsFailed = true;
      return result;
    },
  });
  const vendor = bundle?.vendor ?? null;
  const contacts = bundle?.contacts ?? [];
  const ddRecords = bundle?.ddRecords ?? [];
  const assessments = bundle?.assessments ?? [];
  const lksgRecords = bundle?.lksgRecords ?? [];
  const contracts = bundle?.contracts ?? [];
  const contractsFailed = bundle?.contractsFailed ?? false;

  const fetchAll = useCallback(async () => {
    await refetch();
  }, [refetch]);

  if (loading && !vendor) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (!vendor) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-500">{t("vendor.notFound")}</p>
      </div>
    );
  }

  const v = vendor as Record<string, string | number | boolean | null>;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => router.push("/tprm/vendors")}
        >
          <ArrowLeft size={16} />
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-gray-900">{String(v.name)}</h1>
          {v.legalName && (
            <p className="text-sm text-gray-500">{String(v.legalName)}</p>
          )}
        </div>
        <Badge variant="outline" className={TIER_COLORS[String(v.tier)] ?? ""}>
          {t(`tier.${String(v.tier)}`)}
        </Badge>
        <Badge
          variant="outline"
          className={STATUS_COLORS[String(v.status)] ?? ""}
        >
          {t(`status.${String(v.status)}`)}
        </Badge>
        <Button variant="outline" size="sm" onClick={fetchAll}>
          <RefreshCcw size={14} />
        </Button>
      </div>

      {/* Tabs */}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="overview" className="gap-1.5">
            <Building2 size={14} /> {t("tab.overview")}
          </TabsTrigger>
          <TabsTrigger value="dd" className="gap-1.5">
            <ClipboardCheck size={14} /> {t("tab.dueDiligence")}
          </TabsTrigger>
          <TabsTrigger value="risk" className="gap-1.5">
            <Shield size={14} /> {t("tab.riskAssessment")}
          </TabsTrigger>
          {showContracts && (
            <TabsTrigger value="contracts" className="gap-1.5">
              <FileText size={14} /> {t("tab.contracts")}
              {!contractsFailed && ` (${contracts.length})`}
            </TabsTrigger>
          )}
          {v.isLksgRelevant && (
            <TabsTrigger value="lksg" className="gap-1.5">
              <Shield size={14} /> {t("tab.lksg")}
            </TabsTrigger>
          )}
        </TabsList>

        {/* Overview */}
        <TabsContent value="overview" className="mt-4 space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-lg border border-gray-200 bg-white p-6">
              <h3 className="text-sm font-semibold text-gray-900 mb-4">
                {t("vendor.details")}
              </h3>
              <dl className="space-y-3">
                <DetailRow
                  label={t("vendor.category")}
                  value={t(`category.${String(v.category)}`)}
                />
                <DetailRow
                  label={t("vendor.country")}
                  value={String(v.country ?? "\u2014")}
                />
                <DetailRow
                  label={t("vendor.website")}
                  value={String(v.website ?? "\u2014")}
                />
                <DetailRow
                  label={t("vendor.taxId")}
                  value={String(v.taxId ?? "\u2014")}
                />
                <DetailRow
                  label={t("vendor.owner")}
                  value={String(v.ownerName ?? "\u2014")}
                />
              </dl>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white p-6">
              <h3 className="text-sm font-semibold text-gray-900 mb-4">
                {t("vendor.riskInfo")}
              </h3>
              <dl className="space-y-3">
                <DetailRow
                  label={t("vendor.inherentScore")}
                  value={
                    v.inherentRiskScore != null
                      ? `${v.inherentRiskScore}/25`
                      : "\u2014"
                  }
                />
                <DetailRow
                  label={t("vendor.residualScore")}
                  value={
                    v.residualRiskScore != null
                      ? `${v.residualRiskScore}/25`
                      : "\u2014"
                  }
                />
                <DetailRow
                  label={t("vendor.lastAssessment")}
                  value={String(v.lastAssessmentDate ?? "\u2014")}
                />
                <DetailRow
                  label={t("vendor.nextAssessment")}
                  value={String(v.nextAssessmentDate ?? "\u2014")}
                />
              </dl>
            </div>
          </div>

          {/* Contacts */}
          <div className="rounded-lg border border-gray-200 bg-white p-6">
            <h3 className="text-sm font-semibold text-gray-900 mb-4">
              {t("vendor.contacts")} ({contacts.length})
            </h3>
            {contacts.length === 0 ? (
              <p className="text-sm text-gray-400">{t("vendor.noContacts")}</p>
            ) : (
              <div className="space-y-2">
                {contacts.map((c: Record<string, unknown>) => (
                  <div
                    key={String(c.id)}
                    className="flex items-center justify-between rounded border border-gray-100 px-3 py-2"
                  >
                    <div>
                      <span className="text-sm font-medium text-gray-900">
                        {String(c.name)}
                      </span>
                      {Boolean(c.role) && (
                        <span className="ml-2 text-xs text-gray-500">
                          ({String(c.role)})
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3 text-sm text-gray-500">
                      {Boolean(c.email) && <span>{String(c.email)}</span>}
                      {Boolean(c.isPrimary) && (
                        <Badge variant="outline" className="text-xs">
                          {t("contactPrimary")}
                        </Badge>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </TabsContent>

        {/* Due Diligence */}
        <TabsContent value="dd" className="mt-4 space-y-4">
          <DdSessionsPanel
            vendorId={id}
            contacts={contacts}
            legacyRecords={ddRecords}
          />
        </TabsContent>

        {/* Risk Assessment */}
        <TabsContent value="risk" className="mt-4 space-y-4">
          <h3 className="text-sm font-semibold text-gray-900">
            {t("risk.history")}
          </h3>
          {assessments.length === 0 ? (
            <p className="text-sm text-gray-400">{t("risk.noAssessments")}</p>
          ) : (
            <div className="space-y-2">
              {assessments.map((a: Record<string, unknown>) => (
                <div
                  key={String(a.id)}
                  className="rounded border border-gray-200 bg-white px-4 py-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-gray-900">
                      {String(a.assessmentDate)}
                    </span>
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-gray-500">
                        {t("risk.inherent")}: {String(a.inherentRiskScore)}/25
                      </span>
                      <span className="text-gray-500">
                        {t("risk.residual")}: {String(a.residualRiskScore)}/25
                      </span>
                      {Boolean(a.riskTrend) && (
                        <Badge variant="outline" className="text-xs">
                          {label("trend", a.riskTrend as string)}
                        </Badge>
                      )}
                    </div>
                  </div>
                  {Boolean(a.notes) && (
                    <p className="text-xs text-gray-500 mt-1">
                      {String(a.notes)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Contracts */}
        <TabsContent value="contracts" className="mt-4 space-y-4">
          <h3 className="text-sm font-semibold text-gray-900">
            {t("tab.contracts")}
          </h3>
          {contractsFailed ? (
            <p role="alert" className="text-sm text-red-600">
              {t("vendor.contractsLoadFailed")}
            </p>
          ) : contracts.length === 0 ? (
            <p className="text-sm text-gray-400">{t("vendor.noContracts")}</p>
          ) : (
            <div className="space-y-2">
              {contracts.map((c: Record<string, unknown>) => (
                <Link
                  key={String(c.id)}
                  href={`/contracts/${String(c.id)}`}
                  className="flex items-center justify-between rounded border border-gray-200 bg-white px-4 py-3 hover:border-blue-300 transition-colors"
                >
                  <span className="text-sm font-medium text-blue-600">
                    {String(c.title)}
                  </span>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-xs">
                      {enumLabel(
                        tContracts,
                        "type",
                        c.contractType as string | null,
                      )}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      {enumLabel(
                        tContracts,
                        "status",
                        c.status as string | null,
                      )}
                    </Badge>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </TabsContent>

        {/* LkSG */}
        {v.isLksgRelevant && (
          <TabsContent value="lksg" className="mt-4 space-y-4">
            <h3 className="text-sm font-semibold text-gray-900">
              {t("lksg.assessments")}
            </h3>
            {lksgRecords.length === 0 ? (
              <p className="text-sm text-gray-400">{t("lksg.noAssessments")}</p>
            ) : (
              <div className="space-y-2">
                {lksgRecords.map((a: Record<string, unknown>) => (
                  <div
                    key={String(a.id)}
                    className="rounded border border-gray-200 bg-white px-4 py-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-gray-900">
                        {String(a.assessmentDate)}
                      </span>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-xs">
                          {enumLabel(
                            t,
                            "lksg.tierValue",
                            a.lksgTier as string | null,
                          )}
                        </Badge>
                        <Badge variant="outline" className="text-xs">
                          {enumLabel(
                            t,
                            "lksg.assessmentStatus",
                            a.status as string | null,
                          )}
                        </Badge>
                        {Boolean(a.overallRiskLevel) && (
                          <Badge variant="outline" className="text-xs">
                            {enumLabel(
                              t,
                              "lksg.risk",
                              a.overallRiskLevel as string | null,
                            )}
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-sm text-gray-500">{label}</dt>
      <dd className="text-sm font-medium text-gray-900">{value}</dd>
    </div>
  );
}
