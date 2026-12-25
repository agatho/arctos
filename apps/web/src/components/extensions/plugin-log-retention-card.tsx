"use client";

// [OP-522] How long this organisation keeps its plugin execution log
// (GET/PUT /api/v1/plugins/log-retention, withAuth("admin") both ways). The
// nightly cron `plugin-execution-log-retention` deletes older rows; the log
// of an uninstalled extension is kept for the same period. Rendered for
// admins only by the extensions overview.

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ErrorRetry } from "@/components/ui/error-retry";
import { apiErrorFromResponse, fetchJson } from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { useDateFormat } from "@/lib/format-date";

const MIN_DAYS = 30;
const MAX_DAYS = 3650;
const RETENTION_URL = "/api/v1/plugins/log-retention";

interface Retention {
  retentionDays: number;
  defaultDays: number;
  isDefault: boolean;
}

export function PluginLogRetentionCard() {
  const t = useTranslations("extensions");
  const apiErrorMessage = useApiErrorMessage();
  const { formatNumber } = useDateFormat();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const query = useQuery({
    queryKey: ["plugins", "log-retention"],
    queryFn: () => fetchJson<{ data: Retention }>(RETENTION_URL),
  });
  const current = query.data?.data;
  const value = draft ?? (current ? String(current.retentionDays) : "");
  const days = Number(value);
  const valid =
    value !== "" &&
    Number.isInteger(days) &&
    days >= MIN_DAYS &&
    days <= MAX_DAYS;

  const save = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch(RETENTION_URL, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ retentionDays: days }),
      });
      if (!res.ok) {
        setError(
          apiErrorMessage(
            await apiErrorFromResponse(res),
            t("logRetention.saveFailed"),
          ),
        );
        return;
      }
      await query.refetch();
      setDraft(null);
      setSaved(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t("logRetention.title")}</CardTitle>
        <CardDescription>{t("logRetention.description")}</CardDescription>
      </CardHeader>
      <CardContent>
        {query.isPending ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : query.error || !current ? (
          <ErrorRetry
            className=""
            message={apiErrorMessage(query.error, t("logRetention.loadFailed"))}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (valid && !saving) void save();
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              {t("logRetention.days")}
              <Input
                type="number"
                min={MIN_DAYS}
                max={MAX_DAYS}
                step={1}
                className="w-32"
                value={value}
                onChange={(e) => {
                  setSaved(false);
                  setDraft(e.target.value);
                }}
              />
            </label>
            <Button type="submit" disabled={saving || !valid}>
              {saving && <Loader2 size={14} className="mr-1 animate-spin" />}
              {t("logRetention.save")}
            </Button>
            <p className="w-full text-xs text-muted-foreground">
              {current.isDefault
                ? t("logRetention.usingDefault", {
                    days: formatNumber(current.defaultDays),
                  })
                : t("logRetention.range", {
                    min: formatNumber(MIN_DAYS),
                    max: formatNumber(MAX_DAYS),
                  })}
            </p>
            {!valid && value !== "" && (
              <p role="alert" className="w-full text-sm text-red-700">
                {t("logRetention.range", {
                  min: formatNumber(MIN_DAYS),
                  max: formatNumber(MAX_DAYS),
                })}
              </p>
            )}
            {error && (
              <p role="alert" className="w-full text-sm text-red-700">
                {error}
              </p>
            )}
            {saved && (
              <p role="status" className="w-full text-sm text-green-800">
                {t("logRetention.saved")}
              </p>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  );
}
