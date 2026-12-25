/**
 * [ARCTOS-FULL-2026-08-31 · OP-011] From check finding to diagram marker.
 *
 * The "Modelling" view (`src/grc/views.ts`) had kept the slot for the
 * validation marker free since `STUFE2-A2-GRC.md` §6 — with the rationale
 * "validation belongs to `src/verify/`". This is exactly where it now lives:
 * the translation of the two checking tools to the one form the layer reads
 * (`GrcValidationFinding`).
 *
 * **Why the translation lives here and not in `src/grc/`.**
 *
 * - The drawing layer must not depend on a checking tool. It declares a form
 *   and reads what is handed to it; which tools exist and what their findings
 *   are called is of no concern to it. An import in the other direction would
 *   tie the layer to today's tool.
 * - `src/verify/` is deliberately **not** re-exported by `src/index.ts` (see
 *   its header): the checking surface belongs in no application bundle. A
 *   module here therefore costs nothing as long as no application imports it.
 *
 * **Who calls this in operation?** The modeller — the surface that holds the
 * moddle tree anyway. For findings from `src/modeling/invariants.ts` (that
 * module IS bundled) there is {@link fromInvariantViolations}; it does not
 * need this file, but is documented here as well so that both routes can be
 * looked up in one place.
 *
 * **The one domain decision: which finding is an error.** It lives in
 * {@link INVARIANT_SEVERITY} and follows the same two-way split that
 * `src/verify/invariants.ts` describes in its header: `error` means the
 * document is broken and will silently lose information on the next save;
 * `warning` means it is legal BPMN with a strong smell. The list is
 * explicitly spelled out in full instead of guessed via a pattern — a new
 * code has to be classified, and the guard test says so if someone forgets.
 */

import type { InvariantCode } from "../modeling/invariants";
import type { GrcValidationFinding } from "../grc/contract";
import type { InvariantViolation as VerifyViolation } from "./invariants";
import type { SchemaFinding } from "./schema";

/** The finding form of the modelling layer — structural, not imported. */
export interface ModelingViolationLike {
  readonly code: string;
  readonly message: string;
  readonly elementId?: string | undefined;
}

/**
 * Classification of every `InvariantCode` (src/modeling/invariants.ts).
 *
 * `error` = reference points into nothing, duplicate ID, graphics without
 * semantics. What `bpmn-moddle` cannot resolve on the next save is dropped —
 * that is silent data loss and not a question of style.
 *
 * `warning` = the document stays readable, but something is wrong: missing
 * or deviating geometry, an element without DI in a diagram that otherwise
 * has DI. Foreign tools then put it somewhere, and the modeller cannot find
 * their diagram again.
 */
export const INVARIANT_SEVERITY: Readonly<
  Record<InvariantCode, GrcValidationFinding["severity"]>
> = {
  // Tree 1 ↔ tree 3
  GRAPHIC_WITHOUT_SEMANTIC: "error",
  GRAPHIC_SEMANTIC_NOT_IN_DOCUMENT: "error",
  SEMANTIC_WITHOUT_GRAPHIC: "warning",
  GRAPHIC_ID_MISMATCH: "error",
  // Tree 2 (DI)
  DI_WITHOUT_BPMN_ELEMENT: "error",
  DI_ORPHANED: "error",
  DI_DUPLICATE: "error",
  DI_MISSING: "warning",
  DI_BOUNDS_INVALID: "warning",
  DI_WAYPOINTS_INVALID: "warning",
  DI_BOUNDS_MISMATCH: "warning",
  DI_WAYPOINTS_MISMATCH: "warning",
  DI_NOT_IN_PLANE: "warning",
  // References in the semantic tree
  FLOW_WITHOUT_SOURCE: "error",
  FLOW_WITHOUT_TARGET: "error",
  FLOW_SOURCE_NOT_IN_DOCUMENT: "error",
  FLOW_TARGET_NOT_IN_DOCUMENT: "error",
  OUTGOING_MISSING: "error",
  INCOMING_MISSING: "error",
  OUTGOING_STALE: "error",
  INCOMING_STALE: "error",
  DEFAULT_FLOW_DANGLING: "error",
  DATA_ASSOCIATION_DANGLING: "error",
  // Containment
  NODE_IN_TWO_CONTAINERS: "error",
  PARENT_LINK_BROKEN: "error",
  CONTAINER_MISMATCH: "error",
  // IDs
  DUPLICATE_ID: "error",
  MISSING_ID: "error",
  // Lanes
  LANE_REF_NOT_IN_DOCUMENT: "error",
  LANE_REF_FOREIGN_PROCESS: "error",
  LANE_REF_DUPLICATE: "error",
  LANE_REF_NOT_A_FLOWNODE: "error",
  // Boundary Events
  BOUNDARY_WITHOUT_HOST: "error",
  BOUNDARY_HOST_NOT_ACTIVITY: "error",
  BOUNDARY_HOST_MISMATCH: "error",
  BOUNDARY_HOST_FOREIGN_CONTAINER: "error",
  // Kollaboration
  PARTICIPANT_PROCESS_MISSING: "error",
  MESSAGE_FLOW_OUTSIDE_COLLABORATION: "warning",
};

/**
 * Findings of the modelling layer (`src/modeling/invariants.ts`).
 *
 * An unknown code becomes `error` and **not** `warning`: displaying a rule
 * nobody has classified as harmless would be exactly the all-clear this
 * layer must not give. It then stands out in the diagram, and that is the
 * intention.
 */
export function fromInvariantViolations(
  violations: readonly ModelingViolationLike[],
): readonly GrcValidationFinding[] {
  return violations.map((violation) => {
    const severity =
      INVARIANT_SEVERITY[violation.code as InvariantCode] ?? "error";
    const finding: {
      rule: string;
      severity: GrcValidationFinding["severity"];
      message: string;
      elementId?: string;
    } = {
      rule: violation.code,
      severity,
      message: violation.message,
    };
    if (violation.elementId !== undefined) {
      finding.elementId = violation.elementId;
    }
    return finding;
  });
}

/**
 * Findings of the document checker (`src/verify/invariants.ts`).
 *
 * That checker already carries its own two-way split (`severity: "error" |
 * "warning"`); here things are only renamed, not reassessed — two
 * classifications of the same rule in two places would be exactly the second
 * truth this audit argues against in many places.
 */
export function fromVerifyViolations(
  violations: readonly VerifyViolation[],
): readonly GrcValidationFinding[] {
  return violations.map((violation) => {
    const finding: {
      rule: string;
      severity: GrcValidationFinding["severity"];
      message: string;
      elementId?: string;
    } = {
      rule: violation.id,
      severity: violation.severity,
      message: violation.message,
    };
    if (violation.elementId !== undefined) {
      finding.elementId = violation.elementId;
    }
    return finding;
  });
}

/**
 * Findings of the lexical schema check (`src/verify/schema.ts`, OP-043).
 *
 * All four kinds are `warning`: the document is readable, referential
 * integrity is untouched, and an unknown attribute from a foreign extension
 * is not data loss. A finding without an `elementId` (the schema only knows
 * the line) gets **no** invented assignment — it stays without an element
 * and is drawn on no shape; the line is in the message.
 */
export function fromSchemaFindings(
  findings: readonly SchemaFinding[],
): readonly GrcValidationFinding[] {
  return findings.map((schemaFinding) => {
    const finding: {
      rule: string;
      severity: GrcValidationFinding["severity"];
      message: string;
      elementId?: string;
    } = {
      rule: schemaFinding.kind,
      severity: "warning",
      message: `${schemaFinding.detail} (line ${String(schemaFinding.line)})`,
    };
    if (schemaFinding.elementId !== undefined) {
      finding.elementId = schemaFinding.elementId;
    }
    return finding;
  });
}
