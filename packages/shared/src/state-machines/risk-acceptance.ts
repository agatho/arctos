// Risk acceptance state machine + governance rules (ISO 27005 clause 10)
//
// An acceptance decision is an append-only governance artefact:
//
//   active ──→ expired   (valid_until elapsed — worker cron
//        │                `risk-acceptance-expiry`)
//        └──→ revoked    (manual revocation with mandatory justification,
//                         PATCH /risks/:id/acceptance/:acceptanceId/revoke)
//
// `expired` and `revoked` are terminal — a renewed acceptance ALWAYS creates
// a new row (POST /risks/:id/acceptance), so that the audit trail records
// every single management decision as its own record.
//
// Additionally here as the single source of truth (route + tests):
//   - Four-eyes principle: the risk owner may not formally accept their own
//     risk (422 in the route).
//   - Authority matrix resolution: which role may accept which score band
//     (table risk_acceptance_authority).

export const RISK_ACCEPTANCE_STATUSES = [
  "active",
  "expired",
  "revoked",
] as const;
export type RiskAcceptanceStatus = (typeof RISK_ACCEPTANCE_STATUSES)[number];

export const RISK_ACCEPTANCE_ALLOWED_TRANSITIONS: Record<
  RiskAcceptanceStatus,
  RiskAcceptanceStatus[]
> = {
  active: ["expired", "revoked"],
  // Terminal — re-acceptance creates a new row instead of reviving this one.
  expired: [],
  revoked: [],
};

export function isRiskAcceptanceStatus(
  value: unknown,
): value is RiskAcceptanceStatus {
  return (
    typeof value === "string" &&
    (RISK_ACCEPTANCE_STATUSES as readonly string[]).includes(value)
  );
}

export interface RiskAcceptanceTransitionResult {
  ok: boolean;
  reason?: string;
}

export function validateRiskAcceptanceTransition(input: {
  from: RiskAcceptanceStatus;
  to: RiskAcceptanceStatus;
}): RiskAcceptanceTransitionResult {
  const { from, to } = input;
  if (from === to) {
    return { ok: true };
  }
  const allowed = RISK_ACCEPTANCE_ALLOWED_TRANSITIONS[from];
  if (!allowed) {
    return { ok: false, reason: `Unknown source status: ${from}` };
  }
  if (!allowed.includes(to)) {
    return {
      ok: false,
      reason: `Transition ${from} → ${to} not allowed. Allowed targets: ${allowed.join(", ") || "(none — terminal state)"}.`,
    };
  }
  return { ok: true };
}

// ─── Four-eyes principle ─────────────────────────────────────────────
//
// The owner of a risk (1st line) may not pronounce the formal acceptance
// themselves — acceptance is an independent 2nd-line/management decision.
// The route responds with 422.

export function validateAcceptanceFourEyes(input: {
  riskOwnerId: string | null | undefined;
  acceptedBy: string;
}): RiskAcceptanceTransitionResult {
  if (input.riskOwnerId && input.riskOwnerId === input.acceptedBy) {
    return {
      ok: false,
      reason:
        "Four-eyes principle: the risk owner cannot formally accept their own risk. An independent role per the acceptance-authority matrix must decide.",
    };
  }
  return { ok: true };
}

// ─── Authority matrix resolution ─────────────────────────────────────
//
// Rule: the first active band row (ASC by maxScore) with
// minScore <= score <= maxScore determines the required role.
// If the score falls into no band (e.g. catastrophic, above the highest
// band), the admin fallback applies. `admin` may always accept (universal
// escape hatch, additionally enforced by the route).

export interface AcceptanceAuthorityBand {
  minScore: number;
  maxScore: number;
  requiredRole: string;
  isActive: boolean;
}

export interface ResolvedAcceptanceAuthority {
  requiredRole: string;
  /** Matched band, or null when the admin fallback applied. */
  band: AcceptanceAuthorityBand | null;
}

export function resolveAcceptanceAuthority(
  bands: AcceptanceAuthorityBand[],
  score: number,
): ResolvedAcceptanceAuthority {
  const covering = bands
    .filter((b) => b.isActive)
    .sort((a, b) => a.maxScore - b.maxScore)
    .find((b) => b.minScore <= score && b.maxScore >= score);
  if (!covering) {
    return { requiredRole: "admin", band: null };
  }
  return { requiredRole: covering.requiredRole, band: covering };
}

/** May a user holding `roles` accept a risk that requires `requiredRole`? */
export function canAcceptWithRoles(
  roles: readonly string[],
  requiredRole: string,
): boolean {
  return roles.includes(requiredRole) || roles.includes("admin");
}

// Score → level snapshot (identical bands to the risk heatmap).
export function riskLevelFromScore(score: number | null | undefined): string {
  if (score === null || score === undefined) return "unknown";
  if (score <= 3) return "low";
  if (score <= 9) return "medium";
  if (score <= 15) return "high";
  return "critical";
}
