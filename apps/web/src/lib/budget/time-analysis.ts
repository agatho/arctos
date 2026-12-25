// [OP-471] Time tracking of the budget section: whose department a time
// entry belongs to, and what the recorded hours cost per department.
//
// A department's hours are priced with the hourly rate the organisation
// itself books for that department: the hours-weighted average of
// `hourly_rate` over its personnel cost entries (grc_cost_entry, where
// personnel cost = hours x rate). A department with no such booking is priced
// with the organisation-wide average; an organisation that books no rates at
// all yields a cost of 0 and says so (`rateSource: "none"`) instead of
// inventing a rate.

import { db, grcCostEntry, userOrganizationRole } from "@grc/db";
import { and, asc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";

/**
 * Roles that record GRC hours (budget/time). Anyone who does GRC work records
 * their own hours; viewers do not.
 */
export const TIME_RECORDING_ROLES = [
  "admin",
  "risk_manager",
  "auditor",
  "control_owner",
  "process_owner",
  "dpo",
  "ciso",
  "compliance_officer",
  "bcm_manager",
  "quality_manager",
  "security_analyst",
  "department_head",
  "esg_manager",
] as const;

const GRC_AREAS = [
  "erm",
  "isms",
  "ics",
  "dpms",
  "audit",
  "tprm",
  "bcms",
  "esg",
  "general",
] as const;

/** The user's department in the organisation, from their role assignment. */
export async function departmentOf(
  orgId: string,
  userId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ department: userOrganizationRole.department })
    .from(userOrganizationRole)
    .where(
      and(
        eq(userOrganizationRole.orgId, orgId),
        eq(userOrganizationRole.userId, userId),
        isNull(userOrganizationRole.deletedAt),
        isNotNull(userOrganizationRole.department),
      ),
    )
    .orderBy(asc(userOrganizationRole.createdAt))
    .limit(1);
  const d = row?.department?.trim();
  return d ? d : null;
}

interface HourlyRates {
  byDepartment: Map<string, number>;
  orgRate: number | null;
}

/** Hours-weighted average hourly rate per department and overall. */
export async function hourlyRates(orgId: string): Promise<HourlyRates> {
  const rows = await db
    .select({
      department: grcCostEntry.department,
      weighted: sql<string>`sum(${grcCostEntry.hours} * ${grcCostEntry.hourlyRate})`,
      hours: sql<string>`sum(${grcCostEntry.hours})`,
    })
    .from(grcCostEntry)
    .where(
      and(
        eq(grcCostEntry.orgId, orgId),
        eq(grcCostEntry.costCategory, "personnel"),
        isNotNull(grcCostEntry.hourlyRate),
        gt(grcCostEntry.hours, "0"),
      ),
    )
    .groupBy(grcCostEntry.department);

  const byDepartment = new Map<string, number>();
  let weightedSum = 0;
  let hoursSum = 0;
  for (const r of rows) {
    const weighted = Number(r.weighted ?? 0);
    const hours = Number(r.hours ?? 0);
    if (hours <= 0) continue;
    weightedSum += weighted;
    hoursSum += hours;
    if (r.department) byDepartment.set(r.department, weighted / hours);
  }
  return {
    byDepartment,
    orgRate: hoursSum > 0 ? weightedSum / hoursSum : null,
  };
}

type AreaHours = Record<(typeof GRC_AREAS)[number], number>;

interface DepartmentAnalysisRow {
  /** null: entries recorded by users without a department. */
  department: string | null;
  areas: AreaHours;
  totalHours: number;
  hourlyRate: number;
  rateSource: "department" | "organisation" | "none";
  calculatedCost: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Hours per department and GRC area, priced as described above. */
export function buildDepartmentAnalysis(
  rows: Array<{ department: string | null; grcArea: string; hours: number }>,
  rates: HourlyRates,
): DepartmentAnalysisRow[] {
  const byDept = new Map<string | null, AreaHours>();
  for (const r of rows) {
    const dept = r.department?.trim() ? r.department.trim() : null;
    let areas = byDept.get(dept);
    if (!areas) {
      areas = Object.fromEntries(GRC_AREAS.map((a) => [a, 0])) as AreaHours;
      byDept.set(dept, areas);
    }
    if ((GRC_AREAS as readonly string[]).includes(r.grcArea)) {
      areas[r.grcArea as keyof AreaHours] += r.hours;
    }
  }

  return [...byDept.entries()]
    .map(([department, areas]) => {
      const totalHours = round2(
        Object.values(areas).reduce((s, h) => s + h, 0),
      );
      const deptRate =
        department !== null ? rates.byDepartment.get(department) : undefined;
      const rateSource: DepartmentAnalysisRow["rateSource"] =
        deptRate !== undefined
          ? "department"
          : rates.orgRate !== null
            ? "organisation"
            : "none";
      const hourlyRate = round2(deptRate ?? rates.orgRate ?? 0);
      for (const a of GRC_AREAS) areas[a] = round2(areas[a]);
      return {
        department,
        areas,
        totalHours,
        hourlyRate,
        rateSource,
        calculatedCost: round2(totalHours * hourlyRate),
      };
    })
    .sort((a, b) => b.totalHours - a.totalHours);
}
