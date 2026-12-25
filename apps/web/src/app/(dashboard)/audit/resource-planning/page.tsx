"use client";

// [OP-375] Was a placeholder: one card showing "--" after a fake 100 ms
// spinner. The page now shows, per auditor and year, the hours planned on
// audits against the available capacity and the hours logged, with the
// allocations behind them, and lets an auditor log hours on an audit they
// are allocated to (POST /api/v1/audit-mgmt/time-entries).
// [OP-354] An admin edits an auditor profile here (seniority, team,
// capacity, hourly rate, skills, notes; PATCH .../auditor-profiles/:id).

import { useState } from "react";
import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useDateFormat } from "@/lib/format-date";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";
import { useOrgRoles } from "@/lib/use-org-roles";

const SENIORITIES = ["staff", "senior", "manager", "director", "cae"] as const;

interface AuditorProfileDetail {
  id: string;
  seniority: string;
  team: string | null;
  availableHoursYear: number;
  hourlyRate?: string | null;
  skills: string[] | null;
  notes: string | null;
}

interface Allocation {
  id: string;
  auditId: string;
  auditTitle: string;
  auditStatus: string;
  role: string;
  plannedHours: number;
  actualHours: number;
  startDate: string | null;
  endDate: string | null;
  unscheduled: boolean;
}

interface AuditorCapacity {
  auditorId: string;
  userId: string;
  name: string;
  seniority: string;
  team: string | null;
  availableHours: number;
  plannedHours: number;
  loggedHours: number;
  utilisation: number | null;
  allocations: Allocation[];
}

function utilisationStyle(u: number | null): string {
  if (u === null) return "bg-gray-300";
  if (u > 100) return "bg-red-500";
  if (u >= 80) return "bg-yellow-500";
  return "bg-green-500";
}

export default function Page() {
  return (
    <ModuleGate moduleKey="audit">
      <ModuleTabNav />
      <PageInner />
    </ModuleGate>
  );
}

function PageInner() {
  const t = useTranslations("auditAdvanced");
  const { formatDate, formatNumber } = useDateFormat();
  const { data: session } = useSession();
  const me = useOrgRoles();
  const isAdmin = me.roles.includes("admin");
  const [editing, setEditing] = useState<string | null>(null);
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [auditId, setAuditId] = useState("");
  const [workDate, setWorkDate] = useState("");
  const [hours, setHours] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const { data, isPending, isError, refetch } = useQuery<AuditorCapacity[]>({
    queryKey: ["audit", "resource-planning", year],
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/audit-mgmt/resource-planning?year=${year}`,
      );
      if (!res.ok) throw new Error(String(res.status));
      const json = await res.json();
      return (json.data ?? []) as AuditorCapacity[];
    },
  });

  const rows = data ?? [];
  const mine = rows.find((r) => r.userId === session?.user?.id);

  async function logTime(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/v1/audit-mgmt/time-entries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          auditId,
          workDate,
          hours: Number(hours),
          description: description.trim() || undefined,
        }),
      });
      if (!res.ok) {
        setMessage(t("resourcePlanning.logFailed"));
        return;
      }
      setHours("");
      setDescription("");
      setMessage(t("resourcePlanning.logged"));
      await refetch();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{t("resourcePlanning.title")}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {t("resourcePlanning.subtitle")}
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm">
          {t("resourcePlanning.year")}
          <select
            className="rounded border px-2 py-1.5"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {[thisYear + 1, thisYear, thisYear - 1, thisYear - 2].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </div>

      {isError && (
        <p role="alert" className="text-sm text-red-700">
          {t("resourcePlanning.loadFailed")}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t("resourcePlanning.capacity")}</CardTitle>
        </CardHeader>
        <CardContent>
          {isPending ? (
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          ) : rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("resourcePlanning.empty")}
            </p>
          ) : (
            <div className="space-y-6">
              {rows.map((r) => (
                <div key={r.auditorId} className="space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div>
                      <span className="font-medium">{r.name}</span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        {t(`resourcePlanning.seniority.${r.seniority}`)}
                        {r.team ? ` · ${r.team}` : ""}
                      </span>
                    </div>
                    <div className="flex items-center gap-3 text-sm tabular-nums">
                      {isAdmin && editing !== r.auditorId && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setEditing(r.auditorId)}
                        >
                          {t("resourcePlanning.editProfile")}
                        </Button>
                      )}
                      {t("resourcePlanning.plannedOfAvailable", {
                        planned: formatNumber(r.plannedHours),
                        available: formatNumber(r.availableHours),
                      })}
                      {" · "}
                      {t("resourcePlanning.loggedHours", {
                        hours: formatNumber(r.loggedHours),
                      })}
                    </div>
                  </div>
                  {editing === r.auditorId && (
                    <ProfileEditor
                      auditorId={r.auditorId}
                      onClose={() => setEditing(null)}
                      onSaved={async () => {
                        setEditing(null);
                        await refetch();
                      }}
                    />
                  )}
                  <div
                    className="h-2 w-full overflow-hidden rounded bg-gray-100"
                    role="meter"
                    aria-label={t("resourcePlanning.utilization")}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={r.utilisation ?? 0}
                  >
                    <div
                      className={`h-full ${utilisationStyle(r.utilisation)}`}
                      style={{ width: `${Math.min(r.utilisation ?? 0, 100)}%` }}
                    />
                  </div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>
                      {t("resourcePlanning.utilization")}:{" "}
                      {r.utilisation === null ? "—" : `${r.utilisation} %`}
                    </span>
                    {r.utilisation !== null && r.utilisation > 100 && (
                      <Badge
                        variant="outline"
                        className="border-red-200 bg-red-100 text-red-800"
                      >
                        {t("resourcePlanning.overAllocated")}
                      </Badge>
                    )}
                  </div>
                  {r.allocations.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {t("resourcePlanning.noAllocations")}
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b text-left text-muted-foreground">
                            <th className="py-1 pr-4 font-medium">
                              {t("resourcePlanning.audit")}
                            </th>
                            <th className="py-1 pr-4 font-medium">
                              {t("resourcePlanning.roleLabel")}
                            </th>
                            <th className="py-1 pr-4 font-medium">
                              {t("resourcePlanning.period")}
                            </th>
                            <th className="py-1 pr-4 text-right font-medium">
                              {t("resourcePlanning.plannedHours")}
                            </th>
                            <th className="py-1 text-right font-medium">
                              {t("resourcePlanning.actualHours")}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {r.allocations.map((a) => (
                            <tr key={a.id} className="border-b last:border-0">
                              <td className="py-1 pr-4">{a.auditTitle}</td>
                              <td className="py-1 pr-4">
                                {t(`resourcePlanning.role.${a.role}`)}
                              </td>
                              <td className="py-1 pr-4 text-xs text-muted-foreground">
                                {a.unscheduled
                                  ? t("resourcePlanning.unscheduled")
                                  : `${formatDate(a.startDate)} – ${formatDate(a.endDate)}`}
                              </td>
                              <td className="py-1 pr-4 text-right tabular-nums">
                                {formatNumber(a.plannedHours)}
                              </td>
                              <td
                                className={`py-1 text-right tabular-nums ${a.actualHours > a.plannedHours ? "text-red-700" : ""}`}
                              >
                                {formatNumber(a.actualHours)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {mine && mine.allocations.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>{t("resourcePlanning.timeEntry")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={logTime}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
            >
              <label className="flex flex-col gap-1 text-sm">
                {t("resourcePlanning.audit")}
                <select
                  className="rounded border px-2 py-1.5"
                  value={auditId}
                  onChange={(e) => setAuditId(e.target.value)}
                  required
                >
                  <option value="">{t("resourcePlanning.chooseAudit")}</option>
                  {mine.allocations.map((a) => (
                    <option key={a.id} value={a.auditId}>
                      {a.auditTitle}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("resourcePlanning.workDate")}
                <input
                  type="date"
                  className="rounded border px-2 py-1.5"
                  value={workDate}
                  onChange={(e) => setWorkDate(e.target.value)}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("resourcePlanning.hours")}
                <input
                  type="number"
                  min={0.25}
                  max={24}
                  step={0.25}
                  className="rounded border px-2 py-1.5"
                  value={hours}
                  onChange={(e) => setHours(e.target.value)}
                  required
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                {t("resourcePlanning.activity")}
                <input
                  type="text"
                  maxLength={1000}
                  className="rounded border px-2 py-1.5"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
              <div className="flex items-center gap-3 lg:col-span-4">
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    saving || auditId === "" || workDate === "" || hours === ""
                  }
                >
                  {t("resourcePlanning.logTime")}
                </Button>
                {message && (
                  <span role="status" className="text-sm text-muted-foreground">
                    {message}
                  </span>
                )}
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ProfileEditor({
  auditorId,
  onClose,
  onSaved,
}: {
  auditorId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("auditAdvanced");
  const q = useQuery<AuditorProfileDetail>({
    queryKey: ["audit", "auditor-profile", auditorId],
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/audit-mgmt/auditor-profiles/${auditorId}`,
      );
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as AuditorProfileDetail;
    },
  });

  if (q.isPending) {
    return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;
  }
  if (q.isError || !q.data) {
    return (
      <p role="alert" className="text-sm text-red-700">
        {t("resourcePlanning.profileLoadFailed")}
      </p>
    );
  }
  return <ProfileForm profile={q.data} onClose={onClose} onSaved={onSaved} />;
}

function ProfileForm({
  profile,
  onClose,
  onSaved,
}: {
  profile: AuditorProfileDetail;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useTranslations("auditAdvanced");
  const apiErrorMessage = useApiErrorMessage();
  const [seniority, setSeniority] = useState(profile.seniority);
  const [team, setTeam] = useState(profile.team ?? "");
  const [hoursYear, setHoursYear] = useState(
    String(profile.availableHoursYear),
  );
  const [rate, setRate] = useState(profile.hourlyRate ?? "");
  const [skills, setSkills] = useState((profile.skills ?? []).join(", "));
  const [notes, setNotes] = useState(profile.notes ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  // The hourly rate is only sent to admins and CAEs; without it, leave it.
  const rateVisible = profile.hourlyRate !== undefined;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    const url = `/api/v1/audit-mgmt/auditor-profiles/${profile.id}`;
    try {
      const res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seniority,
          team: team.trim() || null,
          availableHoursYear: Number(hoursYear),
          ...(rateVisible
            ? { hourlyRate: rate === "" ? null : Number(rate) }
            : {}),
          skills: skills
            .split(",")
            .map((x) => x.trim())
            .filter(Boolean),
          notes: notes.trim() || null,
        }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setMessage(
          apiErrorMessage(
            apiErrorFromBody(res.status, json, url),
            t("resourcePlanning.profileSaveFailed"),
          ),
        );
        return;
      }
      await onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      onSubmit={save}
      className="grid gap-3 rounded border p-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      <label className="flex flex-col gap-1 text-sm">
        {t("resourcePlanning.seniorityLabel")}
        <select
          className="rounded border px-2 py-1.5"
          value={seniority}
          onChange={(e) => setSeniority(e.target.value)}
        >
          {SENIORITIES.map((s) => (
            <option key={s} value={s}>
              {t(`resourcePlanning.seniority.${s}`)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("resourcePlanning.team")}
        <input
          className="rounded border px-2 py-1.5"
          maxLength={100}
          value={team}
          onChange={(e) => setTeam(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {t("resourcePlanning.availableHours")}
        <input
          type="number"
          min={0}
          max={2500}
          step={1}
          className="rounded border px-2 py-1.5"
          value={hoursYear}
          onChange={(e) => setHoursYear(e.target.value)}
          required
        />
      </label>
      {rateVisible && (
        <label className="flex flex-col gap-1 text-sm">
          {t("resourcePlanning.hourlyRate")}
          <input
            type="number"
            min={0}
            max={1000}
            step={0.01}
            className="rounded border px-2 py-1.5"
            value={rate}
            onChange={(e) => setRate(e.target.value)}
          />
        </label>
      )}
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        {t("resourcePlanning.skillsHint")}
        <input
          className="rounded border px-2 py-1.5"
          value={skills}
          onChange={(e) => setSkills(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm sm:col-span-2">
        {t("resourcePlanning.notes")}
        <textarea
          rows={2}
          maxLength={5000}
          className="rounded border px-2 py-1.5"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
      </label>
      <div className="flex items-center gap-3 sm:col-span-2 lg:col-span-4">
        <Button type="submit" size="sm" disabled={saving || hoursYear === ""}>
          {t("resourcePlanning.saveProfile")}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          {t("resourcePlanning.cancel")}
        </Button>
        {message && (
          <span role="status" className="text-sm text-red-700">
            {message}
          </span>
        )}
      </div>
    </form>
  );
}
