/// <reference lib="dom" />

/**
 * Test bench of the modelling layer.
 *
 * The rule of this test bench is the lesson of the spike: **after every
 * operation and after every undo the invariants run.** Not at the end of a
 * test, not by sampling — after every single one. A defect in step 3 that
 * shows up in step 7 is the normal case in this layer
 * (SPIKE-MESSUNG-MODEL §6); only a check after every step shows *which* step
 * it was.
 *
 * {@link operate} turns that into a single call: execute operation → check →
 * undo → check → redo → check. That way every operation has the coverage the
 * acceptance demands without additional test code.
 */

import { installSvgPolyfills } from "../../draw/helpers/jsdom-svg";
import MoveModule from "diagram-js/lib/features/move/index.js";
import ResizeModule from "diagram-js/lib/features/resize/index.js";
import {
  ModelingSession,
  type ModelingSessionOptions,
} from "../../../src/modeling/session";
import { formatViolations } from "../../../src/modeling/invariants";

installSvgPolyfills();

/** A session with a container, as it would be created in the browser. */
export async function openSession(
  xml: string,
  options: ModelingSessionOptions = {},
): Promise<ModelingSession> {
  const container = document.createElement("div");
  container.style.width = "1200px";
  container.style.height = "800px";
  document.body.appendChild(container);

  const session = new ModelingSession({
    container,
    additionalModules: [MoveModule, ResizeModule],
    ...options,
  });
  await session.importXml(xml);
  session.assertInvariants("after the import");
  return session;
}

export interface OperateOptions {
  /** Also check undo/redo. Default `true` — deviations must be justified. */
  readonly undo?: boolean;
  /** Assertion that must hold after the operation (before the undo). */
  readonly after?: () => void;
  /** Assertion that must hold after the undo. */
  readonly afterUndo?: () => void;
}

/**
 * Executes an operation and checks the invariants afterwards, after the undo
 * and after the redo.
 *
 * The return value is that of the operation — so created elements can be
 * reused without bypassing the check.
 */
export function operate<T>(
  session: ModelingSession,
  label: string,
  operation: () => T,
  options: OperateOptions = {},
): T {
  const result = operation();
  session.assertInvariants(`${label} — after the operation`);
  options.after?.();

  if (options.undo === false) return result;

  session.undo();
  session.assertInvariants(`${label} — after the undo`);
  options.afterUndo?.();

  session.redo();
  session.assertInvariants(`${label} — after the redo`);

  return result;
}

/**
 * Like {@link operate}, but permanently undoes the operation at the end.
 * For operations that would destroy the structure of the diagram for
 * subsequent checks.
 */
export function operateAndUndo<T>(
  session: ModelingSession,
  label: string,
  operation: () => T,
  options: OperateOptions = {},
): T {
  const result = operate(session, label, operation, options);
  session.undo();
  session.assertInvariants(`${label} — finally reverted`);
  return result;
}

/** Readable error message for expected violations (negative tests). */
export function describeViolations(session: ModelingSession): string {
  return formatViolations(session.checkInvariants());
}

/** All `flowNodeRef` ids of a lane. */
export function laneRefs(session: ModelingSession, laneId: string): string[] {
  const lane = session.shape(laneId).businessObject;
  const refs = lane["flowNodeRef"];
  if (!Array.isArray(refs)) return [];
  return refs
    .map((entry) => (entry as { id?: unknown }).id)
    .filter((id): id is string => typeof id === "string")
    .sort();
}

/** Ids of the `flowElements` of a semantic container. */
export function flowElementIds(container: {
  [key: string]: unknown;
}): string[] {
  const list = container["flowElements"];
  if (!Array.isArray(list)) return [];
  return list
    .map((entry) => (entry as { id?: unknown }).id)
    .filter((id): id is string => typeof id === "string");
}
