"use client";

// [OP-357] Share links of a BI report, managed where the report is edited.
//
// The routes existed (GET/POST /api/v1/bi-reports/shares, PATCH
// /shares/:id) but no page used them, so a link could only be made through
// the API. This panel lists the report's links with their address to copy,
// and lets the roles the routes admit (admin, risk_manager) create one with
// an optional expiry date and password, set or remove the password, and
// deactivate or reactivate a link. Passwords are hashed by the routes; the
// panel never sees one back, only whether a link has one.

import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Check, Copy, Link2, Loader2, Lock, LockOpen } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import { useNow } from "@/hooks/use-now";
import { formatDate } from "@/lib/format-date";

interface ShareLink {
  id: string;
  shareUrl: string;
  hasPassword: boolean;
  isActive: boolean;
  expiresAt: string | null;
  viewCount: number;
}

const MANAGE_ROLES = ["admin", "risk_manager"] as const;

async function send(
  url: string,
  method: "POST" | "PATCH",
  body: Record<string, unknown>,
): Promise<void> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

export function ShareLinksPanel({ reportId }: { reportId: string }) {
  const t = useTranslations("biReporting.shareLinks");
  const locale = useLocale();
  const now = useNow();
  const canManage = useHasOrgRole(MANAGE_ROLES);
  const queryClient = useQueryClient();
  const queryKey = ["bi-reports", "shares", reportId];

  const [expiresOn, setExpiresOn] = useState("");
  const [password, setPassword] = useState("");
  const [passwordFor, setPasswordFor] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  const { data: links = [], isPending } = useQuery<ShareLink[]>({
    queryKey,
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/bi-reports/shares?reportId=${encodeURIComponent(reportId)}`,
      );
      if (!res.ok) return [];
      const json = await res.json();
      return (json.data ?? []) as ShareLink[];
    },
  });

  const mutation = useMutation({
    mutationFn: (args: {
      url: string;
      method: "POST" | "PATCH";
      body: Record<string, unknown>;
    }) => send(args.url, args.method, args.body),
    onMutate: () => setFailed(false),
    onError: () => setFailed(true),
    onSuccess: () => queryClient.invalidateQueries({ queryKey }),
  });

  function create(e: FormEvent) {
    e.preventDefault();
    const body: Record<string, unknown> = { reportId };
    // The end of the chosen day in the viewer's time zone.
    if (expiresOn)
      body.expiresAt = new Date(`${expiresOn}T23:59:59`).toISOString();
    if (password) body.password = password;
    mutation.mutate(
      { url: "/api/v1/bi-reports/shares", method: "POST", body },
      {
        onSuccess: () => {
          setExpiresOn("");
          setPassword("");
        },
      },
    );
  }

  function patch(id: string, body: Record<string, unknown>) {
    mutation.mutate(
      { url: `/api/v1/bi-reports/shares/${id}`, method: "PATCH", body },
      {
        onSuccess: () => {
          setPasswordFor(null);
          setNewPassword("");
        },
      },
    );
  }

  async function copy(link: ShareLink) {
    try {
      await navigator.clipboard.writeText(link.shareUrl);
      setCopied(link.id);
    } catch {
      setFailed(true);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Link2 className="h-4 w-4" />
          {t("title")}
        </CardTitle>
        <p className="text-sm text-muted-foreground">{t("description")}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {canManage && (
          <form
            onSubmit={create}
            className="space-y-3"
            aria-label={t("create")}
          >
            <div className="space-y-1">
              <Label htmlFor="bi-share-expires">{t("expiresAt")}</Label>
              <Input
                id="bi-share-expires"
                type="date"
                value={expiresOn}
                onChange={(e) => setExpiresOn(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t("expiresHint")}
              </p>
            </div>
            <div className="space-y-1">
              <Label htmlFor="bi-share-password">{t("password")}</Label>
              <Input
                id="bi-share-password"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                {t("passwordHint")}
              </p>
            </div>
            <Button
              type="submit"
              size="sm"
              disabled={
                mutation.isPending ||
                (password.length > 0 && password.length < 6)
              }
            >
              {mutation.isPending && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              {t("create")}
            </Button>
          </form>
        )}

        {failed && (
          <p className="text-sm text-destructive" role="alert">
            {t("failed")}
          </p>
        )}

        {isPending ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : links.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("empty")}</p>
        ) : (
          <ul className="space-y-3">
            {links.map((link) => {
              const expired =
                link.expiresAt !== null &&
                new Date(link.expiresAt).getTime() <= now;
              return (
                <li
                  key={link.id}
                  className="space-y-2 rounded-md border p-3"
                  data-testid="bi-share-link"
                >
                  <div className="flex items-center gap-2">
                    <Input
                      readOnly
                      value={link.shareUrl}
                      aria-label={t("url")}
                      className="h-8 text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => copy(link)}
                      aria-label={t("copy")}
                    >
                      {copied === link.id ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Badge
                      variant={
                        !link.isActive || expired ? "secondary" : "default"
                      }
                    >
                      {!link.isActive
                        ? t("inactive")
                        : expired
                          ? t("expired")
                          : t("active")}
                    </Badge>
                    <span className="flex items-center gap-1">
                      {link.hasPassword ? (
                        <Lock className="h-3 w-3" />
                      ) : (
                        <LockOpen className="h-3 w-3" />
                      )}
                      {link.hasPassword ? t("protected") : t("unprotected")}
                    </span>
                    <span>
                      {link.expiresAt
                        ? t("expiresOn", {
                            date: formatDate(locale, link.expiresAt),
                          })
                        : t("noExpiry")}
                    </span>
                    <span>{t("views", { count: link.viewCount })}</span>
                  </div>
                  {canManage && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={mutation.isPending}
                        onClick={() =>
                          patch(link.id, { isActive: !link.isActive })
                        }
                      >
                        {link.isActive ? t("deactivate") : t("reactivate")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setPasswordFor(
                            passwordFor === link.id ? null : link.id,
                          )
                        }
                      >
                        {t("setPassword")}
                      </Button>
                      {link.hasPassword && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={mutation.isPending}
                          onClick={() => patch(link.id, { password: null })}
                        >
                          {t("clearPassword")}
                        </Button>
                      )}
                    </div>
                  )}
                  {canManage && passwordFor === link.id && (
                    <form
                      className="flex items-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        patch(link.id, { password: newPassword });
                      }}
                    >
                      <div className="flex-1 space-y-1">
                        <Label htmlFor={`bi-share-pw-${link.id}`}>
                          {t("newPassword")}
                        </Label>
                        <Input
                          id={`bi-share-pw-${link.id}`}
                          type="password"
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                        />
                      </div>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={mutation.isPending || newPassword.length < 6}
                      >
                        {t("savePassword")}
                      </Button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
