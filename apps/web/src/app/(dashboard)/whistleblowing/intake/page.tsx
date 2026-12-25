"use client";

// [OP-400] Was a placeholder ("--" after a fake spinner). Shows the public
// reporting link of the organisation, records reports received by
// telephone, post or in person (an ombudsperson passes reports on), and
// counts reports per channel.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useWbRole } from "@/components/whistleblowing/use-wb-role";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

const CATEGORIES = [
  "fraud",
  "corruption",
  "discrimination",
  "privacy",
  "environmental",
  "health_safety",
  "other",
] as const;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()).data as T;
}

export default function Page() {
  return (
    <ModuleGate moduleKey="whistleblowing">
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("whistleblowingAdvanced.intake");
  const apiErrorMessage = useApiErrorMessage();
  const { officer } = useWbRole();
  const channels = officer
    ? (["telephone", "postal", "walk_in"] as const)
    : (["ombudsperson"] as const);
  const [form, setForm] = useState({
    channel: "telephone",
    category: "other",
    description: "",
    contactEmail: "",
    language: "de",
  });
  const [result, setResult] = useState<{
    caseNumber: string;
    mailboxToken: string;
  } | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const codes = useQuery<{ codes: Array<{ orgCode: string; name: string }> }>({
    queryKey: ["wb", "intake-codes"],
    queryFn: () => getJson("/api/v1/whistleblowing/intake-codes"),
  });
  const stats = useQuery<
    Array<{ channel: string; total: number; thisYear: number }>
  >({
    queryKey: ["wb", "intake-channels"],
    enabled: officer,
    queryFn: () => getJson("/api/v1/whistleblowing/intake/record"),
  });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setResult(null);
    const res = await fetch("/api/v1/whistleblowing/intake/record", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        channel: officer ? form.channel : "ombudsperson",
        contactEmail: form.contactEmail.trim() || undefined,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage(
        apiErrorMessage(apiErrorFromBody(res.status, json), t("failed")),
      );
      return;
    }
    setResult(json.data);
    setForm((f) => ({ ...f, description: "", contactEmail: "" }));
    await stats.refetch();
  }

  const origin = typeof window === "undefined" ? "" : window.location.origin;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("subtitle")}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("publicLink")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 text-sm">
          {(codes.data?.codes ?? []).length === 0 ? (
            <p className="text-muted-foreground">{t("noCode")}</p>
          ) : (
            (codes.data?.codes ?? []).map((c) => (
              <p key={c.orgCode}>
                {c.name}:{" "}
                <a className="underline" href={`/report/${c.orgCode}`}>
                  {origin}/report/{c.orgCode}
                </a>
              </p>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("recordTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
            {officer && (
              <label className="flex flex-col gap-1 text-sm">
                {t("channelLabel")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={form.channel}
                  onChange={(e) =>
                    setForm({ ...form, channel: e.target.value })
                  }
                >
                  {channels.map((c) => (
                    <option key={c} value={c}>
                      {t(`channel.${c}`)}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex flex-col gap-1 text-sm">
              {t("categoryLabel")}
              <select
                className="rounded border px-2 py-1.5"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(`categories.${c}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm sm:col-span-2">
              {t("descriptionLabel")}
              <textarea
                className="rounded border px-2 py-1.5"
                rows={5}
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("contactLabel")}
              <input
                type="email"
                className="rounded border px-2 py-1.5"
                value={form.contactEmail}
                onChange={(e) =>
                  setForm({ ...form, contactEmail: e.target.value })
                }
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("languageLabel")}
              <select
                className="rounded border px-2 py-1.5"
                value={form.language}
                onChange={(e) => setForm({ ...form, language: e.target.value })}
              >
                <option value="de">{t("languages.de")}</option>
                <option value="en">{t("languages.en")}</option>
              </select>
            </label>
            <div className="sm:col-span-2">
              <Button
                type="submit"
                size="sm"
                disabled={form.description.trim().length < 20}
              >
                {t("record")}
              </Button>
            </div>
          </form>
          {message && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {message}
            </p>
          )}
          {result && (
            <div role="status" className="mt-3 rounded border p-3 text-sm">
              <p>{t("recorded", { caseNumber: result.caseNumber })}</p>
              <p className="mt-1 font-mono break-all">{result.mailboxToken}</p>
              <p className="mt-1 text-muted-foreground">{t("tokenHint")}</p>
            </div>
          )}
        </CardContent>
      </Card>

      {officer && (
        <Card>
          <CardHeader>
            <CardTitle>{t("analytics")}</CardTitle>
          </CardHeader>
          <CardContent>
            {(stats.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noReports")}</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">
                      {t("channelLabel")}
                    </th>
                    <th className="py-2 pr-4 font-medium">{t("thisYear")}</th>
                    <th className="py-2 pr-4 font-medium">{t("total")}</th>
                  </tr>
                </thead>
                <tbody>
                  {(stats.data ?? []).map((s) => (
                    <tr key={s.channel} className="border-b last:border-0">
                      <td className="py-2 pr-4">{t(`channel.${s.channel}`)}</td>
                      <td className="py-2 pr-4">{s.thisYear}</td>
                      <td className="py-2 pr-4">{s.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
