"use client";

// [OP-408] Attack surface of an asset: its exposure (entry point when
// exposed to the internet or to partners), whether it is a crown jewel, and
// the assets it can reach. These are the inputs of the attack path analysis
// (/isms/attack-paths); until now none of them could be set.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { Loader2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

const EXPOSURES = ["internet", "partner", "internal", "isolated"] as const;

interface Surface {
  exposure: string | null;
  isCrownJewel: boolean;
  outgoing: Array<{ assetId: string; name: string }>;
  incoming: Array<{ assetId: string; name: string }>;
}

async function send(url: string, method: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  // [OP-506] The problem codes, localised by the caller; never the text.
  return {
    ok: res.ok,
    error: res.ok ? null : apiErrorFromBody(res.status, json, url),
  };
}

export function AttackSurfaceCard({ assetId }: { assetId: string }) {
  const t = useTranslations("attackPaths.surface");
  const apiErrorMessage = useApiErrorMessage();
  const [target, setTarget] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const surface = useQuery<Surface>({
    queryKey: ["assets", assetId, "connections"],
    queryFn: async () => {
      const res = await fetch(`/api/v1/assets/${assetId}/connections`);
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as Surface;
    },
  });
  const assets = useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["assets", "options"],
    queryFn: async () => {
      const res = await fetch("/api/v1/assets?limit=100");
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data ?? [];
    },
  });

  async function run(p: Promise<{ ok: boolean; error: unknown }>) {
    const r = await p;
    setMessage(r.ok ? t("saved") : apiErrorMessage(r.error, t("failed")));
    if (r.ok) await surface.refetch();
    return r.ok;
  }

  if (surface.isPending) {
    return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;
  }
  const s = surface.data;
  if (!s) return null;
  const linked = new Set([assetId, ...s.outgoing.map((o) => o.assetId)]);

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
        <p className="text-sm text-gray-500">{t("hint")}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-sm">
            {t("exposure")}
            <select
              className="rounded border px-2 py-1.5"
              value={s.exposure ?? ""}
              onChange={(e) =>
                run(
                  send(`/api/v1/assets/${assetId}/attack-surface`, "PUT", {
                    exposure: e.target.value || null,
                  }),
                )
              }
            >
              <option value="">{t("exposureNone")}</option>
              {EXPOSURES.map((x) => (
                <option key={x} value={x}>
                  {t(`exposures.${x}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={s.isCrownJewel}
              onChange={(e) =>
                run(
                  send(`/api/v1/assets/${assetId}/attack-surface`, "PUT", {
                    isCrownJewel: e.target.checked,
                  }),
                )
              }
            />
            {t("crownJewel")}
          </label>
        </div>

        <div>
          <p className="text-sm font-medium">{t("reaches")}</p>
          {s.outgoing.length === 0 ? (
            <p className="text-sm text-gray-500">{t("noConnections")}</p>
          ) : (
            <ul className="mt-1 space-y-1 text-sm">
              {s.outgoing.map((o) => (
                <li key={o.assetId} className="flex items-center gap-2">
                  <Link
                    className="hover:underline"
                    href={`/assets/${o.assetId}`}
                  >
                    {o.name}
                  </Link>
                  <button
                    type="button"
                    aria-label={t("remove")}
                    className="text-gray-400 hover:text-red-600"
                    onClick={() =>
                      run(
                        send(
                          `/api/v1/assets/${assetId}/connections?targetAssetId=${o.assetId}`,
                          "DELETE",
                        ),
                      )
                    }
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select
              aria-label={t("addConnection")}
              className="rounded border px-2 py-1.5 text-sm"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              <option value="">{t("choose")}</option>
              {(assets.data ?? [])
                .filter((a) => !linked.has(a.id))
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
            <Button
              size="sm"
              disabled={!target}
              onClick={async () => {
                const ok = await run(
                  send(`/api/v1/assets/${assetId}/connections`, "POST", {
                    targetAssetId: target,
                  }),
                );
                if (ok) setTarget("");
              }}
            >
              {t("addConnection")}
            </Button>
          </div>
        </div>

        {s.incoming.length > 0 && (
          <div>
            <p className="text-sm font-medium">{t("reachedFrom")}</p>
            <p className="text-sm">
              {s.incoming.map((i) => i.name).join(", ")}
            </p>
          </div>
        )}
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
