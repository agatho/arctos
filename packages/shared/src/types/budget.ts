// GRC Budget, Cost Tracking & ROI types (Sprint 13)

export type BudgetStatus = "draft" | "submitted" | "approved" | "closed";
export type BudgetType =
  "management_system" | "department" | "project" | "custom";
export type GrcArea =
  | "erm"
  | "isms"
  | "ics"
  | "dpms"
  | "audit"
  | "tprm"
  | "bcms"
  | "esg"
  | "general";
export type CostCategory =
  | "personnel"
  | "external"
  | "tools"
  | "training"
  | "measures"
  | "certification";
export type CostType = "planned" | "actual" | "forecast";
export type RoiMethod =
  "ale_reduction" | "penalty_avoidance" | "incident_prevention" | "roni";

export interface GrcBudget {
  id: string;
  orgId: string;
  name: string;
  budgetType: BudgetType;
  grcArea?: GrcArea | null;
  year: number;
  periodStart?: string | null;
  periodEnd?: string | null;
  totalAmount: string;
  currency: string;
  status: BudgetStatus;
  ownerId?: string | null;
  parentBudgetId?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  notes?: string | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BudgetUsage {
  budgetId: string;
  orgId: string;
  budgetName: string;
  budgetType: BudgetType;
  grcArea?: GrcArea | null;
  plannedAmount: string;
  currency: string;
  totalOnetime: string;
  totalAnnual: string;
  totalEffortHours: string;
  totalUsed: string;
  remaining: string;
  entityCount: number;
}

export interface GrcBudgetLine {
  id: string;
  orgId: string;
  budgetId: string;
  grcArea: GrcArea;
  costCategory: CostCategory;
  plannedAmount: string;
  q1Amount?: string;
  q2Amount?: string;
  q3Amount?: string;
  q4Amount?: string;
  notes?: string;
  createdAt: string;
}

export interface GrcCostEntry {
  id: string;
  orgId: string;
  entityType: string;
  entityId: string;
  costCategory: CostCategory;
  costType: CostType;
  amount: string;
  currency: string;
  periodStart: string;
  periodEnd: string;
  department?: string;
  hours?: string;
  hourlyRate?: string;
  description?: string;
  budgetId?: string;
  invoiceRef?: string;
  createdBy?: string;
  createdAt: string;
}

export interface GrcTimeEntry {
  id: string;
  orgId: string;
  userId: string;
  taskId?: string;
  entityType?: string;
  entityId?: string;
  grcArea: GrcArea;
  department?: string;
  hours: string;
  date: string;
  description?: string;
  createdAt: string;
}

export interface GrcRoiCalculation {
  id: string;
  orgId: string;
  entityType: string;
  entityId: string;
  investmentCost?: string;
  riskReductionValue?: string;
  roiPercent?: string;
  roniCfo?: string;
  roniCiso?: string;
  inherentAle?: string;
  residualAle?: string;
  calculationMethod?: RoiMethod;
  computedAt: string;
  createdAt: string;
}

export interface BudgetVsActual {
  grcArea: GrcArea;
  costCategory: CostCategory;
  planned: number;
  actual: number;
  variance: number;
  variancePercent: number;
}

export interface BudgetForecast {
  grcArea: GrcArea;
  costCategory: CostCategory;
  planned: number;
  actualToDate: number;
  forecast: number;
  overUnder: number;
}

export interface RoiOverviewItem {
  entityType: string;
  entityId: string;
  /** [OP-479] Control title, treatment description or risk title. */
  entityTitle: string;
  investmentCost: number;
  riskReductionValue: number;
  roiPercent: number;
  calculationMethod: RoiMethod;
}

export interface RoniOverviewItem {
  entityType: string;
  entityId: string;
  entityTitle: string;
  roniCfo: number;
  roniCiso: number;
  inherentAle: number;
  residualAle: number;
}

export interface RoniVsRoiItem {
  entityType: string;
  entityId: string;
  entityTitle: string;
  investmentCost: number;
  /** null: the risk reduction is not quantified. */
  roiPercent: number | null;
  roniCfo: number;
  roniCiso: number;
  inherentAle: number;
  residualAle: number;
}

export interface BudgetCutScenarioInput {
  cutPercent: number;
}

// [OP-471] `droppedTreatments` was typed `string[]`; both scenario routes
// have always answered with one object per dropped investment.
export interface BudgetCutScenarioResult {
  cutPercent: number;
  droppedTreatments: Array<{
    entityType: string;
    entityId: string;
    entityTitle?: string;
    investmentCost: number;
    roiPercent: number | null;
    aleIncrease: number;
  }>;
  newRoni: number;
  deltaRoni: number;
  totalBudget: number;
  cutAmount: number;
}
