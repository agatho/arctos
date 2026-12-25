// [OP-536] IROs (impacts, risks, opportunities) and stakeholder engagements of
// a double materiality assessment.
//
// The assessment a user works on is the row of esg_materiality_assessment for
// an organisation and reporting year. The IRO rows (materiality_iro) and the
// engagement rows (materiality_stakeholder_engagement) hang off the older
// materiality_assessment table, which also carries the financial and impact
// thresholds the compute_materiality_score() trigger reads. That table is the
// IRO container of a year: the routes below find it by organisation and year
// and create it on demand when the first IRO or engagement of a year is
// added. GET /esg/materiality/[year]/iro and POST /esg/erm-sync read the IROs
// by organisation (and year) and keep working unchanged.

import {
  db,
  esgMaterialityAssessment,
  materialityAssessment,
  materialityIro,
  materialityStakeholderEngagement,
} from "@grc/db";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { DbTransaction } from "@/lib/db-types";

/** The IRO columns every reader gets (detail page, ERM bridge). */
export const iroColumns = {
  id: materialityIro.id,
  assessmentId: materialityIro.assessmentId,
  esrsTopic: materialityIro.esrsTopic,
  iroType: materialityIro.iroType,
  title: materialityIro.title,
  description: materialityIro.description,
  affectedStakeholders: materialityIro.affectedStakeholders,
  valueChainStage: materialityIro.valueChainStage,
  timeHorizon: materialityIro.timeHorizon,
  financialMagnitude: materialityIro.financialMagnitude,
  financialLikelihood: materialityIro.financialLikelihood,
  impactScale: materialityIro.impactScale,
  impactScope: materialityIro.impactScope,
  impactIrremediable: materialityIro.impactIrremediable,
  isPositiveImpact: materialityIro.isPositiveImpact,
  financialMaterialityScore: materialityIro.financialMaterialityScore,
  impactMaterialityScore: materialityIro.impactMaterialityScore,
  isMaterial: materialityIro.isMaterial,
  ermRiskId: materialityIro.ermRiskId,
  ermSyncedAt: materialityIro.ermSyncedAt,
  createdAt: materialityIro.createdAt,
  updatedAt: materialityIro.updatedAt,
};

/** The engagement columns every reader gets. */
export const engagementColumns = {
  id: materialityStakeholderEngagement.id,
  assessmentId: materialityStakeholderEngagement.assessmentId,
  stakeholderGroup: materialityStakeholderEngagement.stakeholderGroup,
  engagementMethod: materialityStakeholderEngagement.engagementMethod,
  keyConcerns: materialityStakeholderEngagement.keyConcerns,
  participantCount: materialityStakeholderEngagement.participantCount,
  engagementDate: materialityStakeholderEngagement.engagementDate,
  linkedIroIds: materialityStakeholderEngagement.linkedIroIds,
  evidenceDocumentId: materialityStakeholderEngagement.evidenceDocumentId,
  createdAt: materialityStakeholderEngagement.createdAt,
};

/** Writers of IROs and engagements (create, update). */
export const IRO_WRITE_ROLES = [
  "admin",
  "risk_manager",
  "esg_manager",
  "esg_contributor",
] as const;

/** Roles that may delete an IRO or an engagement. */
export const IRO_DELETE_ROLES = [
  "admin",
  "risk_manager",
  "esg_manager",
] as const;

/** Default threshold of a container created on demand (as POST /materiality wrote it). */
const DEFAULT_SCORE_THRESHOLD = { scoreThreshold: 50 } as const;

export function parseReportingYear(raw: string): number | null {
  if (!/^\d{4}$/.test(raw)) return null;
  return Number(raw);
}

interface MaterialityYear {
  id: string;
  status: string;
}

/** The assessment of an organisation's reporting year, if it exists. */
export async function loadMaterialityYear(
  orgId: string,
  reportingYear: number,
): Promise<MaterialityYear | undefined> {
  const [row] = await db
    .select({
      id: esgMaterialityAssessment.id,
      status: esgMaterialityAssessment.status,
    })
    .from(esgMaterialityAssessment)
    .where(
      and(
        eq(esgMaterialityAssessment.orgId, orgId),
        eq(esgMaterialityAssessment.reportingYear, reportingYear),
      ),
    );
  return row;
}

/**
 * The IRO container of a year: the oldest materiality_assessment row of the
 * organisation and year, created with the default thresholds when none
 * exists yet.
 */
export async function ensureIroContainer(
  tx: DbTransaction,
  orgId: string,
  userId: string,
  reportingYear: number,
): Promise<string> {
  const [existing] = await tx
    .select({ id: materialityAssessment.id })
    .from(materialityAssessment)
    .where(
      and(
        eq(materialityAssessment.orgId, orgId),
        eq(materialityAssessment.reportingPeriodYear, reportingYear),
      ),
    )
    .orderBy(
      asc(materialityAssessment.createdAt),
      asc(materialityAssessment.id),
    )
    .limit(1);
  if (existing) return existing.id;

  const [created] = await tx
    .insert(materialityAssessment)
    .values({
      orgId,
      reportingPeriodYear: reportingYear,
      status: "draft",
      financialThreshold: DEFAULT_SCORE_THRESHOLD,
      impactThreshold: DEFAULT_SCORE_THRESHOLD,
      createdBy: userId,
    })
    .returning({ id: materialityAssessment.id });
  if (!created) throw new Error("materiality_assessment container not created");
  return created.id;
}

/** Ids of all IRO containers of an organisation's reporting year. */
async function iroContainerIds(
  orgId: string,
  reportingYear: number,
): Promise<string[]> {
  const rows = await db
    .select({ id: materialityAssessment.id })
    .from(materialityAssessment)
    .where(
      and(
        eq(materialityAssessment.orgId, orgId),
        eq(materialityAssessment.reportingPeriodYear, reportingYear),
      ),
    );
  return rows.map((r) => r.id);
}

/**
 * The subset of `ids` that are IROs of the organisation's reporting year —
 * used to check the IROs an engagement links to.
 */
export async function iroIdsOfYear(
  orgId: string,
  reportingYear: number,
  ids: readonly string[],
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const containers = await iroContainerIds(orgId, reportingYear);
  if (containers.length === 0) return new Set();
  const rows = await db
    .select({ id: materialityIro.id })
    .from(materialityIro)
    .where(
      and(
        eq(materialityIro.orgId, orgId),
        inArray(materialityIro.assessmentId, containers),
        inArray(materialityIro.id, [...ids]),
      ),
    );
  return new Set(rows.map((r) => r.id));
}

/** Fallback of compute_materiality_score() when a container names no threshold. */
const DEFAULT_MATERIALITY_THRESHOLD = 50;

/**
 * [OP-356] The score threshold stored in a container's financial_threshold or
 * impact_threshold, read the way compute_materiality_score() (0499) reads it:
 * `scoreThreshold`, then the legacy `score_threshold`, then 50.
 */
export function readScoreThreshold(raw: unknown): number {
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    for (const key of ["scoreThreshold", "score_threshold"]) {
      const v = Number(obj[key]);
      if (obj[key] !== undefined && obj[key] !== null && Number.isInteger(v)) {
        return v;
      }
    }
  }
  return DEFAULT_MATERIALITY_THRESHOLD;
}

/** A finalized assessment is locked; its IROs and engagements stay as they are. */
export function lockedResponse(): Response {
  return Response.json(
    {
      error: "The assessment is completed; IROs and engagements are locked",
      code: "materiality_completed",
    },
    { status: 409 },
  );
}
