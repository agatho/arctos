import { z } from "zod";

// Sprint 43: Audit Advanced — Zod Schemas

// ─── Working Paper Folders ──────────────────────────────────
export const createWpFolderSchema = z.object({
  code: z.string().min(1).max(20),
  title: z.string().min(1).max(500),
  parentFolderId: z.string().guid().optional(),
  sortOrder: z.number().int().min(0).default(0),
});

export const updateWpFolderSchema = createWpFolderSchema.partial();

// ─── Working Papers ─────────────────────────────────────────
export const createWorkingPaperSchema = z.object({
  folderId: z.string().guid(),
  title: z.string().min(1).max(500),
  objective: z.string().max(5000).optional(),
  scope: z.string().max(5000).optional(),
  procedurePerformed: z.string().max(50000).optional(),
  results: z.string().max(50000).optional(),
  conclusion: z.string().max(10000).optional(),
  evidenceDocumentIds: z.array(z.string().guid()).max(50).optional(),
  crossReferenceWpIds: z.array(z.string().guid()).max(20).optional(),
  crossReferenceFindingIds: z.array(z.string().guid()).max(20).optional(),
});

export const updateWorkingPaperSchema = createWorkingPaperSchema.partial();

// ─── WP Workflow Transitions ────────────────────────────────
export const WP_STATUS_TRANSITIONS: Record<string, string[]> = {
  draft: ["in_review"],
  in_review: ["reviewed", "needs_revision"],
  needs_revision: ["in_review"],
  reviewed: ["approved"],
  approved: [],
};

// [Wave 4b, Strand 6 · F-4] `WP_STATUS_TRANSITIONS[current]?.includes(next)`
// was wrong here, and not just narrowly: `?.` protects against `undefined`,
// not against the prototype chain. For `current = "toString"` the access
// returns an inherited FUNCTION — so no `undefined` short-circuit, but a call
// of `.includes` on `Function.prototype.toString`, and therefore
// `TypeError: WP_STATUS_TRANSITIONS[current]?.includes is not a function`.
// The `?? false` branch was unreachable for these keys. Measured on
// 2026-09-03 for `toString`, `constructor`, `valueOf`, `hasOwnProperty` and
// `__proto__`.
//
// `Object.hasOwn` asks exactly what was meant: is this status in THIS table.
// A `!` after the access would have been the same assumption in new notation
// and would only have hidden the defect from the compiler — which is why the
// value is checked rather than asserted.
export function isValidWpTransition(current: string, next: string): boolean {
  if (!Object.hasOwn(WP_STATUS_TRANSITIONS, current)) return false;
  const allowed = WP_STATUS_TRANSITIONS[current];
  return allowed !== undefined && allowed.includes(next);
}

export const wpTransitionSchema = z.object({
  newStatus: z.enum(["in_review", "needs_revision", "reviewed", "approved"]),
  reviewedBy: z.string().guid().optional(),
  approvedBy: z.string().guid().optional(),
});

// ─── Review Notes ───────────────────────────────────────────
export const createReviewNoteSchema = z.object({
  section: z.enum([
    "objective",
    "scope",
    "procedure",
    "results",
    "conclusion",
    "general",
  ]),
  noteText: z.string().min(1).max(5000),
  severity: z.enum(["informational", "requires_action", "blocking"]),
});

export const resolveReviewNoteSchema = z.object({
  status: z.enum(["addressed", "closed"]),
});

export const createReviewNoteReplySchema = z.object({
  replyText: z.string().min(1).max(5000),
});

// ─── Auditor Profiles ───────────────────────────────────────
export const createAuditorProfileSchema = z.object({
  userId: z.string().guid(),
  seniority: z.enum(["staff", "senior", "manager", "director", "cae"]),
  certifications: z
    .array(
      z.object({
        name: z.string().min(1).max(100),
        issuer: z.string().max(200).optional(),
        issuedAt: z.string().date().optional(),
        expiresAt: z.string().date().optional(),
      }),
    )
    .max(20)
    .optional(),
  skills: z.array(z.string().max(50)).max(20).optional(),
  availableHoursYear: z.number().int().min(0).max(2500).default(1600),
  hourlyRate: z.number().min(0).max(1000).optional(),
  team: z.string().max(100).optional(),
});

// [OP-354] Spelled out instead of `createAuditorProfileSchema.partial()`:
// under Zod 4 a `.default()` still fires inside `.partial()`, so a PATCH that
// only changed the team would have reset `availableHoursYear` to 1600.
// `hourlyRate`, `team` and `notes` accept null to clear them; the user of a
// profile is fixed. An empty body is refused rather than treated as a no-op.
const auditorProfileFields = createAuditorProfileSchema.shape;
export const updateAuditorProfileSchema = z
  .object({
    seniority: auditorProfileFields.seniority.optional(),
    certifications: auditorProfileFields.certifications,
    skills: auditorProfileFields.skills,
    availableHoursYear: z.number().int().min(0).max(2500).optional(),
    hourlyRate: z.number().min(0).max(1000).nullable().optional(),
    team: z.string().max(100).nullable().optional(),
    notes: z.string().max(5000).nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });

// ─── Resource Allocation ────────────────────────────────────
export const createResourceAllocationSchema = z.object({
  auditorId: z.string().guid(),
  role: z.enum(["lead", "team_member", "specialist", "observer"]),
  plannedHours: z.number().min(0).max(10000),
  startDate: z.string().date().optional(),
  endDate: z.string().date().optional(),
});

export const updateResourceAllocationSchema =
  createResourceAllocationSchema.partial();

// ─── Time Entries ───────────────────────────────────────────
export const createAuditTimeEntrySchema = z.object({
  auditId: z.string().guid(),
  workDate: z.string().date(),
  hours: z.number().min(0.25).max(24),
  description: z.string().max(1000).optional(),
});

// ─── Continuous Audit Rules ─────────────────────────────────
export const createContinuousAuditRuleSchema = z.object({
  name: z.string().min(1).max(500),
  description: z.string().max(5000).optional(),
  ruleType: z.enum(["builtin", "custom_sql", "api_check"]),
  dataSource: z.record(z.string(), z.unknown()),
  condition: z.record(z.string(), z.unknown()),
  schedule: z.enum(["daily", "weekly", "monthly"]),
  severity: z.enum(["low", "medium", "high", "critical"]),
  riskArea: z.string().max(100).optional(),
});

// [OP-362] isActive is how a rule is switched off; there is no delete, the
// results and exceptions of a rule stay attached to it.
export const updateContinuousAuditRuleSchema = createContinuousAuditRuleSchema
  .partial()
  .extend({ isActive: z.boolean().optional() });

// ─── Exception Management ───────────────────────────────────
export const acknowledgeExceptionSchema = z.object({
  justification: z.string().min(1).max(5000),
});

export const falsePositiveExceptionSchema = z.object({
  justification: z.string().min(1).max(5000),
});

// [OP-362] Allowed lifecycle of a continuous-audit exception. "escalated"
// and "false_positive" are final: an escalated exception lives on as its
// finding, a false positive stays recorded with who approved it.
export const CONTINUOUS_AUDIT_EXCEPTION_TRANSITIONS: Record<string, string[]> =
  {
    new: ["acknowledged", "escalated", "false_positive"],
    acknowledged: ["escalated", "false_positive"],
    escalated: [],
    false_positive: [],
  };

// ─── QA Review ──────────────────────────────────────────────
export const createQaReviewSchema = z.object({
  reviewerId: z.string().guid(),
});

export const updateQaChecklistSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().guid(),
        compliance: z.enum([
          "compliant",
          "partially_compliant",
          "non_compliant",
          "not_applicable",
        ]),
        reviewerComment: z.string().max(2000).optional(),
      }),
    )
    .min(1)
    .max(25),
});

// ─── QA Score Computation ───────────────────────────────────
//
// [Wave 4b, Strand 6 · F-5] Until now the guard read
// `if (applicable.length === 0)` and thus checked whether there are ITEMS —
// not whether there is WEIGHT. That makes a difference as soon as a weight is
// 0 or negative, and `audit_qa_checklist_item.weight` is
// `integer NOT NULL DEFAULT 3` WITHOUT a CHECK constraint
// (`packages/db/src/schema/audit-advanced.ts:388`), so both can be stored.
// Measured on 2026-09-03 against 01d0e4cc:
//
//   [{compliant, 0}]                    → score = NaN        (in JSON: null)
//   [{compliant,-1},{compliant,1}]      → score = NaN
//   [{compliant,-1},{non_compliant,1}]  → score = -Infinity
//   [{compliant, 5},{non_compliant,-1}] → score = 125, rating "green"
//
// The first three are a rating without a number — the caller gets
// `rating: "red"` next to `score: null`. The fourth is the more serious case:
// a negative weight was a lever with which a green QA rating could be
// produced although one item is not compliant. `Number.isNaN` at the caller
// would have caught neither -Infinity nor 125.
//
// Two changes, and both say the same thing: a weight ≤ 0 is not a weight.
//   1. Items without a usable weight drop out of `applicable` — just like
//      `not_applicable`, because in subject-matter terms they say the same.
//      `Number.isFinite` additionally catches NaN and ±Infinity, which can
//      come in via the public signature (`weight: number`).
//   2. The guard asks whether any weight is left at the end (`totalWeight
//      <= 0`), not whether any items are left.
//
// This makes the invariant hold: all `w_i > 0` and all `s_i ∈ {0, 50, 100}`,
// so 0 ≤ Σ(s_i·w_i) ≤ 100·Σw_i = totalWeight, and the quotient provably lies
// in [0, 1] — `score` is always an integer in [0, 100].
//
// ── [Wave 6a · N-3] The lever that remained after the fix for F-5 ──────────
//
// `compliance === null` means "not yet assessed" — for "does not count" the
// column has its own value `not_applicable`. Until now both dropped out of
// `applicable` alike, so an unassessed item was treated like an excluded
// one. Measured on 2026-09-07 on exactly the checklist that the POST route's
// `QA_CHECKLIST_TEMPLATE` creates (15 items, weights 3–5):
//
//   1 of 15 assessed as `compliant`    -> {"score":100,"rating":"green"}
//   15 of 15 assessed as `compliant`   -> {"score":100,"rating":"green"}
//
// A QA rating with exactly one tick set thus reads like a fully completed
// one. That is the same class of defect as the negative weight from F-5: a
// lever with which "green" can be produced without doing the work.
//
// The quotient itself is NOT wrong — 100 % of the assessed items are
// compliant. What is wrong is handing it out without its denominator. The
// result therefore carries `assessed` and `total`; a caller that displays
// `rating` without checking `assessed === total` shows a number that does not
// mean what it appears to mean. Deliberately NOT done: counting unassessed
// items as 0 — that would be a subject-matter decision ("not assessed = not
// compliant"), and it belongs to the owner, not to this function.
export function computeQaScore(
  items: Array<{ compliance: string | null; weight: number }>,
): { score: number; rating: string; assessed: number; total: number } {
  const total = items.length;
  // Assessed means: the reviewer has taken a position — `not_applicable` is
  // one too.
  const assessed = items.filter((i) => i.compliance != null).length;

  const applicable = items.filter(
    (i) =>
      i.compliance !== "not_applicable" &&
      i.compliance !== null &&
      Number.isFinite(i.weight) &&
      i.weight > 0,
  );

  let weightedSum = 0;
  let totalWeight = 0;
  for (const item of applicable) {
    const complianceScore =
      item.compliance === "compliant"
        ? 100
        : item.compliance === "partially_compliant"
          ? 50
          : 0;
    weightedSum += complianceScore * item.weight;
    totalWeight += item.weight * 100;
  }

  // No weight means: there is nothing to rate. That is the same state as an
  // empty list or a pure `not_applicable` list and is answered the same way
  // — 0/red, not NaN/red.
  if (totalWeight <= 0) return { score: 0, rating: "red", assessed, total };

  const score = Math.round((weightedSum / totalWeight) * 100);
  const rating = score >= 80 ? "green" : score >= 60 ? "yellow" : "red";
  return { score, rating, assessed, total };
}

// ─── External Auditor Share ─────────────────────────────────
export const createExternalShareSchema = z.object({
  externalUserId: z.string().guid(),
  entityType: z.enum(["audit_report", "working_paper", "finding", "document"]),
  entityId: z.string().guid(),
  accessLevel: z.enum(["read_only", "read_comment"]).default("read_only"),
  expiresAt: z.string().datetime(),
});

// ─── WP Reference Generator ────────────────────────────────
export function generateWpReference(
  folderCode: string,
  existingReferencesInFolder: string[],
): string {
  const escapedCode = folderCode.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^${escapedCode}\\.(\\d+)$`);
  let maxIndex = 0;
  for (const ref of existingReferencesInFolder) {
    const match = ref.match(pattern);
    if (match) {
      // [OP-065] `pattern` has exactly one capture group `(\d+)`; on a match
      // it is present. `?? ""` yields `NaN`, and `NaN > maxIndex` is false —
      // the entry would therefore be skipped instead of producing a
      // reference "A.NaN".
      const idx = parseInt(match[1] ?? "", 10);
      if (idx > maxIndex) maxIndex = idx;
    }
  }
  return `${folderCode}.${maxIndex + 1}`;
}

// ─── Custom SQL Validation ──────────────────────────────────
//
// #S04-01 (audit ARCTOS-FULL-2026-08-31, Critical): the previous
// implementation was a pure keyword BLOCKLIST
//
//   const WRITE_KEYWORDS = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE)\b/i;
//   isReadOnlySql = (q) => !WRITE_KEYWORDS.test(q);
//
// applied ONLY at rule-creation time. It was empirically bypassed by
// every one of the following (evidence/S04/isreadonlysql-bypass.txt):
//
//   SELECT * INTO evil FROM organization        -- DDL+DML, no keyword
//   SELECT 1; DO $$ BEGIN EXECUTE 'CRE'||'ATE …' -- string-split DDL
//   SELECT 1; COPY t FROM PROGRAM 'id'          -- RCE as superuser
//   SELECT 1; GRANT ALL … TO PUBLIC             -- privilege escalation
//   SELECT pg_sleep(3600)                       -- DoS
//
// and the worker executed the result as the DB SUPERUSER `grc`
// (BYPASSRLS) via sql.raw(`SET LOCAL statement_timeout=…; ${query}`),
// i.e. multi-statement.
//
// The blocklist is replaced by a strict ALLOWLIST that mirrors the
// hardened sister endpoint `bi-reports/queries/execute`: a single
// SELECT statement, no semicolons, no comments, no dollar-quoting, no
// data-modifying CTEs, no server-side file/program/sleep functions.
// This is only the FIRST of two layers — the worker re-validates with
// the same function at execution time and additionally runs the query
// inside a transaction with `SET LOCAL ROLE grc_app` +
// `SET TRANSACTION READ ONLY` (see
// apps/worker/src/crons/continuous-audit-runner.ts). Neither layer is
// allowed to be the only one.

/** Hard cap so a rule cannot smuggle a novel through the parser. */
export const CUSTOM_SQL_MAX_LENGTH = 8000;

/**
 * Statement keywords that must never appear anywhere in a custom rule.
 * Matched as whole words, case-insensitively, on the *whole* string —
 * we do not attempt to tokenize SQL, so anything resembling one of
 * these is refused outright. False positives (a column literally named
 * "update") are acceptable for an admin-authored audit query.
 */
const FORBIDDEN_TOKENS =
  /\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|TRUNCATE|CREATE|GRANT|REVOKE|COPY|DO|CALL|VACUUM|ANALYZE|CLUSTER|REINDEX|REFRESH|LOCK|SET|RESET|BEGIN|START|COMMIT|ROLLBACK|SAVEPOINT|PREPARE|EXECUTE|DEALLOCATE|DECLARE|FETCH|MOVE|CLOSE|LISTEN|NOTIFY|UNLISTEN|IMPORT|SECURITY|COMMENT|EXPLAIN|SHOW|INTO|PROGRAM)\b/i;

/**
 * Functions that read/write the server's filesystem, spawn programs,
 * open outbound connections or block the backend. None of these are
 * legitimate in a continuous-audit rule.
 */
const FORBIDDEN_FUNCTIONS =
  /\b(pg_sleep|pg_sleep_for|pg_sleep_until|pg_read_file|pg_read_binary_file|pg_ls_dir|pg_stat_file|pg_logdir_ls|lo_import|lo_export|dblink|dblink_connect|dblink_exec|postgres_fdw_handler|pg_terminate_backend|pg_cancel_backend|pg_reload_conf|pg_rotate_logfile|set_config|current_setting|pg_advisory_lock|pg_advisory_xact_lock)\s*\(/i;

export interface CustomSqlValidation {
  ok: boolean;
  /** Normalized (trimmed) statement — only set when ok. */
  sql?: string;
  /** Operator-facing reason — only set when !ok. */
  reason?: string;
}

/**
 * Allowlist validator for continuous-audit `custom_sql` rules.
 *
 * Used at BOTH rule-creation time (API) and rule-execution time
 * (worker). Returns a structured result so the worker can log *why* a
 * stored rule was refused.
 */
export function validateCustomAuditSql(query: unknown): CustomSqlValidation {
  if (typeof query !== "string") {
    return { ok: false, reason: "Custom SQL must be a string." };
  }

  const trimmed = query.trim();

  if (trimmed.length === 0) {
    return { ok: false, reason: "Custom SQL must not be empty." };
  }
  if (trimmed.length > CUSTOM_SQL_MAX_LENGTH) {
    return {
      ok: false,
      reason: `Custom SQL exceeds the maximum length of ${CUSTOM_SQL_MAX_LENGTH} characters.`,
    };
  }

  // No NUL / control characters that could confuse the wire protocol or
  // hide payload from a reviewer reading the rule in the UI.
  // eslint-disable-next-line no-control-regex -- these are exactly the bytes that must be refused
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(trimmed)) {
    return { ok: false, reason: "Custom SQL contains control characters." };
  }

  // Single statement only. Any semicolon — including a trailing one —
  // is refused; a trailing semicolon is indistinguishable from the
  // start of a second statement once the string is concatenated.
  if (trimmed.includes(";")) {
    return {
      ok: false,
      reason: "Custom SQL must be a single statement (no ';' allowed).",
    };
  }

  // Comments can hide payload from human review and from naive scanners.
  if (
    trimmed.includes("--") ||
    trimmed.includes("/*") ||
    trimmed.includes("*/")
  ) {
    return { ok: false, reason: "SQL comments are not allowed." };
  }

  // Dollar-quoting is the standard vehicle for DO/function bodies.
  if (trimmed.includes("$$") || /\$[A-Za-z_][A-Za-z0-9_]*\$/.test(trimmed)) {
    return { ok: false, reason: "Dollar-quoted strings are not allowed." };
  }

  // [Wave 4b, Strand 6 · F-3] Double quotes are lexically forbidden here,
  // and that is the fix for a measured bypass, not additional strictness.
  //
  // `FORBIDDEN_FUNCTIONS` requires `\bname\s*\(`, i.e. the parenthesis
  // immediately after the name. A quoted identifier pushes a `"` in between
  // and breaks the pattern. Measured on 2026-09-03 against 01d0e4cc:
  //
  //   refused        SELECT pg_sleep(3600)
  //   LET THROUGH    SELECT "pg_sleep"(3600)
  //   LET THROUGH    SELECT "pg_read_file"('/etc/passwd')
  //   LET THROUGH    SELECT "current_setting"('x')
  //   LET THROUGH    SELECT "dblink"('a','b')
  //
  // The keyword list `FORBIDDEN_TOKENS` was NOT affected: its alternatives
  // end in `\b`, and `"` is a word boundary — `SELECT "DELETE"` was therefore
  // already refused before.
  //
  // Why not extend the pattern with `"?`: that removes exactly one spelling
  // and leaves the next one standing. In a quoted identifier PostgreSQL also
  // allows the doubled `""` (`"pg_""sleep"` is NOT `pg_sleep`, but
  // `"pg_sleep"` with arbitrary whitespace before and after it is), and
  // `U&"..."` adds yet another encoding. Anyone running a blocklist over
  // quoted names has to rebuild the database's quoting rules — exactly what
  // the header of this module explicitly does not want to do ("we do not
  // attempt to tokenize SQL").
  //
  // The `"` is therefore forbidden rather than defused. That costs nothing:
  // all identifiers of this schema are lower-case snake_case and need no
  // quoting, and a `"` in a string literal has no use in an audit rule. The
  // rule sits with the other lexical checks (comments, dollar-quoting) and
  // thus BEFORE the pattern check — so it cannot be bypassed by it.
  if (trimmed.includes('"')) {
    return {
      ok: false,
      reason:
        'Double-quoted identifiers are not allowed in custom audit SQL (a quoted name hides it from the function blocklist; e.g. "pg_sleep"(…)).',
    };
  }

  // Must be a plain SELECT. `WITH` is deliberately NOT allowed because a
  // data-modifying CTE (`WITH x AS (INSERT … RETURNING …) SELECT …`) is
  // a write disguised as a SELECT.
  if (!/^SELECT\b/i.test(trimmed)) {
    return {
      ok: false,
      reason: "Custom SQL must be a single SELECT statement.",
    };
  }

  const forbidden = trimmed.match(FORBIDDEN_TOKENS);
  if (forbidden) {
    return {
      ok: false,
      reason: `Keyword '${(forbidden[1] ?? forbidden[0]).toUpperCase()}' is not allowed in custom audit SQL.`,
    };
  }

  const forbiddenFn = trimmed.match(FORBIDDEN_FUNCTIONS);
  if (forbiddenFn) {
    return {
      ok: false,
      reason: `Function '${forbiddenFn[1]}' is not allowed in custom audit SQL.`,
    };
  }

  return { ok: true, sql: trimmed };
}

/**
 * Backwards-compatible boolean wrapper.
 *
 * Kept so the creation route
 * (`apps/web/src/app/api/v1/audit-mgmt/continuous-rules/route.ts`,
 * owned by another work package) picks up the strict semantics without
 * a signature change. New call sites should prefer
 * {@link validateCustomAuditSql} so they can surface the reason.
 */
export function isReadOnlySql(query: string): boolean {
  return validateCustomAuditSql(query).ok;
}
