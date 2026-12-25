"use client";

// [OP-377] Was a placeholder: one card showing "--" after a fake 100 ms
// spinner. It now lists the sub-processors of all vendors with hosting
// country and the transfer assessment the server derives from it (EU/EEA,
// adequacy decision, TIA required), and registers a new one.

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface SubProcessor {
  id: string;
  vendorId: string;
  vendorName: string;
  name: string;
  serviceDescription: string | null;
  hostingCountry: string | null;
  isEu: boolean;
  isAdequateCountry: boolean;
  requiresTia: boolean;
  approvalStatus: string;
}

const APPROVAL_STYLE: Record<string, string> = {
  approved: "bg-green-100 text-green-800 border-green-200",
  pending_review: "bg-yellow-100 text-yellow-800 border-yellow-200",
  rejected: "bg-red-100 text-red-800 border-red-200",
};

export default function Page() {
  return (
    <ModuleGate moduleKey="tprm">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("tprmAdvanced");
  const [vendorId, setVendorId] = useState("");
  const [name, setName] = useState("");
  const [service, setService] = useState("");
  const [country, setCountry] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const list = useQuery<SubProcessor[]>({
    queryKey: ["tprm", "sub-processors"],
    queryFn: async () => {
      const res = await fetch("/api/v1/tprm/sub-processors?limit=100");
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as SubProcessor[];
    },
  });
  const vendors = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["tprm", "vendors-for-sub-processors"],
    queryFn: async () => {
      const res = await fetch("/api/v1/vendors?limit=100");
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
  });

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch(
        `/api/v1/tprm/sub-processors?vendorId=${vendorId}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: name.trim(),
            serviceDescription: service.trim() || undefined,
            hostingCountry: country.trim().toUpperCase() || undefined,
          }),
        },
      );
      if (!res.ok) {
        setMessage(t("subProcessors.createFailed"));
        return;
      }
      setName("");
      setService("");
      setCountry("");
      await list.refetch();
    } finally {
      setSaving(false);
    }
  }

  if (list.isPending) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const rows = list.data ?? [];
  const tiaNeeded = rows.filter((r) => r.requiresTia).length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("subProcessors.title")}</h1>
        <p className="mt-1 text-sm text-gray-500">
          {t("subProcessors.subtitle")}
        </p>
      </div>

      {list.isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("subProcessors.loadFailed")}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("subProcessors.registry")}</CardTitle>
          {rows.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {t("subProcessors.summary", {
                total: rows.length,
                tia: tiaNeeded,
              })}
            </p>
          )}
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("subProcessors.empty")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">
                      {t("subProcessors.vendor")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("subProcessors.name")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("subProcessors.country")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("subProcessors.transfer")}
                    </th>
                    <th className="py-2 font-medium">
                      {t("subProcessors.approvalLabel")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id} className="border-b last:border-0">
                      <td className="py-2 pr-4">
                        <Link
                          href={`/tprm/vendors/${s.vendorId}`}
                          className="underline-offset-2 hover:underline"
                        >
                          {s.vendorName}
                        </Link>
                      </td>
                      <td className="py-2 pr-4">
                        <div>{s.name}</div>
                        {s.serviceDescription && (
                          <div className="text-xs text-muted-foreground">
                            {s.serviceDescription}
                          </div>
                        )}
                      </td>
                      <td className="py-2 pr-4">{s.hostingCountry ?? "—"}</td>
                      <td className="py-2 pr-4">
                        {s.hostingCountry === null ? (
                          <span className="text-xs text-muted-foreground">
                            {t("subProcessors.countryUnknown")}
                          </span>
                        ) : s.requiresTia ? (
                          <Badge
                            variant="outline"
                            className="border-red-200 bg-red-100 text-red-800"
                          >
                            {t("subProcessors.requiresTia")}
                          </Badge>
                        ) : s.isEu ? (
                          <Badge variant="outline">
                            {t("subProcessors.isEu")}
                          </Badge>
                        ) : (
                          <Badge variant="outline">
                            {t("subProcessors.isAdequate")}
                          </Badge>
                        )}
                      </td>
                      <td className="py-2">
                        <Badge
                          variant="outline"
                          className={APPROVAL_STYLE[s.approvalStatus] ?? ""}
                        >
                          {t(`subProcessors.approval.${s.approvalStatus}`)}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("subProcessors.create")}</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={create}
            className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
          >
            <label className="flex flex-col gap-1 text-sm">
              {t("subProcessors.vendor")}
              <select
                className="rounded border px-2 py-1.5"
                value={vendorId}
                onChange={(e) => setVendorId(e.target.value)}
                required
              >
                <option value="">{t("subProcessors.chooseVendor")}</option>
                {(vendors.data ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("subProcessors.name")}
              <input
                className="rounded border px-2 py-1.5"
                maxLength={500}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("subProcessors.service")}
              <input
                className="rounded border px-2 py-1.5"
                maxLength={5000}
                value={service}
                onChange={(e) => setService(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("subProcessors.countryCode")}
              <input
                className="rounded border px-2 py-1.5 uppercase"
                maxLength={2}
                pattern="[A-Za-z]{2}"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
              />
            </label>
            <div className="flex items-center gap-3 lg:col-span-4">
              <Button
                type="submit"
                size="sm"
                disabled={saving || !vendorId || name.trim() === ""}
              >
                {t("subProcessors.create")}
              </Button>
              {message && (
                <span role="status" className="text-sm text-red-700">
                  {message}
                </span>
              )}
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
