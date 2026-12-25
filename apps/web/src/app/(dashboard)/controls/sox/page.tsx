"use client";

// [OP-407] SOX / ICFR per fiscal year. Replaces the "Coming Soon" stub at
// /financial-reporting/sox and the /sox page, which read an API route that
// never existed and showed zeros. The conclusion is derived from the ICS data
// (controls with a financial statement assertion, walkthroughs, design and
// operating tests, deficiencies) by /api/v1/ics/sox/overview.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { ModuleTabNav } from "@/components/layout/module-tab-nav";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { apiErrorFromBody } from "@/lib/api-client";
import { useDateFormat } from "@/lib/format-date";
import { hasAnyRole, useOrgRoles } from "@/lib/use-org-roles";

const ASSERTIONS = [
  "completeness",
  "accuracy",
  "obligations_and_rights",
  "fraud_prevention",
  "existence",
  "valuation",
  "presentation",
  "safeguarding_of_assets",
] as const;
const CLASSES = [
  "deficiency",
  "significant_deficiency",
  "material_weakness",
] as const;

type Outcome = "effective" | "partially_effective" | "ineffective" | null;
type Conclusion = "effective" | "not_effective" | "incomplete" | "no_scope";

interface Scope {
  status: string;
  currency: string | null;
  materialityThreshold: string | null;
  scopedAccounts: string[] | null;
  scopedLocations: string[] | null;
  scopedAssertions: string[] | null;
  approvedAt: string | null;
}

interface Overview {
  year: number;
  scope: Scope | null;
  summary: {
    conclusion: Conclusion;
    controls: number;
    designEvaluated: number;
    operatingTested: number;
    effective: number;
    notTested: number;
    unclassified: number;
    openDeficiencies: Record<(typeof CLASSES)[number], number>;
    assertions: Array<{
      assertion: string;
      controls: number;
      effective: number;
    }>;
  };
  controls: Array<{
    id: string;
    title: string;
    ownerName: string | null;
    assertions: string[];
    design: Outcome;
    designSource: "walkthrough" | "test" | null;
    operating: Outcome;
    deficiencies: Array<{ id: string; title: string; classification: string }>;
    conclusion: "effective" | "deficient" | "not_tested";
  }>;
}

const BANNER: Record<Conclusion, string> = {
  effective: "border-green-300 bg-green-50 text-green-900",
  not_effective: "border-red-300 bg-red-50 text-red-900",
  incomplete: "border-amber-300 bg-amber-50 text-amber-900",
  no_scope: "border-gray-200 bg-gray-50 text-gray-700",
};

/** Roles the walkthrough routes admit (record and review). */
const WALKTHROUGH_ROLES = ["admin", "control_owner", "auditor"] as const;

interface WalkthroughRow {
  id: string;
  controlId: string;
  performedBy: string | null;
  performedAt: string | null;
  performedByName: string | null;
  controlDesignEffective: boolean | null;
  reviewedAt: string | null;
  reviewedByName: string | null;
}

const CONTROL_TONE: Record<string, string> = {
  effective: "text-green-700",
  deficient: "text-red-700",
  not_tested: "text-gray-500",
};

async function send(url: string, method: string, body: unknown) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  // [OP-506] The problem codes, localised by the caller; never the text.
  return {
    ok: res.ok,
    error: res.ok ? null : apiErrorFromBody(res.status, json, url),
  };
}

export default function Page() {
  return (
    <ModuleGate moduleKey="ics">
      <ModuleTabNav />
      <SoxInner />
    </ModuleGate>
  );
}

function SoxInner() {
  const t = useTranslations("icsAdvanced.soxIcfr");
  const ta = useTranslations("controls.assertions");
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const queryClient = useQueryClient();

  const q = useQuery<Overview>({
    queryKey: ["ics", "sox", "overview", year],
    queryFn: async () => {
      const res = await fetch(`/api/v1/ics/sox/overview?year=${year}`);
      if (!res.ok) throw new Error(String(res.status));
      return (await res.json()).data as Overview;
    },
  });

  const d = q.data;
  const s = d?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{t("title")}</h1>
          <p className="mt-1 text-sm text-gray-500">{t("subtitle")}</p>
        </div>
        <label className="flex flex-col gap-1 text-sm">
          {t("fiscalYear")}
          <select
            className="rounded border px-2 py-1.5"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
          >
            {[0, 1, 2, 3, 4].map((i) => (
              <option key={i} value={thisYear - i}>
                {thisYear - i}
              </option>
            ))}
          </select>
          <span className="text-xs text-gray-400">{t("calendarYear")}</span>
        </label>
      </div>

      {q.isPending || !d || !s ? (
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      ) : (
        <>
          <div className={`rounded border p-4 ${BANNER[s.conclusion]}`}>
            <p className="font-semibold">{t(`conclusion.${s.conclusion}`)}</p>
            <p className="mt-1 text-sm">
              {t(`conclusionHint.${s.conclusion}`, {
                notTested: s.notTested,
                unclassified: s.unclassified,
              })}
            </p>
            <p className="mt-2 text-xs opacity-80">{t("derivedNote")}</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7">
            <Kpi label={t("kpi.controls")} value={s.controls} />
            <Kpi label={t("kpi.designEvaluated")} value={s.designEvaluated} />
            <Kpi label={t("kpi.operatingTested")} value={s.operatingTested} />
            <Kpi label={t("kpi.effective")} value={s.effective} />
            <Kpi
              label={t("kpi.materialWeaknesses")}
              value={s.openDeficiencies.material_weakness}
              alert
            />
            <Kpi
              label={t("kpi.significantDeficiencies")}
              value={s.openDeficiencies.significant_deficiency}
            />
            <Kpi
              label={t("kpi.deficiencies")}
              value={s.openDeficiencies.deficiency}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>{t("assertionCoverage")}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {s.assertions.map((a) => (
                <div
                  key={a.assertion}
                  className={`rounded border px-3 py-2 text-sm ${a.controls === 0 ? "border-red-200 bg-red-50" : ""}`}
                >
                  <p className="font-medium">{ta(a.assertion)}</p>
                  <p className="text-xs text-gray-500">
                    {a.controls === 0
                      ? t("assertionGap")
                      : t("assertionCount", {
                          effective: a.effective,
                          controls: a.controls,
                        })}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t("controls")}</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">
                      {t("col.control")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("col.assertions")}
                    </th>
                    <th className="py-2 pr-4 font-medium">{t("col.design")}</th>
                    <th className="py-2 pr-4 font-medium">
                      {t("col.operating")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("col.deficiencies")}
                    </th>
                    <th className="py-2 pr-4 font-medium">
                      {t("col.conclusion")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.controls.map((c) => (
                    <tr key={c.id} className="border-b align-top last:border-0">
                      <td className="py-2 pr-4">
                        <Link
                          className="hover:underline"
                          href={`/controls/${c.id}`}
                        >
                          {c.title}
                        </Link>
                        {c.ownerName && (
                          <span className="block text-xs text-gray-400">
                            {c.ownerName}
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-4 text-xs">
                        {c.assertions.map((a) => ta(a)).join(", ")}
                      </td>
                      <td className="py-2 pr-4">
                        {t(`outcome.${c.design ?? "none"}`)}
                        {c.designSource && (
                          <span className="block text-xs text-gray-400">
                            {t(`source.${c.designSource}`)}
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-4">
                        {t(`outcome.${c.operating ?? "none"}`)}
                      </td>
                      <td className="py-2 pr-4 text-xs">
                        {c.deficiencies.length === 0
                          ? "–"
                          : c.deficiencies.map((x) => (
                              <span key={x.id} className="block">
                                {CLASSES.includes(
                                  x.classification as (typeof CLASSES)[number],
                                )
                                  ? t(`class.${x.classification}`)
                                  : x.classification}
                                : {x.title}
                              </span>
                            ))}
                      </td>
                      <td
                        className={`py-2 pr-4 font-medium ${CONTROL_TONE[c.conclusion]}`}
                      >
                        {t(`controlConclusion.${c.conclusion}`)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <ScopeCard
            key={`${year}-${d.scope?.status ?? "none"}`}
            year={year}
            scope={d.scope}
            onChange={() => q.refetch()}
          />

          {d.controls.length > 0 && (
            <div className="grid gap-6 lg:grid-cols-2">
              <WalkthroughForm
                year={year}
                controls={d.controls}
                onSaved={() => {
                  void q.refetch();
                  void queryClient.invalidateQueries({
                    queryKey: ["ics", "sox", "walkthroughs", year],
                  });
                }}
              />
              <DeficiencyForm
                controls={d.controls}
                onSaved={() => q.refetch()}
              />
            </div>
          )}

          <WalkthroughList year={year} controls={d.controls} />
        </>
      )}
    </div>
  );
}

// [OP-354] The walkthroughs of the year with who performed and who reviewed
// them; one not yet reviewed can be signed off here by someone other than
// its performer (POST /api/v1/ics/sox/walkthroughs/:id/review).
function WalkthroughList({
  year,
  controls,
}: {
  year: number;
  controls: Overview["controls"];
}) {
  const t = useTranslations("icsAdvanced.soxIcfr");
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate } = useDateFormat();
  const me = useOrgRoles();
  const mayReview = hasAnyRole(me.roles, WALKTHROUGH_ROLES);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const q = useQuery<WalkthroughRow[]>({
    queryKey: ["ics", "sox", "walkthroughs", year],
    queryFn: async () => {
      const res = await fetch(
        `/api/v1/ics/sox/walkthroughs?year=${year}&limit=100`,
      );
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()).data ?? []) as WalkthroughRow[];
    },
  });

  const titles = new Map(controls.map((c) => [c.id, c.title]));
  const rows = q.data ?? [];

  async function review(id: string) {
    setBusy(id);
    setMessage(null);
    try {
      const r = await send(
        `/api/v1/ics/sox/walkthroughs/${id}/review`,
        "POST",
        {},
      );
      setMessage(
        r.ok
          ? t("walkthroughList.reviewed")
          : apiErrorMessage(r.error, t("failed")),
      );
      if (r.ok) await q.refetch();
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("walkthroughList.title", { year })}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {q.isPending ? (
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        ) : q.isError ? (
          <p role="alert" className="text-sm text-red-700">
            {t("walkthroughList.loadFailed")}
          </p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t("walkthroughList.empty")}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th className="py-2 pr-4 font-medium">{t("col.control")}</th>
                  <th className="py-2 pr-4 font-medium">
                    {t("walkthroughList.performed")}
                  </th>
                  <th className="py-2 pr-4 font-medium">{t("col.design")}</th>
                  <th className="py-2 pr-4 font-medium">
                    {t("walkthroughList.review")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((w) => (
                  <tr key={w.id} className="border-b align-top last:border-0">
                    <td className="py-2 pr-4">
                      {titles.get(w.controlId) ?? t("walkthroughList.unknown")}
                    </td>
                    <td className="py-2 pr-4 text-xs">
                      {t("walkthroughList.byOn", {
                        name: w.performedByName ?? t("walkthroughList.unknown"),
                        date: formatDate(w.performedAt),
                      })}
                    </td>
                    <td className="py-2 pr-4">
                      {w.controlDesignEffective === null
                        ? "–"
                        : w.controlDesignEffective
                          ? t("walkthrough.designEffective")
                          : t("walkthrough.designIneffective")}
                    </td>
                    <td className="py-2 pr-4 text-xs">
                      {w.reviewedAt !== null ? (
                        <span className="text-green-700">
                          {t("walkthroughList.reviewedByOn", {
                            name:
                              w.reviewedByName ?? t("walkthroughList.unknown"),
                            date: formatDate(w.reviewedAt),
                          })}
                        </span>
                      ) : w.performedBy === me.userId ? (
                        <span className="text-muted-foreground">
                          {t("walkthroughList.ownWalkthrough")}
                        </span>
                      ) : mayReview ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() => review(w.id)}
                        >
                          {t("walkthroughList.markReviewed")}
                        </Button>
                      ) : (
                        <span className="text-muted-foreground">
                          {t("walkthroughList.notReviewed")}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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

function Kpi({
  label,
  value,
  alert,
}: {
  label: string;
  value: number;
  alert?: boolean;
}) {
  return (
    <div className="rounded border p-3">
      <p className="text-xs text-gray-500">{label}</p>
      <p
        className={`text-2xl font-bold ${alert && value > 0 ? "text-red-700" : ""}`}
      >
        {value}
      </p>
    </div>
  );
}

function ScopeCard({
  year,
  scope,
  onChange,
}: {
  year: number;
  scope: Scope | null;
  onChange: () => void;
}) {
  const t = useTranslations("icsAdvanced.soxIcfr");
  const apiErrorMessage = useApiErrorMessage();
  const ta = useTranslations("controls.assertions");
  const locale = useLocale();
  const approved = scope?.status === "approved";
  const [materiality, setMateriality] = useState(
    scope?.materialityThreshold ?? "",
  );
  const [currency, setCurrency] = useState(scope?.currency ?? "EUR");
  const [accounts, setAccounts] = useState(
    (scope?.scopedAccounts ?? []).join("\n"),
  );
  const [locations, setLocations] = useState(
    (scope?.scopedLocations ?? []).join("\n"),
  );
  const [assertions, setAssertions] = useState<string[]>(
    scope?.scopedAssertions ?? [],
  );
  const [message, setMessage] = useState<string | null>(null);

  const lines = (v: string) =>
    v
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

  async function save() {
    const r = await send("/api/v1/ics/sox/scoping", "PUT", {
      fiscalYear: year,
      currency,
      materialityThreshold: materiality === "" ? null : Number(materiality),
      scopedAccounts: lines(accounts),
      scopedLocations: lines(locations),
      scopedAssertions: assertions,
    });
    setMessage(r.ok ? t("scope.saved") : apiErrorMessage(r.error, t("failed")));
    if (r.ok) onChange();
  }

  async function setStatus(status: "approved" | "draft") {
    const r = await send("/api/v1/ics/sox/scoping/status", "POST", {
      fiscalYear: year,
      status,
    });
    setMessage(
      r.ok
        ? t(status === "approved" ? "scope.approved" : "scope.reopened")
        : apiErrorMessage(r.error, t("failed")),
    );
    if (r.ok) onChange();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          {t("scope.title")} {year} ·{" "}
          {t(`scope.status.${scope?.status ?? "none"}`)}
        </CardTitle>
        {approved && scope?.approvedAt && (
          <p className="text-xs text-gray-500">
            {t("scope.approvedOn", {
              date: new Date(scope.approvedAt).toLocaleDateString(locale),
            })}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-3">
        {approved && (
          <p className="text-sm text-gray-500">{t("scope.frozen")}</p>
        )}
        <fieldset disabled={approved} className="space-y-3">
          <div className="flex flex-wrap gap-3">
            <label className="flex flex-col gap-1 text-sm">
              {t("scope.materiality")}
              <input
                type="number"
                min={0}
                className="rounded border px-2 py-1.5"
                value={materiality}
                onChange={(e) => setMateriality(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("scope.currency")}
              <input
                className="w-20 rounded border px-2 py-1.5 uppercase"
                maxLength={3}
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
              />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              {t("scope.accounts")}
              <textarea
                rows={4}
                className="rounded border px-2 py-1.5"
                value={accounts}
                onChange={(e) => setAccounts(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t("scope.locations")}
              <textarea
                rows={4}
                className="rounded border px-2 py-1.5"
                value={locations}
                onChange={(e) => setLocations(e.target.value)}
              />
            </label>
          </div>
          <div>
            <p className="text-sm">{t("scope.assertions")}</p>
            <div className="mt-1 flex flex-wrap gap-3">
              {ASSERTIONS.map((a) => (
                <label key={a} className="flex items-center gap-1 text-sm">
                  <input
                    type="checkbox"
                    checked={assertions.includes(a)}
                    onChange={() =>
                      setAssertions((s) =>
                        s.includes(a) ? s.filter((x) => x !== a) : [...s, a],
                      )
                    }
                  />
                  {ta(a)}
                </label>
              ))}
            </div>
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-2">
          {!approved && (
            <Button size="sm" onClick={save}>
              {t("scope.save")}
            </Button>
          )}
          {scope && !approved && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setStatus("approved")}
            >
              {t("scope.approve")}
            </Button>
          )}
          {approved && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setStatus("draft")}
            >
              {t("scope.reopen")}
            </Button>
          )}
        </div>
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function WalkthroughForm({
  year,
  controls,
  onSaved,
}: {
  year: number;
  controls: Overview["controls"];
  onSaved: () => void;
}) {
  const t = useTranslations("icsAdvanced.soxIcfr");
  const apiErrorMessage = useApiErrorMessage();
  const [controlId, setControlId] = useState("");
  const [narrative, setNarrative] = useState("");
  const [procedures, setProcedures] = useState("");
  const [evidence, setEvidence] = useState("");
  const [effective, setEffective] = useState(true);
  const [message, setMessage] = useState<string | null>(null);

  async function save() {
    const r = await send("/api/v1/ics/sox/walkthroughs", "POST", {
      controlId,
      fiscalYear: year,
      narrative,
      procedures: procedures || undefined,
      evidenceDescription: evidence || undefined,
      controlDesignEffective: effective,
    });
    setMessage(
      r.ok ? t("walkthrough.saved") : apiErrorMessage(r.error, t("failed")),
    );
    if (r.ok) {
      setNarrative("");
      setProcedures("");
      setEvidence("");
      onSaved();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("walkthrough.title")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <ControlSelect
          label={t("walkthrough.control")}
          choose={t("walkthrough.choose")}
          controls={controls}
          value={controlId}
          onChange={setControlId}
        />
        <TextArea
          label={t("walkthrough.narrative")}
          value={narrative}
          onChange={setNarrative}
        />
        <TextArea
          label={t("walkthrough.procedures")}
          value={procedures}
          onChange={setProcedures}
        />
        <TextArea
          label={t("walkthrough.evidence")}
          value={evidence}
          onChange={setEvidence}
        />
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-1">
            <input
              type="radio"
              checked={effective}
              onChange={() => setEffective(true)}
            />
            {t("walkthrough.designEffective")}
          </label>
          <label className="flex items-center gap-1">
            <input
              type="radio"
              checked={!effective}
              onChange={() => setEffective(false)}
            />
            {t("walkthrough.designIneffective")}
          </label>
        </div>
        <Button
          size="sm"
          disabled={!controlId || !narrative.trim()}
          onClick={save}
        >
          {t("walkthrough.save")}
        </Button>
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function DeficiencyForm({
  controls,
  onSaved,
}: {
  controls: Overview["controls"];
  onSaved: () => void;
}) {
  const t = useTranslations("icsAdvanced.soxIcfr");
  const apiErrorMessage = useApiErrorMessage();
  const [controlId, setControlId] = useState("");
  const [title, setTitle] = useState("");
  const [classification, setClassification] =
    useState<(typeof CLASSES)[number]>("deficiency");
  const [message, setMessage] = useState<string | null>(null);

  async function save() {
    const r = await send("/api/v1/ics/deficiencies", "POST", {
      controlId,
      title,
      classification,
    });
    setMessage(
      r.ok ? t("deficiency.saved") : apiErrorMessage(r.error, t("failed")),
    );
    if (r.ok) {
      setTitle("");
      onSaved();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("deficiency.title")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <ControlSelect
          label={t("deficiency.control")}
          choose={t("walkthrough.choose")}
          controls={controls}
          value={controlId}
          onChange={setControlId}
        />
        <label className="flex flex-col gap-1 text-sm">
          {t("deficiency.summary")}
          <input
            className="rounded border px-2 py-1.5"
            value={title}
            maxLength={500}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t("deficiency.classification")}
          <select
            className="rounded border px-2 py-1.5"
            value={classification}
            onChange={(e) =>
              setClassification(e.target.value as (typeof CLASSES)[number])
            }
          >
            {CLASSES.map((c) => (
              <option key={c} value={c}>
                {t(`class.${c}`)}
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" disabled={!controlId || !title.trim()} onClick={save}>
          {t("deficiency.save")}
        </Button>
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
      </CardContent>
    </Card>
  );
}

function ControlSelect({
  label,
  choose,
  controls,
  value,
  onChange,
}: {
  label: string;
  choose: string;
  controls: Overview["controls"];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <select
        className="rounded border px-2 py-1.5"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{choose}</option>
        {controls.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
      </select>
    </label>
  );
}

function TextArea({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <textarea
        rows={3}
        className="rounded border px-2 py-1.5"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
