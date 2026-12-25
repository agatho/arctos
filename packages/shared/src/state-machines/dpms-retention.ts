// DPMS retention execution helpers (GDPR Art. 5(1)(e))
//
// Retention logic for the worker job that checks daily which records are
// due for deletion.

export interface RetentionScheduleRule {
  id: string;
  entityType: string;
  retentionPeriodDays: number;
  basis: "legal_obligation" | "contract" | "consent" | "legitimate_interest";
  legalReference: string | null;
  triggerEvent:
    "contract_end" | "consent_withdrawal" | "last_interaction" | "fixed_date";
  deletionStrategy: "hard_delete" | "anonymize" | "pseudonymize" | "archive";
}

export interface RetentionExecutionContext {
  schedule: RetentionScheduleRule;
  recordId: string;
  /** Time of the trigger event (e.g. the contract_end date) */
  triggerEventAt: Date;
  /** Now, for comparison */
  now?: Date;
  /** Active litigation holds or other exceptions */
  activeExceptions?: Array<{
    id: string;
    reason: string;
    validUntil: Date | null;
  }>;
}

export interface RetentionDecision {
  shouldDelete: boolean;
  reason: string;
  daysOverdue: number;
  blockedByException?: {
    id: string;
    reason: string;
  };
}

export function decideRetention(
  ctx: RetentionExecutionContext,
): RetentionDecision {
  const now = ctx.now ?? new Date();
  const DAY_MS = 24 * 60 * 60 * 1000;
  const dueAt = new Date(
    ctx.triggerEventAt.getTime() + ctx.schedule.retentionPeriodDays * DAY_MS,
  );
  const daysOverdue = Math.floor((now.getTime() - dueAt.getTime()) / DAY_MS);

  // Exception check
  const activeEx = (ctx.activeExceptions ?? []).find(
    (e) => !e.validUntil || e.validUntil.getTime() > now.getTime(),
  );
  if (activeEx) {
    return {
      shouldDelete: false,
      reason: `Blocked by exception: ${activeEx.reason}`,
      daysOverdue,
      blockedByException: { id: activeEx.id, reason: activeEx.reason },
    };
  }

  if (daysOverdue < 0) {
    return {
      shouldDelete: false,
      reason: `Retention period not yet reached (${Math.abs(daysOverdue)} days remaining).`,
      daysOverdue,
    };
  }

  return {
    shouldDelete: true,
    reason: `Retention period expired ${daysOverdue} days ago. Strategy: ${ctx.schedule.deletionStrategy}.`,
    daysOverdue,
  };
}

// ─── Consent widget helpers (Art. 7) ───────────────────────────

export interface ConsentTypeMeta {
  name: string;
  requiredForService: boolean;
  granularity: "single" | "bundled" | "per_purpose";
  defaultDurationDays: number;
  canBeWithdrawnEasily: boolean;
}

export interface ConsentValidationResult {
  valid: boolean;
  issues: string[];
}

/**
 * Validates a consent type against Art. 7 + EDPB guidelines.
 * In particular the Art. 7(4) prohibition of tying.
 */
export function validateConsentType(
  meta: ConsentTypeMeta,
): ConsentValidationResult {
  const issues: string[] = [];

  if (meta.requiredForService && meta.granularity === "bundled") {
    issues.push(
      "Art. 7(4) prohibition of tying: required_for_service + bundled most likely creates unlawful tying. Split it into separate consents.",
    );
  }

  if (!meta.canBeWithdrawnEasily) {
    issues.push(
      "Art. 7(3): withdrawing consent must be as easy as giving it. canBeWithdrawnEasily=false is a compliance risk.",
    );
  }

  if (meta.defaultDurationDays > 730) {
    issues.push(
      "A consent duration > 2 years is unusually long. Re-consent recommended.",
    );
  }

  return { valid: issues.length === 0, issues };
}

export function isConsentStillValid(
  consent: {
    grantedAt: Date;
    withdrawnAt: Date | null;
    expiresAt: Date | null;
  },
  now: Date = new Date(),
): boolean {
  if (consent.withdrawnAt && consent.withdrawnAt.getTime() <= now.getTime())
    return false;
  if (consent.expiresAt && consent.expiresAt.getTime() <= now.getTime())
    return false;
  return true;
}
