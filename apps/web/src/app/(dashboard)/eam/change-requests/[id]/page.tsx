"use client";

// [OP-520] Architecture change request detail. The list linked here, but the
// page did not exist. [OP-522] The record and its votes come from
// GET /api/v1/eam/change-requests/:id (it took the record from the whole
// list before, and the votes could not be read). The actions mirror the
// routes: submit (draft or deferred, per
// ACR_STATUS_TRANSITIONS), vote (open until approved or rejected; offered
// while the request is in review) and decide (submitted or under review),
// each admitted to `admin` only.

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Loader2 } from "lucide-react";

import { ModuleGate } from "@/components/module/module-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorRetry } from "@/components/ui/error-retry";
import { useHasOrgRole } from "@/hooks/use-has-org-role";
import {
  ApiRequestError,
  apiErrorFromResponse,
  fetchJson,
} from "@/lib/api-client";
import { useApiErrorMessage } from "@/lib/api-error-message";
import { enumLabel, useEnumLabel } from "@/lib/enum-label";
import { useDateFormat } from "@/lib/format-date";
import { ACR_STATUS_TRANSITIONS } from "@grc/shared";
import type { ArchitectureChangeRequest } from "@grc/shared";

interface VoteRecord {
  id: string;
  userId: string;
  voterName: string | null;
  vote: string;
  comment: string | null;
  votedAt: string;
}

type ChangeRequestWithVotes = ArchitectureChangeRequest & {
  votes: VoteRecord[];
};

// Mirrors withAuth("admin") of the submit, vote and decide routes.
const ACTION_ROLES = ["admin"] as const;

const VOTES = ["approve", "reject", "defer", "abstain"] as const;
type Vote = (typeof VOTES)[number];

const DECISIONS = ["approved", "rejected", "deferred"] as const;
type Decision = (typeof DECISIONS)[number];

const VOTING_STATUSES = ["submitted", "under_review"];
const DECIDABLE_STATUSES = ["submitted", "under_review"];

const SELECT_CLASS = "rounded-md border border-gray-300 px-2 py-1.5 text-sm";
const TEXTAREA_CLASS =
  "min-h-20 rounded-md border border-gray-300 px-2 py-1.5 text-sm";

export default function ChangeRequestDetailPage() {
  return (
    <ModuleGate moduleKey="eam">
      <ChangeRequestDetailInner />
    </ModuleGate>
  );
}

function ChangeRequestDetailInner() {
  const t = useTranslations("eam");
  const label = useEnumLabel();
  const apiErrorMessage = useApiErrorMessage();
  const { formatDate, formatDateTime, formatNumber } = useDateFormat();
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const canAct = useHasOrgRole(ACTION_ROLES);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [vote, setVote] = useState<Vote | "">("");
  const [voteComment, setVoteComment] = useState("");
  const [decision, setDecision] = useState<Decision | "">("");
  const [rationale, setRationale] = useState("");
  const [conditions, setConditions] = useState("");

  const {
    data: acr,
    isPending,
    isError,
    refetch,
  } = useQuery<ChangeRequestWithVotes | null>({
    queryKey: ["eam", "change-requests", "detail", id],
    queryFn: async () => {
      try {
        const json = await fetchJson<{ data: ChangeRequestWithVotes }>(
          `/api/v1/eam/change-requests/${id}`,
        );
        return json.data;
      } catch (err) {
        // A request of another organisation or a wrong id: "not found".
        if (err instanceof ApiRequestError && err.status === 404) return null;
        throw err;
      }
    },
  });

  const post = async (
    path: string,
    body: Record<string, unknown> | null,
    failedText: string,
  ): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/v1/eam/change-requests/${id}/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        setError(apiErrorMessage(await apiErrorFromResponse(res), failedText));
        return false;
      }
      await queryClient.invalidateQueries({ queryKey: ["eam"] });
      return true;
    } finally {
      setBusy(false);
    }
  };

  const submit = () =>
    post("submit", null, t("changeRequests.detail.submitFailed"));

  const castVote = async () => {
    if (!vote) return;
    const ok = await post(
      "vote",
      {
        vote,
        ...(voteComment.trim() ? { comment: voteComment.trim() } : {}),
      },
      t("changeRequests.detail.voteFailed"),
    );
    if (ok) {
      setVote("");
      setVoteComment("");
      setNotice(t("changeRequests.detail.voteRecorded"));
    }
  };

  const decide = async () => {
    if (!decision || !rationale.trim()) return;
    const ok = await post(
      "decide",
      {
        status: decision,
        rationale: rationale.trim(),
        ...(conditions.trim() ? { conditions: conditions.trim() } : {}),
      },
      t("changeRequests.detail.decideFailed"),
    );
    if (ok) {
      setDecision("");
      setRationale("");
      setConditions("");
    }
  };

  if (isPending) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (isError) {
    return (
      <ErrorRetry
        title={t("changeRequests.detail.loadFailed")}
        onRetry={() => void refetch()}
      />
    );
  }

  const backLink = (
    <Link
      href="/eam/change-requests"
      className="inline-flex items-center text-sm text-muted-foreground hover:underline"
    >
      <ArrowLeft className="mr-1 h-4 w-4" aria-hidden="true" />
      {t("changeRequests.detail.back")}
    </Link>
  );

  if (!acr) {
    return (
      <div className="space-y-4 p-6">
        {backLink}
        <p className="text-muted-foreground">
          {t("changeRequests.detail.notFound")}
        </p>
      </div>
    );
  }

  const canSubmit = (ACR_STATUS_TRANSITIONS[acr.status] ?? []).includes(
    "submitted",
  );
  const canVote = VOTING_STATUSES.includes(acr.status);
  const canDecide = DECIDABLE_STATUSES.includes(acr.status);
  const cost =
    acr.costEstimate === undefined || acr.costEstimate === null
      ? null
      : Number(acr.costEstimate);

  const field = (name: string, value: string | null | undefined) => (
    <div>
      <dt className="text-xs text-muted-foreground">{name}</dt>
      <dd className="text-sm">{value || "—"}</dd>
    </div>
  );

  return (
    <div className="space-y-6 p-6">
      <div>
        {backLink}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold">{acr.title}</h1>
          <Badge variant="outline">{label("status", acr.status)}</Badge>
          <Badge variant="outline">
            {label("riskLevel", acr.riskAssessment)}
          </Badge>
        </div>
      </div>

      <Card>
        <CardContent className="space-y-4 pt-6">
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {field(
              t("changeRequests.detail.changeType"),
              enumLabel(t, "values.changeType", acr.changeType),
            )}
            {field(
              t("changeRequests.detail.affectedElements"),
              formatNumber(acr.affectedElementIds?.length ?? 0),
            )}
            {field(
              t("changeRequests.detail.costEstimate"),
              cost === null || Number.isNaN(cost) ? null : formatNumber(cost),
            )}
            {field(
              t("changeRequests.detail.deadline"),
              acr.implementationDeadline
                ? formatDate(acr.implementationDeadline)
                : null,
            )}
            {field(
              t("changeRequests.detail.submittedAt"),
              acr.submittedAt ? formatDateTime(acr.submittedAt) : null,
            )}
            {field(
              t("changeRequests.detail.reviewedAt"),
              acr.reviewedAt ? formatDateTime(acr.reviewedAt) : null,
            )}
          </dl>
          <dl className="space-y-4">
            {field(t("changeRequests.detail.description"), acr.description)}
            {field(t("changeRequests.detail.justification"), acr.justification)}
            {acr.decisionRationale &&
              field(
                t("changeRequests.detail.decisionRationale"),
                acr.decisionRationale,
              )}
            {acr.conditions &&
              field(t("changeRequests.detail.conditions"), acr.conditions)}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            {t("changeRequests.detail.votesTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {acr.votes.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {t("changeRequests.detail.noVotes")}
            </p>
          ) : (
            <ul className="divide-y">
              {acr.votes.map((v) => (
                <li key={v.id} className="space-y-1 py-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">
                      {v.voterName ?? t("changeRequests.detail.unknownVoter")}
                    </span>
                    <Badge variant="outline">
                      {enumLabel(t, "changeRequests.detail.voteValues", v.vote)}
                    </Badge>
                    <span className="text-muted-foreground">
                      {formatDateTime(v.votedAt)}
                    </span>
                  </div>
                  {v.comment && <p>{v.comment}</p>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm text-green-800">
          {notice}
        </p>
      )}

      {canAct && (canSubmit || canVote || canDecide) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {canSubmit && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {t("changeRequests.submit")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  {t("changeRequests.detail.submitHint")}
                </p>
                <Button onClick={() => void submit()} disabled={busy}>
                  {t("changeRequests.submit")}
                </Button>
              </CardContent>
            </Card>
          )}

          {canVote && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {t("changeRequests.vote")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <label className="flex flex-col gap-1 text-sm">
                  {t("changeRequests.detail.voteLabel")}
                  <select
                    className={SELECT_CLASS}
                    value={vote}
                    onChange={(e) => setVote(e.target.value as Vote | "")}
                  >
                    <option value="">
                      {t("changeRequests.detail.choose")}
                    </option>
                    {VOTES.map((v) => (
                      <option key={v} value={v}>
                        {t(`changeRequests.detail.voteValues.${v}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  {t("changeRequests.detail.voteComment")}
                  <textarea
                    className={TEXTAREA_CLASS}
                    value={voteComment}
                    maxLength={5000}
                    onChange={(e) => setVoteComment(e.target.value)}
                  />
                </label>
                <Button
                  onClick={() => void castVote()}
                  disabled={busy || !vote}
                >
                  {t("changeRequests.detail.castVote")}
                </Button>
              </CardContent>
            </Card>
          )}

          {canDecide && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {t("changeRequests.detail.decisionTitle")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <label className="flex flex-col gap-1 text-sm">
                  {t("changeRequests.detail.decisionLabel")}
                  <select
                    className={SELECT_CLASS}
                    value={decision}
                    onChange={(e) =>
                      setDecision(e.target.value as Decision | "")
                    }
                  >
                    <option value="">
                      {t("changeRequests.detail.choose")}
                    </option>
                    {DECISIONS.map((d) => (
                      <option key={d} value={d}>
                        {t(`changeRequests.detail.decisionValues.${d}`)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  {t("changeRequests.detail.rationale")}
                  <textarea
                    className={TEXTAREA_CLASS}
                    value={rationale}
                    required
                    maxLength={5000}
                    onChange={(e) => setRationale(e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  {t("changeRequests.detail.conditionsInput")}
                  <textarea
                    className={TEXTAREA_CLASS}
                    value={conditions}
                    maxLength={5000}
                    onChange={(e) => setConditions(e.target.value)}
                  />
                </label>
                <Button
                  onClick={() => void decide()}
                  disabled={busy || !decision || !rationale.trim()}
                >
                  {t("changeRequests.detail.recordDecision")}
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
