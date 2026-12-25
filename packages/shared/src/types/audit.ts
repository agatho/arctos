// Audit Management types (Sprint 8)
export type AuditType =
  "internal" | "external" | "certification" | "surveillance" | "follow_up";
export type AuditStatus =
  | "planned"
  | "preparation"
  | "fieldwork"
  | "reporting"
  | "review"
  | "completed"
  | "cancelled";
export type AuditPlanStatus = "draft" | "approved" | "active" | "completed";
// ISO 19011 § 3.4 / ISO/IEC 17021-1 § 9.4.8 — see migration 0290.
// "nonconforming" is [DEPRECATED] and mapped to minor NC — new inserts should
// use minor_nonconformity or major_nonconformity.
export type ChecklistResult =
  | "positive"
  | "conforming"
  | "opportunity_for_improvement"
  | "observation"
  | "minor_nonconformity"
  | "major_nonconformity"
  | "nonconforming"
  | "not_applicable";

export type AuditMethod =
  | "interview"
  | "document_review"
  | "observation"
  | "technical_test"
  | "sampling"
  | "walkthrough"
  | "reperformance";

export type AuditRiskRating = "low" | "medium" | "high" | "critical";

// ISO 19011 § 6.4.5/6.4.7 — typed audit evidence. Several entries can be
// created per evaluation, each with method-specific details.
export interface MethodEntryBase {
  id: string;
  /** YYYY-MM-DD */
  date?: string;
  notes?: string;
}
export interface MethodEntryInterview extends MethodEntryBase {
  method: "interview";
  interviewee?: string;
  intervieweeRole?: string;
}
export interface MethodEntryDocumentReview extends MethodEntryBase {
  method: "document_review";
  documents?: Array<{ title: string; reference?: string; version?: string }>;
}
export interface MethodEntryObservation extends MethodEntryBase {
  method: "observation";
  location?: string;
  observedProcess?: string;
}
export interface MethodEntryWalkthrough extends MethodEntryBase {
  method: "walkthrough";
  process?: string;
  participants?: string;
}
export interface MethodEntryTechnicalTest extends MethodEntryBase {
  method: "technical_test";
  system?: string;
  testDescription?: string;
  testResult?: string;
}
export interface MethodEntrySampling extends MethodEntryBase {
  method: "sampling";
  populationSize?: number;
  sampleSize?: number;
  sampleIds?: string[];
  selectionMethod?: string;
}
export interface MethodEntryReperformance extends MethodEntryBase {
  method: "reperformance";
  activity?: string;
  baseline?: string;
}
export type MethodEntry =
  | MethodEntryInterview
  | MethodEntryDocumentReview
  | MethodEntryObservation
  | MethodEntryWalkthrough
  | MethodEntryTechnicalTest
  | MethodEntrySampling
  | MethodEntryReperformance;
export type AuditConclusion =
  | "conforming"
  | "minor_nonconformity"
  | "major_nonconformity"
  | "not_applicable";
export type UniverseEntityType =
  "process" | "department" | "it_system" | "vendor" | "custom";

export interface AuditUniverseEntry {
  id: string;
  orgId: string;
  name: string;
  entityType: UniverseEntityType;
  entityId?: string;
  riskScore?: number;
  lastAuditDate?: string;
  auditCycleMonths?: number;
  nextAuditDue?: string;
  priority?: number;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  deletedAt?: string;
}

export interface AuditPlan {
  id: string;
  orgId: string;
  name: string;
  year: number;
  description?: string;
  status: AuditPlanStatus;
  totalPlannedDays?: number;
  approvedBy?: string;
  approvedAt?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
}

export interface AuditPlanItem {
  id: string;
  orgId: string;
  auditPlanId: string;
  universeEntryId?: string;
  title: string;
  scopeDescription?: string;
  plannedStart?: string;
  plannedEnd?: string;
  estimatedDays?: number;
  leadAuditorId?: string;
  status: string;
  createdAt: string;
}

export interface Audit {
  id: string;
  orgId: string;
  workItemId?: string;
  auditPlanItemId?: string;
  title: string;
  description?: string;
  auditType: AuditType;
  status: AuditStatus;
  scopeDescription?: string;
  scopeProcesses?: string[];
  scopeDepartments?: string[];
  scopeFrameworks?: string[];
  leadAuditorId?: string;
  auditorIds?: string[];
  auditeeId?: string;
  plannedStart?: string;
  plannedEnd?: string;
  actualStart?: string;
  actualEnd?: string;
  findingCount?: number;
  conclusion?: AuditConclusion;
  reportDocumentId?: string;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
  deletedAt?: string;
}

export interface AuditActivity {
  id: string;
  orgId: string;
  auditId: string;
  activityType: string;
  title: string;
  description?: string;
  performedBy?: string;
  performedAt: string;
  duration?: number;
  notes?: string;
  createdAt: string;
}

export interface AuditChecklist {
  id: string;
  orgId: string;
  auditId: string;
  name: string;
  sourceType?: string;
  /** [OP-498] Catalog the checklist was imported from */
  sourceCatalogId?: string | null;
  totalItems?: number;
  completedItems?: number;
  createdAt: string;
  createdBy?: string;
}

export interface AuditChecklistItem {
  id: string;
  orgId: string;
  checklistId: string;
  controlId?: string;
  /** [OP-498] Catalog entry an imported item stands for */
  catalogEntryId?: string | null;
  question: string;
  expectedEvidence?: string;
  result?: ChecklistResult;
  notes?: string;
  evidenceIds?: string[];
  // ISO 19011 § 6.4.5/6.4.7 — audit-proof working paper
  criterionReference?: string | null;
  /** ISO 19011 § 6.4.5/6.4.7: typed evidence entries */
  methodEntries?: MethodEntry[] | null;
  riskRating?: AuditRiskRating | null;
  correctiveActionSuggestion?: string | null;
  /** ISO-Datum YYYY-MM-DD */
  remediationDeadline?: string | null;
  sortOrder?: number;
  completedAt?: string;
  completedBy?: string;
  createdAt: string;
}

export interface AuditEvidence {
  id: string;
  orgId: string;
  auditId: string;
  evidenceId?: string;
  title: string;
  description?: string;
  filePath?: string;
  createdAt: string;
  createdBy?: string;
}
