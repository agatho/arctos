// Seed data shapes of the programme (management-system introduction)
// templates, shared by programme-templates.ts and cis-controls-templates.ts.
//
// [OP-533] Every displayed text is bilingual, following the platform
// convention for reference data (catalogs, OP-492/OP-527): English in
// `name` / `title` / `description`, German in the `...De` field.

import type { MsType, PdcaPhase } from "../schema/programme";

interface SeedGateCriterion {
  check: string;
  description: string;
  descriptionDe: string;
}

export interface SeedPhase {
  code: string;
  sequence: number;
  name: string;
  nameDe: string;
  description?: string;
  descriptionDe?: string;
  pdcaPhase: PdcaPhase;
  defaultDurationDays: number;
  isGate?: boolean;
  gateCriteria?: SeedGateCriterion[];
}

export interface SeedSubtask {
  title: string;
  titleDe: string;
  description?: string;
  descriptionDe?: string;
  defaultOwnerRole?: string;
  defaultDurationDays?: number;
  deliverableType?: string;
  isMandatory?: boolean;
}

export interface SeedStep {
  code: string;
  phaseCode: string;
  sequence: number;
  name: string;
  nameDe: string;
  description?: string;
  descriptionDe?: string;
  isoClause?: string;
  defaultOwnerRole?: string;
  defaultDurationDays: number;
  prerequisiteStepCodes?: string[];
  targetModuleLink?: {
    module?: string;
    route?: string;
    entityType?: string;
    createIfMissing?: boolean;
  };
  requiredEvidenceCount?: number;
  isMandatory?: boolean;
  isMilestone?: boolean;
  subtasks?: SeedSubtask[];
}

export interface SeedTemplate {
  code: string;
  msType: MsType;
  name: string;
  nameDe: string;
  description: string;
  descriptionDe: string;
  version: string;
  frameworkCodes: string[];
  estimatedDurationDays: number;
  phases: SeedPhase[];
  steps: SeedStep[];
}
