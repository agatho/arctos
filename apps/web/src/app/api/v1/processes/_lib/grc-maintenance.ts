// grc-maintenance.ts — the conversions of the maintenance forms, as pure
// functions and therefore testable.
//
// [ARCTOS-FULL-2026-08-31 · OP-001] Each of the two functions here captures
// a difference that a `||` swallows and a `??` preserves. In a GRC product
// this difference is not cosmetic:
//
//   * **Lane:** "the field was not in the call" (leave it alone) versus "the
//     field was explicitly `null`" (delete the assignment). A PATCH that
//     treats both the same deletes the service provider on every partial
//     change.
//   * **BIA:** `0` versus "not assessed". `simulateOutage` reads 0 as "the
//     workaround does not hold" (STUFE2-A2 §7.4). A `|| null` turned this
//     statement into a gap — and one outage scenario into another.

export interface LanePatchInput {
  orgUnitId?: string | null;
  customRoleId?: string | null;
  vendorId?: string | null;
  isExternal?: boolean;
  thirdCountry?: string | null;
}

/**
 * Builds the set of columns that a PATCH actually writes.
 *
 * Only keys that WERE in the call end up in the result. `null` is a value
 * (delete), `undefined` is not (leave unchanged).
 */
export function lanePatchFrom(
  v: LanePatchInput,
  actor: { userId: string; now: Date },
): Record<string, unknown> {
  const patch: Record<string, unknown> = {
    updatedAt: actor.now,
    updatedBy: actor.userId,
  };
  if ("orgUnitId" in v) patch.orgUnitId = v.orgUnitId ?? null;
  if ("customRoleId" in v) patch.customRoleId = v.customRoleId ?? null;
  if ("vendorId" in v) patch.vendorId = v.vendorId ?? null;
  if ("isExternal" in v) patch.isExternal = v.isExternal;
  if ("thirdCountry" in v) {
    patch.thirdCountry = v.thirdCountry ? v.thirdCountry.toUpperCase() : null;
  }
  return patch;
}

export interface BiaInput {
  criticality: string;
  mtpdMinutes?: number | null;
  rtoMinutes?: number | null;
  rpoMinutes?: number | null;
  workaround?: string | null;
  workaroundMaxDurationMinutes?: number | null;
  biaAssessmentId?: string | null;
}

export interface BiaValues {
  criticality: string;
  mtpdMinutes: number | null;
  rtoMinutes: number | null;
  rpoMinutes: number | null;
  workaround: string | null;
  workaroundMaxDurationMinutes: number | null;
  biaAssessmentId: string | null;
}

/**
 * Normalises the BIA inputs of a step to the column values.
 *
 * Every `?? null` here is intentional: `0` is a measured value, not a missing
 * value. `workaround` is normalised to `null` if the string is empty — an
 * empty description is no description, and `''` in a `text` column would
 * look like a stored one in every evaluation.
 */
export function biaValuesFrom(v: BiaInput): BiaValues {
  return {
    criticality: v.criticality,
    mtpdMinutes: v.mtpdMinutes ?? null,
    rtoMinutes: v.rtoMinutes ?? null,
    rpoMinutes: v.rpoMinutes ?? null,
    workaround: v.workaround ? v.workaround : null,
    workaroundMaxDurationMinutes: v.workaroundMaxDurationMinutes ?? null,
    biaAssessmentId: v.biaAssessmentId ?? null,
  };
}
