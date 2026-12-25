/// <reference lib="dom" />

/**
 * Add, move and remove the bendpoints of an edge.
 *
 * `diagram-js` ships `features/bendpoints` — the handles, the dragging, moving
 * a whole segment and the snapping. That is used, not rebuilt (Plan §2.2).
 * What lives here is the **value-based** equivalent of the same actions: the
 * same changes, triggered without a pointing device and without a drag.
 *
 * Terms, because they are easily confused: `waypoints` **also** contains the
 * two docking points at source and target. A *bendpoint* is a waypoint in
 * between. All indices in this class count bendpoints, not waypoints —
 * otherwise every caller would have to account for the offset of one itself,
 * and that is exactly where edges come from whose docking point accidentally
 * lands in the middle of nowhere.
 *
 * The docking points therefore remain untouchable: they are set by the layouter
 * and by `CroppingConnectionDocking` and belong to the modelling layer.
 */

import type { EditorAnnouncer } from "./announce";
import { describe } from "./ElementCreation";
import { textFrom, type BpmnText } from "../i18n/text";
import type { BpmnConnection, ModelingLike, Point, RulesLike } from "./types";

export class BendpointEditing {
  static $inject = ["modeling", "rules", "editorAnnouncer", "injector"];

  private readonly text: BpmnText;

  constructor(
    private readonly modeling: ModelingLike,
    private readonly rules: RulesLike,
    private readonly announcer: EditorAnnouncer,
    injector?: { get<T>(name: string, strict?: boolean): T | null },
  ) {
    this.text = textFrom(injector);
  }

  /** Number of bendpoints (excluding the two docking points). */
  count(connection: BpmnConnection): number {
    return Math.max(0, connection.waypoints.length - 2);
  }

  /** The bendpoints as a copy. */
  bendpoints(connection: BpmnConnection): Point[] {
    return connection.waypoints.slice(1, -1).map((point) => ({ ...point }));
  }

  /**
   * Places a bendpoint in the middle of a segment.
   *
   * `segment` counts the stretches between the waypoints (0 = the first, from
   * the source's docking point). If omitted, the **longest** stretch is split
   * — that is the one where a bendpoint is most likely meant.
   *
   * Returns the index of the new bendpoint, or `-1` if nothing worked.
   */
  add(connection: BpmnConnection, segment?: number): number {
    if (!this.allowed(connection)) return -1;
    const waypoints = connection.waypoints;
    if (waypoints.length < 2) {
      this.announcer.reject(this.text.t("editor.bendpoints.noGeometry"));
      return -1;
    }
    const index = segment ?? longestSegment(waypoints);
    const from = waypoints[index];
    const to = waypoints[index + 1];
    if (!from || !to) {
      this.announcer.reject(this.text.t("editor.bendpoints.noSegment"));
      return -1;
    }
    const next = waypoints.map((point) => ({ x: point.x, y: point.y }));
    next.splice(index + 1, 0, {
      x: Math.round((from.x + to.x) / 2),
      y: Math.round((from.y + to.y) / 2),
    });
    this.modeling.updateWaypoints(connection, next);
    const bendpointIndex = index; // waypoint index+1 ⇒ bendpoint index
    this.announcer.announce(
      this.text.t("editor.bendpoints.added", {
        index: bendpointIndex + 1,
        total: this.count(connection),
        connection: describe(connection, this.text),
      }),
    );
    return bendpointIndex;
  }

  /** Moves bendpoint `index` by `delta`. */
  move(connection: BpmnConnection, index: number, delta: Point): boolean {
    if (!this.allowed(connection)) return false;
    const waypoints = connection.waypoints;
    const target = waypoints[index + 1];
    if (!target || index < 0 || index >= this.count(connection)) {
      this.announcer.reject(this.text.t("editor.bendpoints.noBendpoint"));
      return false;
    }
    const next = waypoints.map((point, position) =>
      position === index + 1
        ? { x: point.x + delta.x, y: point.y + delta.y }
        : { x: point.x, y: point.y },
    );
    this.modeling.updateWaypoints(connection, next);
    const moved = next[index + 1];
    this.announcer.announce(
      this.text.t("editor.bendpoints.moved", {
        index: index + 1,
        x: Math.round(moved?.x ?? 0),
        y: Math.round(moved?.y ?? 0),
      }),
    );
    return true;
  }

  /** Removes bendpoint `index`. */
  remove(connection: BpmnConnection, index: number): boolean {
    if (!this.allowed(connection)) return false;
    if (index < 0 || index >= this.count(connection)) {
      this.announcer.reject(this.text.t("editor.bendpoints.noBendpoint"));
      return false;
    }
    const next = connection.waypoints
      .map((point) => ({ x: point.x, y: point.y }))
      .filter((_, position) => position !== index + 1);
    this.modeling.updateWaypoints(connection, next);
    this.announcer.announce(
      this.text.t("editor.bendpoints.removed", {
        index: index + 1,
        remaining: remaining(this.count(connection), this.text),
      }),
    );
    return true;
  }

  /**
   * Asks the rules. `connection.updateWaypoints` is allowed across the board
   * in `src/modeling` — the rules are asked anyway, so that a later
   * restriction (say: nothing may be moved by hand on a generated edge) takes
   * effect here automatically.
   */
  private allowed(connection: BpmnConnection): boolean {
    const result = this.rules.allowed("connection.updateWaypoints", {
      connection,
    });
    if (result === false || result === null || result === undefined) {
      this.announcer.reject(
        this.text.t("editor.bendpoints.notEditable", {
          connection: describe(connection, this.text),
        }),
      );
      return false;
    }
    return true;
  }
}

export default BendpointEditing;

function longestSegment(waypoints: readonly Point[]): number {
  let best = 0;
  let bestLength = -1;
  for (let index = 0; index + 1 < waypoints.length; index += 1) {
    const from = waypoints[index];
    const to = waypoints[index + 1];
    if (!from || !to) continue;
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    if (length > bestLength) {
      bestLength = length;
      best = index;
    }
  }
  return best;
}

function remaining(count: number, text: BpmnText): string {
  if (count === 0) return text.t("editor.bendpoints.noneRemaining");
  return text.count("editor.bendpoints.remaining", count);
}
