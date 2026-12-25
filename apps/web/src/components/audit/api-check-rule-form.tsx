"use client";

// [OP-426] Creates a continuous-audit rule that calls one public HTTPS
// endpoint and compares the answer with the expected status, an optional
// response-time limit and an optional text in the body. The route validates
// the definition (public https target, no stored headers); the worker runs
// the request through the SSRF guard.

import { useState } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

export function ApiCheckRuleForm({ onCreated }: { onCreated: () => void }) {
  const t = useTranslations("auditAdvanced.continuousAudit.apiCheck");
  const apiErrorMessage = useApiErrorMessage();
  const tb = useTranslations("auditAdvanced.continuousAudit.builtin");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState("200");
  const [maxMs, setMaxMs] = useState("");
  const [contains, setContains] = useState("");
  const [schedule, setSchedule] = useState("daily");
  const [severity, setSeverity] = useState("high");
  const [message, setMessage] = useState<string | null>(null);

  const ready = name.trim() !== "" && url.startsWith("https://");

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const codes = status
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    const condition: Record<string, unknown> = {};
    if (codes.length > 0) condition.expected_status = codes;
    if (maxMs.trim() !== "") condition.max_response_ms = Number(maxMs);
    if (contains !== "") condition.body_contains = contains;
    const res = await fetch("/api/v1/audit-mgmt/continuous-rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim(),
        ruleType: "api_check",
        dataSource: { url: url.trim(), method: "GET" },
        condition,
        schedule,
        severity,
      }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      setMessage(
        apiErrorMessage(apiErrorFromBody(res.status, json), t("failed")),
      );
      return;
    }
    setName("");
    setUrl("");
    setContains("");
    onCreated();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form
          onSubmit={create}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
        >
          <label className="flex flex-col gap-1 text-sm">
            {t("name")}
            <input
              className="rounded border px-2 py-1.5"
              value={name}
              maxLength={500}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm lg:col-span-3">
            {t("url")}
            <input
              type="url"
              className="rounded border px-2 py-1.5"
              placeholder={t("urlPlaceholder")}
              value={url}
              maxLength={2000}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("expectedStatus")}
            <input
              className="rounded border px-2 py-1.5"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("maxResponseMs")}
            <input
              type="number"
              min={1}
              max={60000}
              className="rounded border px-2 py-1.5"
              value={maxMs}
              onChange={(e) => setMaxMs(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm lg:col-span-2">
            {t("bodyContains")}
            <input
              className="rounded border px-2 py-1.5"
              value={contains}
              maxLength={500}
              onChange={(e) => setContains(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {tb("schedule")}
            <select
              className="rounded border px-2 py-1.5"
              value={schedule}
              onChange={(e) => setSchedule(e.target.value)}
            >
              {["daily", "weekly", "monthly"].map((s) => (
                <option key={s} value={s}>
                  {tb(`schedules.${s}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {tb("severity")}
            <select
              className="rounded border px-2 py-1.5"
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
            >
              {["low", "medium", "high", "critical"].map((s) => (
                <option key={s} value={s}>
                  {tb(`severities.${s}`)}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
            {t("hint")}
          </p>
          <div>
            <Button type="submit" size="sm" disabled={!ready}>
              {t("create")}
            </Button>
          </div>
        </form>
        {message && (
          <p role="alert" className="mt-2 text-sm text-red-700">
            {message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
