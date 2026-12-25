"use client";

// [OP-401] Was a placeholder ("--" after a fake spinner). Internal audit,
// admin and compliance share single records with the external auditors of
// the organisation until a date, revoke shares and read what was viewed; an
// external auditor sees the records shared with them and opens them.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

const TYPES = ["risk", "control", "finding", "document", "evidence"] as const;
type EntityType = (typeof TYPES)[number];

const LIST_URL: Record<EntityType, string> = {
  risk: "/api/v1/risks?limit=100",
  control: "/api/v1/controls?limit=100",
  finding: "/api/v1/findings?limit=100",
  document: "/api/v1/documents?limit=100",
  evidence: "/api/v1/evidence?limit=100",
};

interface Share {
  id: string;
  externalUserName: string | null;
  entityType: EntityType;
  entityId: string;
  entityTitle: string | null;
  expiresAt: string;
  state: "active" | "expired" | "revoked" | "inactive";
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()).data as T;
}

export default function Page() {
  return (
    <ModuleGate moduleKey="audit">
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("auditAdvanced.externalPortal");
  const apiErrorMessage = useApiErrorMessage();
  const locale = useLocale();
  const { data: session } = useSession();
  const orgId = (session?.user?.currentOrgId ??
    session?.user?.roles?.[0]?.orgId) as string | undefined;
  const roles = (session?.user?.roles ?? [])
    .filter((r) => r.orgId === orgId)
    .map((r) => r.role as string);
  const internal = roles.some((r) =>
    ["admin", "auditor", "compliance_officer"].includes(r),
  );

  const [form, setForm] = useState({
    externalUserId: "",
    entityType: "risk" as EntityType,
    entityId: "",
    expiresAt: "",
  });
  const [message, setMessage] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, unknown> | null>(null);

  const shares = useQuery<Share[]>({
    queryKey: ["external-audit", "shares"],
    queryFn: () => getJson("/api/v1/external-audit/shares"),
  });
  const auditors = useQuery<Array<{ userId: string; name: string }>>({
    queryKey: ["external-audit", "auditors"],
    enabled: internal,
    queryFn: () => getJson("/api/v1/external-audit/auditors"),
  });
  const records = useQuery<
    Array<{ id: string; title?: string; fileName?: string }>
  >({
    queryKey: ["external-audit", "records", form.entityType],
    enabled: internal,
    queryFn: () => getJson(LIST_URL[form.entityType]),
  });
  const activity = useQuery<
    Array<{
      id: string;
      externalUserName: string | null;
      entityType: string;
      createdAt: string;
    }>
  >({
    queryKey: ["external-audit", "activity"],
    enabled: internal,
    queryFn: () => getJson("/api/v1/external-audit/activity?limit=50"),
  });

  async function post(url: string, body?: unknown) {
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
    await shares.refetch();
  }

  async function view(s: Share) {
    setMessage(null);
    const res = await fetch(
      `/api/v1/external-audit/shared/${s.entityType}/${s.entityId}`,
    );
    if (!res.ok) {
      setMessage(t("notAvailable"));
      return;
    }
    setOpen((await res.json()).data);
  }

  const ready =
    internal && form.externalUserId && form.entityId && form.expiresAt;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {internal ? t("subtitleInternal") : t("subtitleExternal")}
        </p>
      </div>

      {internal && (
        <Card>
          <CardHeader>
            <CardTitle>{t("shareEntity")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end"
              onSubmit={(e) => {
                e.preventDefault();
                void post("/api/v1/external-audit/shares", {
                  ...form,
                  expiresAt: `${form.expiresAt}T23:59:59Z`,
                });
              }}
            >
              <label className="flex flex-col gap-1 text-sm">
                {t("auditor")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={form.externalUserId}
                  onChange={(e) =>
                    setForm({ ...form, externalUserId: e.target.value })
                  }
                >
                  <option value="">{t("choose")}</option>
                  {(auditors.data ?? []).map((a) => (
                    <option key={a.userId} value={a.userId}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("type")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={form.entityType}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      entityType: e.target.value as EntityType,
                      entityId: "",
                    })
                  }
                >
                  {TYPES.map((ty) => (
                    <option key={ty} value={ty}>
                      {t(`types.${ty}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("record")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={form.entityId}
                  onChange={(e) =>
                    setForm({ ...form, entityId: e.target.value })
                  }
                >
                  <option value="">{t("choose")}</option>
                  {(records.data ?? []).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title ?? r.fileName ?? r.id}
                    </option>
                  ))}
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
                {t("share")}
              </Button>
            </form>
            {(auditors.data ?? []).length === 0 && !auditors.isPending && (
              <p className="mt-2 text-xs text-muted-foreground">
                {t("noAuditors")}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {message && (
        <p role="alert" className="text-sm text-red-700">
          {message}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("shares")}</CardTitle>
        </CardHeader>
        <CardContent>
          {shares.isError ? (
            <p role="alert" className="text-sm text-red-700">
              {t("loadFailed")}
            </p>
          ) : shares.isPending ? (
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          ) : shares.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("empty")}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">{t("record")}</th>
                  <th className="py-2 pr-4 font-medium">{t("type")}</th>
                  {internal && (
                    <th className="py-2 pr-4 font-medium">{t("auditor")}</th>
                  )}
                  <th className="py-2 pr-4 font-medium">{t("expiry")}</th>
                  <th className="py-2 pr-4 font-medium">{t("state")}</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {shares.data.map((s) => (
                  <tr key={s.id} className="border-b last:border-0">
                    <td className="py-2 pr-4">{s.entityTitle ?? "–"}</td>
                    <td className="py-2 pr-4">{t(`types.${s.entityType}`)}</td>
                    {internal && (
                      <td className="py-2 pr-4">{s.externalUserName ?? "–"}</td>
                    )}
                    <td className="py-2 pr-4">
                      {new Date(s.expiresAt).toLocaleDateString(locale)}
                    </td>
                    <td className="py-2 pr-4">{t(`states.${s.state}`)}</td>
                    <td className="py-2">
                      {internal ? (
                        s.state === "active" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              post(
                                `/api/v1/external-audit/shares/${s.id}/revoke`,
                              )
                            }
                          >
                            {t("revoke")}
                          </Button>
                        )
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => view(s)}
                        >
                          {t("open")}
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {open && (
        <Card>
          <CardHeader>
            <CardTitle>{t("details")}</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              {Object.entries(open)
                .filter(([k]) => !["id", "entityType"].includes(k))
                .map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs text-muted-foreground">
                      {t.has(`fields.${k}`) ? t(`fields.${k}`) : k}
                    </dt>
                    <dd>{v === null || v === undefined ? "–" : String(v)}</dd>
                  </div>
                ))}
            </dl>
          </CardContent>
        </Card>
      )}

      {internal && (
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
                      <td className="py-2 pr-4">{a.externalUserName ?? "–"}</td>
                      <td className="py-2 pr-4">
                        {t.has(`types.${a.entityType}`)
                          ? t(`types.${a.entityType}`)
                          : a.entityType}
                      </td>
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
