/**
 * Putting edges right again after a change of container.
 *
 * A node that is dragged into another pool or sub-process takes its edges
 * along — and **afterwards** they are wrong: according to BPMN 2.0 (§7.3,
 * §10) a sequence flow may only run within *one* container; between pools a
 * message flow belongs. Without adjustment, exactly what the invariant
 * checker warns about arises:
 *
 * ```
 * structure/sequence-flow-crosses-container @ Flow_K1:
 *   sequence flow connects Start_Kunde in Process_Kunde to Task_Kunde_Antrag
 *   in Process_Bank
 * ```
 *
 * And that is not a matter of looks: on export `moddle` writes the flow into
 * the `flowElements` of **one** process; the reader finds there a reference
 * to a node that this process does not contain, and silently discards it
 * (round-trip report, cause 2). In the picture the edge looks perfectly
 * correct.
 *
 * **What happens here.** After every `elements.move`, every edge attached to
 * a moved node is submitted to the rules (`connection.reconnect`). If it is
 * still permissible there, it stays untouched. If it is not, **the same**
 * rule function that decides when a new edge is drawn (`canConnect`) decides
 * what becomes of it:
 *
 *  - It proposes a different edge type — the normal case when changing
 *    between pools: the sequence flow becomes a `bpmn:MessageFlow`. The edge
 *    is replaced, its name goes with it.
 *  - It proposes nothing — for instance when dragging into an event
 *    sub-process, which must not be attached to any sequence flow. Then the
 *    edge is removed.
 *
 * Both run in `postExecuted`, i.e. **within** the same command execution: a
 * single Ctrl+Z undoes the drag and the edge rebuild together. A silent third
 * option — leaving the edge wrong — does not exist, and that is the whole
 * purpose of this file.
 */

import CommandInterceptor from "diagram-js/lib/command/CommandInterceptor.js";
import type EventBus from "diagram-js/lib/core/EventBus.js";
import { canConnect } from "../BpmnRules";
import type { BpmnConnection, BpmnElement, BpmnShape } from "../types";
import { boOf, isConnectionElement } from "../util";

interface ModelingLike {
  removeConnection(connection: BpmnConnection): void;
  connect(
    source: BpmnElement,
    target: BpmnElement,
    attrs?: Record<string, unknown>,
  ): BpmnConnection;
}

interface RulesLike {
  allowed(action: string, context: Record<string, unknown>): unknown;
}

/**
 * All edges that can be affected by a move.
 *
 * `MoveElementsHandler` puts the closure of the move in `context.closure`; it
 * already contains every incoming and outgoing edge. If it is missing (a
 * caller that assembles the command itself), the edges are read from the
 * moved shapes — the same result, only slower.
 */
export function affectedConnections(
  context: Record<string, unknown>,
): BpmnConnection[] {
  const closure = context["closure"] as
    { allConnections?: Record<string, BpmnConnection> } | undefined;
  const fromClosure = closure?.allConnections;
  if (fromClosure) return Object.values(fromClosure);

  const shapes = (context["shapes"] as BpmnShape[] | undefined) ?? [];
  const out = new Set<BpmnConnection>();
  for (const shape of shapes) {
    for (const connection of [
      ...(shape.incoming ?? []),
      ...(shape.outgoing ?? []),
    ]) {
      if (isConnectionElement(connection))
        out.add(connection as BpmnConnection);
    }
  }
  return [...out];
}

export class ConnectionBehavior extends CommandInterceptor {
  static $inject = ["eventBus", "modeling", "rules"];

  constructor(
    eventBus: EventBus,
    private readonly modeling: ModelingLike,
    private readonly rules: RulesLike,
  ) {
    super(eventBus);

    this.postExecuted(
      "elements.move",
      (event: { context?: Record<string, unknown> }) => {
        if (event.context) this.repair(event.context);
      },
    );
  }

  private repair(context: Record<string, unknown>): void {
    for (const connection of affectedConnections(context)) {
      const source = connection.source;
      const target = connection.target;
      if (!source || !target) continue;
      // The edge may already be gone by now (delete cascade of another
      // listener) — then there is nothing to repair.
      if (connection.parent === undefined) continue;

      const stillValid = this.rules.allowed("connection.reconnect", {
        connection,
        source,
        target,
      });
      if (stillValid !== false) continue;

      const suggestion = canConnect(source, target);
      const name = boOf(connection)?.["name"];

      this.modeling.removeConnection(connection);
      if (suggestion === false || suggestion === null || suggestion === true) {
        continue;
      }
      this.modeling.connect(source, target, {
        type: suggestion.type,
        ...(typeof name === "string" && name !== "" ? { name } : {}),
      });
    }
  }
}

export default ConnectionBehavior;
