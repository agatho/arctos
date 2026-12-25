"use client";

// [OP-399] Was a placeholder ("--" after a fake spinner). The whistleblowing
// officer assigns cases to ombudspersons (read-only or to handle, with an
// expiry), revokes assignments and reads the activity log; an ombudsperson
// sees the assignments they hold.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useWbRole } from "@/components/whistleblowing/use-wb-role";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

interface Assignment {
  id: string;
  caseId: string;
  caseNumber: string;
  ombudspersonName: string | null;
  scope: "read" | "handle";
  expiresAt: string;
  state: "active" | "expired" | "revoked" | "inactive";
}

interface Activity {
  id: string;
  action: string;
  caseNumber: string | null;
  ombudspersonName: string | null;
  createdAt: string;
}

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
  const t = useTranslations("whistleblowingAdvanced.ombudsperson");
  const apiErrorMessage = useApiErrorMessage();
  const locale = useLocale();
  const { officer } = useWbRole();
  const [form, setForm] = useState({
    ombudspersonUserId: "",
    caseId: "",
    scope: "read",
    expiresAt: "",
  });
  const [message, setMessage] = useState<string | null>(null);

  const assignments = useQuery<Assignment[]>({
    queryKey: ["wb", "ombudsperson-assignments"],
    queryFn: () => getJson("/api/v1/whistleblowing/ombudsperson-assignments"),
  });
  const handlers = useQuery<
    Array<{ userId: string; name: string; role: string }>
  >({
    queryKey: ["wb", "handlers"],
    enabled: officer,
    queryFn: () => getJson("/api/v1/whistleblowing/handlers"),
  });
  const cases = useQuery<Array<{ id: string; caseNumber: string }>>({
    queryKey: ["wb", "cases-for-assignment"],
    enabled: officer,
    queryFn: () => getJson("/api/v1/whistleblowing/cases?limit=100"),
  });
  const activity = useQuery<Activity[]>({
    queryKey: ["wb", "ombudsperson-activity"],
    enabled: officer,
    queryFn: () =>
      getJson("/api/v1/whistleblowing/ombudsperson-activity?limit=50"),
  });

  async function send(url: string, body?: unknown) {
    setMessage(null);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setMessage(
        apiErrorMessage(apiErrorFromBody(res.status, json), t("failed")),
      );
      return;
    }
    await Promise.all([assignments.refetch(), activity.refetch()]);
  }

  const date = (v: string) => new Date(v).toLocaleDateString(locale);
  const ombudspersons = (handlers.data ?? []).filter(
    (h) => h.role === "ombudsperson",
  );
  const ready = Boolean(
    form.ombudspersonUserId && form.caseId && form.expiresAt && officer,
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {officer ? t("subtitleOfficer") : t("subtitleOmbudsperson")}
        </p>
      </div>

      {officer && (
        <Card>
          <CardHeader>
            <CardTitle>{t("assignment")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                void send("/api/v1/whistleblowing/ombudsperson-assignments", {
                  ...form,
                  expiresAt: `${form.expiresAt}T23:59:59Z`,
                });
              }}
            >
              <label className="flex flex-col gap-1 text-sm">
                {t("ombudspersonLabel")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={form.ombudspersonUserId}
                  onChange={(e) =>
                    setForm({ ...form, ombudspersonUserId: e.target.value })
                  }
                >
                  <option value="">{t("choose")}</option>
                  {ombudspersons.map((o) => (
                    <option key={o.userId} value={o.userId}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("caseLabel")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={form.caseId}
                  onChange={(e) => setForm({ ...form, caseId: e.target.value })}
                >
                  <option value="">{t("choose")}</option>
                  {(cases.data ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.caseNumber}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("scopeLabel")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={form.scope}
                  onChange={(e) => setForm({ ...form, scope: e.target.value })}
                >
                  <option value="read">{t("scopes.read")}</option>
                  <option value="handle">{t("scopes.handle")}</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("expiry")}
                <input
                  type="date"
                  className="rounded border px-2 py-1.5"
                  value={form.expiresAt}
                  onChange={(e) =>
                    setForm({ ...form, expiresAt: e.target.value })
                  }
                />
              </label>
              <Button type="submit" size="sm" disabled={!ready}>
                {t("assign")}
              </Button>
            </form>
            {message && (
              <p role="alert" className="mt-2 text-sm text-red-700">
                {message}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("assignments")}</CardTitle>
        </CardHeader>
        <CardContent>
          {assignments.isError ? (
            <p role="alert" className="text-sm text-red-700">
              {t("loadFailed")}
            </p>
          ) : assignments.isPending ? (
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          ) : assignments.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">{t("caseLabel")}</th>
                  <th className="py-2 pr-4 font-medium">
                    {t("ombudspersonLabel")}
                  </th>
                  <th className="py-2 pr-4 font-medium">{t("scopeLabel")}</th>
                  <th className="py-2 pr-4 font-medium">{t("expiry")}</th>
                  <th className="py-2 pr-4 font-medium">{t("stateLabel")}</th>
                  {officer && <th className="py-2" />}
                </tr>
              </thead>
              <tbody>
                {assignments.data.map((a) => (
                  <tr key={a.id} className="border-b last:border-0">
                    <td className="py-2 pr-4">{a.caseNumber}</td>
                    <td className="py-2 pr-4">{a.ombudspersonName ?? "–"}</td>
                    <td className="py-2 pr-4">{t(`scopes.${a.scope}`)}</td>
                    <td className="py-2 pr-4">{date(a.expiresAt)}</td>
                    <td className="py-2 pr-4">{t(`states.${a.state}`)}</td>
                    {officer && (
                      <td className="py-2">
                        {a.state === "active" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              send(
                                `/api/v1/whistleblowing/ombudsperson-assignments/${a.id}/revoke`,
                              )
                            }
                          >
                            {t("revoke")}
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {officer && (
        <Card>
          <CardHeader>
            <CardTitle>{t("activityLog")}</CardTitle>
          </CardHeader>
          <CardContent>
            {(activity.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("noActivity")}</p>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {(activity.data ?? []).map((a) => (
                    <tr key={a.id} className="border-b last:border-0">
                      <td className="py-2 pr-4">
                        {new Date(a.createdAt).toLocaleString(locale)}
                      </td>
                      <td className="py-2 pr-4">{a.ombudspersonName ?? "–"}</td>
                      <td className="py-2 pr-4">
                        {t.has(`actions.${a.action}`)
                          ? t(`actions.${a.action}`)
                          : a.action}
                      </td>
                      <td className="py-2 pr-4">{a.caseNumber ?? "–"}</td>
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
