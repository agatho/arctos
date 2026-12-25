"use client";

// [OP-403] Creates a continuous-audit rule from one of the built-in checks
// (segregation of duties, Three Lines independence, stale control tests).
// The route validates the definition; this form only offers valid choices.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { BUILTIN_AUDIT_CHECKS, USER_ROLES } from "@grc/shared";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";

export function BuiltinRuleForm({ onCreated }: { onCreated: () => void }) {
  const t = useTranslations("auditAdvanced.continuousAudit.builtin");
  const apiErrorMessage = useApiErrorMessage();
  const roles = useTranslations("roles");
  const [check, setCheck] = useState<string>(BUILTIN_AUDIT_CHECKS[0]);
  const [roleA, setRoleA] = useState("");
  const [roleB, setRoleB] = useState("");
  const [days, setDays] = useState("365");
  const [schedule, setSchedule] = useState("weekly");
  const [severity, setSeverity] = useState("high");
  const [message, setMessage] = useState<string | null>(null);

  const ready =
    check !== "segregation_of_duties" || (roleA && roleB && roleA !== roleB);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const condition =
      check === "segregation_of_duties"
        ? { conflicting_roles: [roleA, roleB] }
        : check === "stale_control_tests"
          ? { max_age_days: Number(days) }
          : {};
    const res = await fetch("/api/v1/audit-mgmt/continuous-rules", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: t(`names.${check}`),
        ruleType: "builtin",
        dataSource: { check_type: check },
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
    setRoleA("");
    setRoleB("");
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
          <label className="flex flex-col gap-1 text-sm lg:col-span-2">
            {t("check")}
            <select
              className="rounded border px-2 py-1.5"
              value={check}
              onChange={(e) => setCheck(e.target.value)}
            >
              {BUILTIN_AUDIT_CHECKS.map((c) => (
                <option key={c} value={c}>
                  {t(`names.${c}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("schedule")}
            <select
              className="rounded border px-2 py-1.5"
              value={schedule}
              onChange={(e) => setSchedule(e.target.value)}
            >
              {["daily", "weekly", "monthly"].map((s) => (
                <option key={s} value={s}>
                  {t(`schedules.${s}`)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {t("severity")}
            <select
              className="rounded border px-2 py-1.5"
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
            >
              {["low", "medium", "high", "critical"].map((s) => (
                <option key={s} value={s}>
                  {t(`severities.${s}`)}
                </option>
              ))}
            </select>
          </label>
          {check === "segregation_of_duties" &&
            (
              [
                [roleA, setRoleA, "roleA"],
                [roleB, setRoleB, "roleB"],
              ] as const
            ).map(([value, set, key]) => (
              <label key={key} className="flex flex-col gap-1 text-sm">
                {t(key)}
                <select
                  className="rounded border px-2 py-1.5"
                  value={value}
                  onChange={(e) => set(e.target.value)}
                >
                  <option value="">{t("choose")}</option>
                  {USER_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {roles(r)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          {check === "stale_control_tests" && (
            <label className="flex flex-col gap-1 text-sm">
              {t("maxAgeDays")}
              <input
                type="number"
                min={1}
                max={3650}
                className="rounded border px-2 py-1.5"
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </label>
          )}
          <p className="text-xs text-muted-foreground sm:col-span-2 lg:col-span-4">
            {t(`hints.${check}`)}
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
