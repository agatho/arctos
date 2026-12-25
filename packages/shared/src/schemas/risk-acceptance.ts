import { z } from "zod";
import { RISK_ACCEPTANCE_STATUSES } from "../state-machines/risk-acceptance";

// Risk acceptance (ISO 27005 clause 10) — API validation.
// Tables: risk_acceptance + risk_acceptance_authority
// (migration 0088 / repair 0360).

export const riskAcceptanceStatusSchema = z.enum(RISK_ACCEPTANCE_STATUSES);
export type RiskAcceptanceStatusValue = z.infer<
  typeof riskAcceptanceStatusSchema
>;

// ─── Create (POST /api/v1/risks/:id/acceptance) ───────────────────────

export const createRiskAcceptanceSchema = z.object({
  // Mandatory under ISO 27005 — ends up in risk_acceptance.justification
  justification: z.string().min(10).max(5000),
  // Conditions under which the risk is accepted (optional)
  acceptanceConditions: z.string().max(5000).optional(),
  // Time-limited acceptance (ISO date, YYYY-MM-DD)
  validUntil: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected ISO date (YYYY-MM-DD)")
    .optional(),
  tags: z.array(z.string().max(100)).max(20).optional(),
});
export type CreateRiskAcceptanceInput = z.infer<
  typeof createRiskAcceptanceSchema
>;

// ─── Revoke (PATCH /api/v1/risks/:id/acceptance/:acceptanceId/revoke) ─

export const revokeRiskAcceptanceSchema = z.object({
  reason: z.string().min(10).max(2000),
});
export type RevokeRiskAcceptanceInput = z.infer<
  typeof revokeRiskAcceptanceSchema
>;

// ─── Update (PATCH /api/v1/risk-acceptances/:id) ──────────────────────
// Only conditions/time limit can be changed afterwards — score snapshot,
// justification and status are audit artefacts (status only via the revoke
// route or the expiry cron).

export const updateRiskAcceptanceSchema = z
  .object({
    acceptanceConditions: z.string().max(5000).nullable().optional(),
    validUntil: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected ISO date (YYYY-MM-DD)")
      .nullable()
      .optional(),
    tags: z.array(z.string().max(100)).max(20).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field must be provided",
  });
export type UpdateRiskAcceptanceInput = z.infer<
  typeof updateRiskAcceptanceSchema
>;

// ─── List query (GET /api/v1/risk-acceptances) ────────────────────────

export const riskAcceptanceListQuerySchema = z.object({
  status: riskAcceptanceStatusSchema.optional(),
  riskId: z.string().guid().optional(),
  // Only acceptances whose time limit expires before this date
  // (review cockpit: "what expires in the next 30 days?")
  expiringBefore: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected ISO date (YYYY-MM-DD)")
    .optional(),
  sort: z.enum(["acceptedAt", "validUntil", "status"]).optional(),
  sortDir: z.enum(["asc", "desc"]).optional(),
});
export type RiskAcceptanceListQuery = z.infer<
  typeof riskAcceptanceListQuerySchema
>;

// ─── Authority matrix (PUT /api/v1/risk-acceptance/authority) ─────────

export const acceptanceAuthorityRoleValues = [
  "admin",
  "risk_manager",
  "control_owner",
  "process_owner",
  "ciso",
  "dpo",
] as const;

export const acceptanceAuthorityEntrySchema = z
  .object({
    minScore: z.number().int().min(0).max(25).default(0),
    maxScore: z.number().int().min(1).max(25),
    requiredRole: z.enum(acceptanceAuthorityRoleValues),
    requiredRoleLabel: z.string().max(200).optional(),
    description: z.string().max(2000).optional(),
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.minScore <= v.maxScore, {
    message: "minScore must be <= maxScore",
  });

export const upsertAcceptanceAuthoritySchema = z.object({
  entries: z.array(acceptanceAuthorityEntrySchema).min(1).max(10),
});
export type UpsertAcceptanceAuthorityInput = z.infer<
  typeof upsertAcceptanceAuthoritySchema
>;
