"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import {
  ArrowLeft,
  Building2,
  Info,
  Loader2,
  Save,
  AlertCircle,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { fetchAllPages } from "@/lib/api-client";
import { enumLabel } from "@/lib/enum-label";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface OrgDetail {
  id: string;
  name: string;
  shortName: string | null;
  type: "subsidiary" | "holding" | "joint_venture" | "branch";
  country: string;
  isEu: boolean;
  parentOrgId: string | null;
  parentOrgName: string | null;
  legalForm: string | null;
  dpoName: string | null;
  dpoEmail: string | null;
  orgCode: string | null;
  isDataController: boolean;
  supervisoryAuthority: string | null;
  dataResidency: string | null;
  dpoUserId: string | null;
  createdAt: string;
  deletedAt: string | null;
}

interface OrgUser {
  id: string;
  name: string;
  email: string;
}

interface GdprFormData {
  orgCode: string;
  isDataController: boolean;
  supervisoryAuthority: string;
  dataResidency: string;
  dpoUserId: string;
}

// [OP-502] Country names come from Intl.DisplayNames in the active locale;
// `code` (ISO 3166 alpha-3) stays the stored value, `region` (alpha-2) is
// what Intl.DisplayNames accepts.
const EU_COUNTRIES = [
  { code: "AUT", region: "AT" },
  { code: "BEL", region: "BE" },
  { code: "BGR", region: "BG" },
  { code: "HRV", region: "HR" },
  { code: "CYP", region: "CY" },
  { code: "CZE", region: "CZ" },
  { code: "DNK", region: "DK" },
  { code: "EST", region: "EE" },
  { code: "FIN", region: "FI" },
  { code: "FRA", region: "FR" },
  { code: "DEU", region: "DE" },
  { code: "GRC", region: "GR" },
  { code: "HUN", region: "HU" },
  { code: "IRL", region: "IE" },
  { code: "ITA", region: "IT" },
  { code: "LVA", region: "LV" },
  { code: "LTU", region: "LT" },
  { code: "LUX", region: "LU" },
  { code: "MLT", region: "MT" },
  { code: "NLD", region: "NL" },
  { code: "POL", region: "PL" },
  { code: "PRT", region: "PT" },
  { code: "ROU", region: "RO" },
  { code: "SVK", region: "SK" },
  { code: "SVN", region: "SI" },
  { code: "ESP", region: "ES" },
  { code: "SWE", region: "SE" },
] as const;

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

// [OP-245 · Shape A] The page made its fetch in an effect and wrote the
// result, the loading state AND the two forms back synchronously
// (`react-hooks/set-state-in-effect`). The fetch now lives in
// `@tanstack/react-query` (pattern from Wave 7b,
// `processes/[id]/ropa/page.tsx`): the server state is the SEED of the
// forms, not their content. The forms have therefore moved into their own
// component that is MOUNTED with the loaded state — React sets the initial
// value on mount, and a mirroring effect is no longer needed.
export default function OrganizationDetailPage() {
  const params = useParams();
  const orgId = params.id as string;
  const t = useTranslations("organizations");

  // Fetch organization. A non-ok response yields `null` as before (the
  // "not found" view); a network error ends up in the error state.
  const {
    data: org = null,
    isPending: loading,
    isError: error,
    refetch,
  } = useQuery<OrgDetail | null>({
    queryKey: ["organizations", orgId],
    queryFn: async () => {
      const res = await fetch(`/api/v1/organizations/${orgId}`);
      if (!res.ok) return null;
      const json = await res.json();
      const raw = (json.data ?? json) as Record<string, unknown>;

      // The detail endpoint returns snake_case (direct SELECT * shape)
      // while the list endpoint returns camelCase. Normalize here so the
      // UI can keep using camelCase consistently. TODO(alpha-followup):
      // converge both endpoints on a single casing convention.
      const data: OrgDetail = {
        id: String(raw.id ?? ""),
        name: String(raw.name ?? ""),
        shortName: (raw.shortName ?? raw.short_name ?? null) as string | null,
        type: (raw.type ?? "subsidiary") as OrgDetail["type"],
        country: String(raw.country ?? raw.country_code ?? ""),
        isEu: Boolean(raw.isEu ?? raw.is_eu ?? false),
        parentOrgId: (raw.parentOrgId ?? raw.parent_org_id ?? null) as
          string | null,
        parentOrgName: (raw.parentOrgName ?? raw.parent_org_name ?? null) as
          string | null,
        legalForm: (raw.legalForm ?? raw.legal_form ?? null) as string | null,
        dpoName: (raw.dpoName ?? raw.dpo_name ?? null) as string | null,
        dpoEmail: (raw.dpoEmail ?? raw.dpo_email ?? null) as string | null,
        orgCode: (raw.orgCode ?? raw.org_code ?? null) as string | null,
        isDataController: Boolean(
          raw.isDataController ?? raw.is_data_controller ?? false,
        ),
        supervisoryAuthority: (raw.supervisoryAuthority ??
          raw.supervisory_authority ??
          null) as string | null,
        dataResidency: (raw.dataResidency ?? raw.data_residency ?? null) as
          string | null,
        dpoUserId: (raw.dpoUserId ?? raw.dpo_user_id ?? null) as string | null,
        createdAt: String(raw.createdAt ?? raw.created_at ?? ""),
        deletedAt: (raw.deletedAt ?? raw.deleted_at ?? null) as string | null,
      };
      return data;
    },
  });

  // The key is incremented ONLY after a successful save, not on every
  // fetch. Otherwise a background fetch would pull the form out from under
  // the user.
  const [seedVersion, setSeedVersion] = useState(0);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-gray-400" />
      </div>
    );
  }

  if (error || !org) {
    return (
      <div className="space-y-4">
        <Link href="/organizations">
          <Button variant="ghost" size="sm">
            <ArrowLeft size={16} />
            {t("backToList")}
          </Button>
        </Link>
        <div className="flex flex-col items-center justify-center h-48 text-gray-400">
          <AlertCircle size={32} className="mb-2" />
          <p className="text-sm">{t("notFound")}</p>
        </div>
      </div>
    );
  }

  return (
    <OrganizationDetailForm
      key={seedVersion}
      orgId={orgId}
      org={org}
      onSaved={async () => {
        await refetch();
        setSeedVersion((v) => v + 1);
      }}
    />
  );
}

function OrganizationDetailForm({
  orgId,
  org,
  onSaved,
}: {
  orgId: string;
  org: OrgDetail;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("organizations");
  const tGdpr = useTranslations("organizations.gdpr");
  const tStatus = useTranslations("status");
  const tActions = useTranslations("actions");
  const locale = useLocale();
  const euCountries = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: "region" });
    return EU_COUNTRIES.map((c) => ({
      code: c.code,
      label: names.of(c.region) ?? c.code,
    })).sort((a, b) => a.label.localeCompare(b.label, locale));
  }, [locale]);

  // GDPR form — seeded from the loaded organization on mount
  const [gdprForm, setGdprForm] = useState<GdprFormData>(() => ({
    orgCode: org.orgCode ?? "",
    isDataController: org.isDataController ?? false,
    supervisoryAuthority: org.supervisoryAuthority ?? "",
    dataResidency: org.dataResidency ?? "",
    dpoUserId: org.dpoUserId ?? "",
  }));
  const [gdprSaving, setGdprSaving] = useState(false);
  const orgCodeLocked = Boolean(org.orgCode);

  // Overview form — seeded from the loaded organization on mount
  const [overviewSaving, setOverviewSaving] = useState(false);
  const [overviewForm, setOverviewForm] = useState(() => ({
    name: org.name,
    shortName: org.shortName ?? "",
    type: org.type as string,
    country: org.country,
    legalForm: org.legalForm ?? "",
    parentOrgId: org.parentOrgId ?? "",
  }));

  // DPO users
  const [dpoUsers, setDpoUsers] = useState<OrgUser[]>([]);

  // Candidate parent orgs (all orgs in scope minus self — to prevent
  // trivial cycles; deeper cycle prevention lives server-side).
  const [parentOptions, setParentOptions] = useState<
    Array<{ id: string; name: string; type?: string }>
  >([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/v1/organizations?limit=100");
        if (!res.ok) return;
        const json = await res.json();
        const rows = (json.data ?? [])
          .filter((r: Record<string, unknown>) => String(r.id) !== orgId)
          .map((r: Record<string, unknown>) => ({
            id: String(r.id),
            name: String(r.name),
            type: r.type ? String(r.type) : undefined,
          }));
        if (!cancelled) setParentOptions(rows);
      } catch {
        /* non-critical */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  // Fetch DPO users (users with dpo role in this org)
  useEffect(() => {
    // [ARCTOS-FULL-2026-08-31 · OP-050] `limit=200` ⇒ 422 ⇒ the DPO
    // selection stayed empty for every tenant. An empty selection field
    // reads here like "there is no data protection officer", not like an error.
    fetchAllPages<Record<string, unknown>>("/api/v1/users")
      .then((rows) => {
        const users = rows
          .filter((u: Record<string, unknown>) => {
            const roles = (u.roles ?? []) as Array<{
              role: string;
              orgId: string;
            }>;
            return roles.some((r) => r.role === "dpo" && r.orgId === orgId);
          })
          .map((u: Record<string, unknown>) => ({
            id: u.id as string,
            name: (u.name as string) || (u.email as string),
            email: u.email as string,
          }));
        setDpoUsers(users);
      })
      .catch((err) => {
        console.error("organizations: DPO options not loaded", err);
      });
  }, [orgId]);

  // Save overview
  const handleOverviewSave = async () => {
    setOverviewSaving(true);
    try {
      const res = await fetch(`/api/v1/organizations/${orgId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: overviewForm.name.trim(),
          shortName: overviewForm.shortName.trim() || null,
          type: overviewForm.type,
          country: overviewForm.country,
          legalForm: overviewForm.legalForm.trim() || null,
          // Empty string = user chose "no parent"; send null to clear the FK.
          parentOrgId: overviewForm.parentOrgId || null,
        }),
      });
      if (!res.ok) throw new Error("Failed");
      toast.success(t("saved"));
      await onSaved();
    } catch {
      toast.error(t("saveError"));
    } finally {
      setOverviewSaving(false);
    }
  };

  // Save GDPR
  const handleGdprSave = async () => {
    setGdprSaving(true);
    try {
      const payload: Record<string, unknown> = {
        isDataController: gdprForm.isDataController,
      };
      if (gdprForm.orgCode.trim() && !orgCodeLocked) {
        payload.orgCode = gdprForm.orgCode.trim();
      }
      if (gdprForm.supervisoryAuthority.trim()) {
        payload.supervisoryAuthority = gdprForm.supervisoryAuthority.trim();
      }
      if (gdprForm.dataResidency) {
        payload.dataResidency = gdprForm.dataResidency;
      }
      if (gdprForm.dpoUserId) {
        payload.dpoUserId = gdprForm.dpoUserId;
      }

      const res = await fetch(`/api/v1/organizations/${orgId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Failed");
      toast.success(tGdpr("saved"));
      await onSaved();
    } catch {
      toast.error(tGdpr("saveError"));
    } finally {
      setGdprSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <ModuleTabNav />
      {/* Back + header */}
      <div className="flex items-center gap-4">
        <Link href="/organizations">
          <Button variant="ghost" size="sm">
            <ArrowLeft size={16} />
            {t("backToList")}
          </Button>
        </Link>
      </div>

      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-lg bg-blue-50">
          <Building2 size={20} className="text-blue-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-gray-900">{org.name}</h1>
          <div className="flex items-center gap-2 mt-1">
            <Badge variant="secondary">{t(`types.${org.type}`)}</Badge>
            <Badge
              variant={org.deletedAt ? "destructive" : "outline"}
              className={
                !org.deletedAt
                  ? "bg-green-100 text-green-800 border-green-200"
                  : undefined
              }
            >
              {org.deletedAt ? tStatus("archived") : tStatus("active")}
            </Badge>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">{t("overview")}</TabsTrigger>
          <TabsTrigger value="gdpr">{tGdpr("tabTitle")}</TabsTrigger>
        </TabsList>

        {/* Overview Tab */}
        <TabsContent value="overview" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t("overview")}</CardTitle>
              <CardDescription>{t("overviewDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Name */}
                <div className="space-y-2">
                  <Label htmlFor="ov-name">{t("name")} *</Label>
                  <Input
                    id="ov-name"
                    value={overviewForm.name}
                    onChange={(e) =>
                      setOverviewForm({ ...overviewForm, name: e.target.value })
                    }
                    required
                  />
                </div>

                {/* Short Name */}
                <div className="space-y-2">
                  <Label htmlFor="ov-short">{t("shortName")}</Label>
                  <Input
                    id="ov-short"
                    value={overviewForm.shortName}
                    onChange={(e) =>
                      setOverviewForm({
                        ...overviewForm,
                        shortName: e.target.value,
                      })
                    }
                  />
                </div>

                {/* Type */}
                <div className="space-y-2">
                  <Label>{t("type")}</Label>
                  <Select
                    value={overviewForm.type}
                    onValueChange={(v) =>
                      setOverviewForm({ ...overviewForm, type: v })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(
                        [
                          "subsidiary",
                          "holding",
                          "joint_venture",
                          "branch",
                        ] as const
                      ).map((orgType) => (
                        <SelectItem key={orgType} value={orgType}>
                          {t(`types.${orgType}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Country */}
                <div className="space-y-2">
                  <Label htmlFor="ov-country">{t("country")}</Label>
                  <Input
                    id="ov-country"
                    value={overviewForm.country}
                    onChange={(e) =>
                      setOverviewForm({
                        ...overviewForm,
                        country: e.target.value.toUpperCase(),
                      })
                    }
                    maxLength={3}
                  />
                </div>

                {/* Parent org — editable */}
                <div className="space-y-2">
                  <Label htmlFor="ov-parent">{t("parentOrg")}</Label>
                  <Select
                    value={overviewForm.parentOrgId || "__none__"}
                    onValueChange={(v) =>
                      setOverviewForm({
                        ...overviewForm,
                        parentOrgId: v === "__none__" ? "" : v,
                      })
                    }
                  >
                    <SelectTrigger id="ov-parent">
                      <SelectValue placeholder={t("parentOrgPlaceholder")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">
                        {t("parentOrgPlaceholder")}
                      </SelectItem>
                      {parentOptions.map((o) => (
                        <SelectItem key={o.id} value={o.id}>
                          {o.type
                            ? `${o.name} (${enumLabel(t, "types", o.type)})`
                            : o.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Legal Form */}
                <div className="space-y-2">
                  <Label htmlFor="ov-legal">{t("legalForm")}</Label>
                  <Input
                    id="ov-legal"
                    value={overviewForm.legalForm}
                    onChange={(e) =>
                      setOverviewForm({
                        ...overviewForm,
                        legalForm: e.target.value,
                      })
                    }
                    placeholder={t("legalFormPlaceholder")}
                  />
                </div>
              </div>

              <div className="flex justify-end pt-4">
                <Button
                  onClick={handleOverviewSave}
                  disabled={overviewSaving || !overviewForm.name.trim()}
                >
                  {overviewSaving ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Save size={16} />
                  )}
                  {tActions("save")}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* GDPR / Data Privacy Tab */}
        <TabsContent value="gdpr" className="mt-4 space-y-4">
          {/* Info banner */}
          <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 flex items-start gap-3">
            <Info size={18} className="text-blue-600 mt-0.5 flex-shrink-0" />
            <p className="text-sm text-blue-800">{tGdpr("gdprInfo")}</p>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">{tGdpr("tabTitle")}</CardTitle>
              <CardDescription>{tGdpr("tabDescription")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Org Code */}
                <div className="space-y-2">
                  <Label htmlFor="gdpr-code">{tGdpr("orgCode")}</Label>
                  <Input
                    id="gdpr-code"
                    value={gdprForm.orgCode}
                    onChange={(e) =>
                      setGdprForm({ ...gdprForm, orgCode: e.target.value })
                    }
                    disabled={orgCodeLocked}
                    className={orgCodeLocked ? "bg-gray-50" : ""}
                    placeholder="ORG-001"
                  />
                  {orgCodeLocked && (
                    <p className="text-xs text-gray-400">
                      {tGdpr("orgCodeLocked")}
                    </p>
                  )}
                </div>

                {/* Data Residency */}
                <div className="space-y-2">
                  <Label>{tGdpr("dataResidency")}</Label>
                  <Select
                    value={gdprForm.dataResidency || "__none__"}
                    onValueChange={(v) =>
                      setGdprForm({
                        ...gdprForm,
                        dataResidency: v === "__none__" ? "" : v,
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={tGdpr("selectCountry")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">{"\u2014"}</SelectItem>
                      {euCountries.map((c) => (
                        <SelectItem key={c.code} value={c.code}>
                          {c.label} ({c.code})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Supervisory Authority */}
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="gdpr-authority">
                    {tGdpr("supervisoryAuthority")}
                  </Label>
                  <Input
                    id="gdpr-authority"
                    value={gdprForm.supervisoryAuthority}
                    onChange={(e) =>
                      setGdprForm({
                        ...gdprForm,
                        supervisoryAuthority: e.target.value,
                      })
                    }
                    placeholder={tGdpr("supervisoryAuthorityPlaceholder")}
                  />
                </div>

                {/* DPO picker */}
                <div className="space-y-2">
                  <Label>{tGdpr("dpoUser")}</Label>
                  <Select
                    value={gdprForm.dpoUserId || "__none__"}
                    onValueChange={(v) =>
                      setGdprForm({
                        ...gdprForm,
                        dpoUserId: v === "__none__" ? "" : v,
                      })
                    }
                  >
                    <SelectTrigger>
                      <SelectValue placeholder={tGdpr("selectDpo")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">{"\u2014"}</SelectItem>
                      {dpoUsers.map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.name} ({u.email})
                        </SelectItem>
                      ))}
                      {dpoUsers.length === 0 && (
                        <SelectItem value="__none__" disabled>
                          {tGdpr("noDpoUsers")}
                        </SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                  {dpoUsers.length === 0 && (
                    <p className="text-xs text-gray-400">
                      {tGdpr("noDpoUsersHint")}
                    </p>
                  )}
                </div>

                {/* Is Data Controller */}
                <div className="space-y-2">
                  <Label>{tGdpr("isDataController")}</Label>
                  <div className="flex items-center gap-3 pt-1">
                    <Switch
                      checked={gdprForm.isDataController}
                      onCheckedChange={(checked) =>
                        setGdprForm({ ...gdprForm, isDataController: checked })
                      }
                    />
                    <span className="text-sm text-gray-600">
                      {gdprForm.isDataController
                        ? tGdpr("isDataControllerYes")
                        : tGdpr("isDataControllerNo")}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex justify-end pt-4">
                <Button onClick={handleGdprSave} disabled={gdprSaving}>
                  {gdprSaving ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <Save size={16} />
                  )}
                  {tActions("save")}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
