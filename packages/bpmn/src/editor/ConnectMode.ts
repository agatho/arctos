/// <reference lib="dom" />

/**
 * Connecting without a mouse — and reconnecting an existing edge.
 *
 * `diagram-js` ships `features/connect`; that is a **drag operation**. A drag
 * cannot be reproduced without a pointing device, and an editor in which you
 * can create elements but not connect them is not an editor. This mode
 * replaces the drag with three steps that any keyboard can do:
 *
 *   1. choose the source (the selection), start the mode;
 *   2. page through the **permitted** targets with `←`/`→` — permitted means:
 *      `rules.allowed("connection.create", …)` says yes, and does so for
 *      *each* offered target individually, so that no edge is ever offered
 *      that the rules would then reject;
 *   3. `Enter` connects, `Escape` cancels.
 *
 * The order of the targets is the distance to the source, with reading order
 * as the tie-breaker. It is therefore **stable** — the same source offers the
 * same order, even after an undo.
 *
 * The same mechanism carries reconnecting (`connection.reconnect`): there the
 * source is the edge, and the question is which element may be the new start
 * or the new end.
 */

import { getTypeLabel } from "../draw/semantic";
import type { EditorAnnouncer } from "./announce";
import { focusDiagram } from "./dom";
import { describe } from "./ElementCreation";
import { DEFAULT_BPMN_TEXT, textFrom, type BpmnText } from "../i18n/text";
import type {
  BpmnConnection,
  BpmnElement,
  BpmnShape,
  CanvasLike,
  ElementRegistryLike,
  EventBusLike,
  ModelingLike,
  Point,
  RulesLike,
  SelectionLike,
} from "./types";
import { visibleElements } from "./visibility";

export const CANDIDATE_MARKER = "arctos-connect-candidate";

type Mode =
  | { kind: "connect"; source: BpmnElement }
  | { kind: "reconnect"; connection: BpmnConnection; end: "source" | "target" };

interface ActiveMode {
  readonly mode: Mode;
  readonly candidates: readonly BpmnElement[];
  index: number;
}

export class ConnectMode {
  static $inject = [
    "eventBus",
    "canvas",
    "elementRegistry",
    "rules",
    "modeling",
    "selection",
    "editorAnnouncer",
    "injector",
  ];

  private active: ActiveMode | null = null;
  private readonly text: BpmnText;

  constructor(
    eventBus: EventBusLike,
    private readonly canvas: CanvasLike,
    private readonly elementRegistry: ElementRegistryLike,
    private readonly rules: RulesLike,
    private readonly modeling: ModelingLike,
    private readonly selection: SelectionLike,
    private readonly announcer: EditorAnnouncer,
    injector?: { get<T>(name: string, strict?: boolean): T | null },
  ) {
    this.text = textFrom(injector);
    eventBus.on(["diagram.clear", "diagram.destroy"], () => {
      this.reset();
    });
  }

  isActive(): boolean {
    return this.active !== null;
  }

  /** The target currently offered — for tests and for the announcement. */
  current(): BpmnElement | undefined {
    const active = this.active;
    return active ? active.candidates[active.index] : undefined;
  }

  candidates(): readonly BpmnElement[] {
    return this.active?.candidates ?? [];
  }

  // -------------------------------------------------------------------------

  /** Start connect mode for a source. */
  start(source: BpmnElement): boolean {
    const candidates = this.sortByDistance(
      source,
      // [ARCTOS-FULL-2026-08-31 · OP-033] A target the user cannot see is not
      // one they can want to choose — and the edge would run straight into a
      // collapsed subprocess.
      visibleElements(this.elementRegistry).filter(
        (target) =>
          target !== source &&
          isConnectable(target) &&
          isAllowed(
            this.rules.allowed("connection.create", { source, target }),
          ),
      ),
    );
    return this.begin({ kind: "connect", source }, candidates, () =>
      this.text.t("editor.connect.started", {
        source: describe(source, this.text),
        count: this.text.count("editor.connect.targets", candidates.length),
      }),
    );
  }

  /** Reconnect an existing edge at one end. */
  startReconnect(
    connection: BpmnConnection,
    end: "source" | "target",
  ): boolean {
    const other = end === "source" ? connection.target : connection.source;
    const candidates = this.sortByDistance(
      connection,
      visibleElements(this.elementRegistry).filter((element) => {
        // [ARCTOS-FULL-2026-08-31 · OP-033] as in `start()`.
        if (!isConnectable(element)) return false;
        if (element === other) return false;
        const source = end === "source" ? element : connection.source;
        const target = end === "source" ? connection.target : element;
        if (!source || !target) return false;
        if (
          element === (end === "source" ? connection.source : connection.target)
        ) {
          return false;
        }
        return isAllowed(
          this.rules.allowed("connection.reconnect", {
            connection,
            source,
            target,
          }),
        );
      }),
    );
    return this.begin({ kind: "reconnect", connection, end }, candidates, () =>
      this.text.t(
        end === "source"
          ? "editor.connect.reconnectSourceStarted"
          : "editor.connect.reconnectTargetStarted",
        {
          connection: describe(connection, this.text),
          count: this.text.count("editor.connect.targets", candidates.length),
        },
      ),
    );
  }

  private begin(
    mode: Mode,
    candidates: readonly BpmnElement[],
    message: () => string,
  ): boolean {
    this.reset();
    if (candidates.length === 0) {
      this.announcer.reject(
        mode.kind === "connect"
          ? this.text.t("editor.connect.noTargets", {
              source: describe(mode.source, this.text),
            })
          : this.text.t("editor.connect.noReconnectTargets"),
      );
      return false;
    }
    this.active = { mode, candidates, index: 0 };
    this.mark(true);
    // [WAVE-6C · 2026-09-08] Focus must be on the canvas.
    //
    // This mode is operated with `←`/`→`/`Enter`, and `EditorKeyboard`
    // listens on the canvas container — but explicitly ignores everything
    // there that comes from `.djs-palette` or `.djs-context-pad`
    // (`OWNED_BY_OTHERS`). Whoever CLICKS "Connect" in the context menu
    // thereby leaves the focus exactly in the area whose keys the editor
    // deliberately does not process: the targets were marked and announced,
    // but neither arrow key nor `Enter` arrived. Measured at `f512c704` in
    // the E2E run: the task was marked as `arctos-connect-candidate` and
    // `Enter` created no edge — the mode could be started with the mouse
    // but not completed.
    //
    // The keyboard route (`c` on the canvas) loses nothing as a result: there
    // the focus is already on the canvas, and `focusDiagram` leaves it there.
    focusDiagram(this.canvas.getContainer());
    this.announcer.announce(`${message()} ${this.describeCurrent()}`);
    return true;
  }

  /** To the next (`1`) or previous (`-1`) target. */
  step(direction: 1 | -1): void {
    const active = this.active;
    if (!active) return;
    this.mark(false);
    active.index =
      (active.index + direction + active.candidates.length) %
      active.candidates.length;
    this.mark(true);
    this.announcer.announce(this.describeCurrent());
  }

  /** Carries out the connection or the reconnection respectively. */
  confirm(): BpmnElement | null {
    const active = this.active;
    if (!active) return null;
    const target = active.candidates[active.index];
    if (!target) return null;
    const mode = active.mode;
    this.reset();

    if (mode.kind === "connect") {
      const connection = this.modeling.connect(mode.source, target);
      this.selection.select(connection);
      this.announcer.announce(
        this.text.t("editor.connect.connected", {
          source: describe(mode.source, this.text),
          target: describe(target, this.text),
          connection: describe(connection, this.text),
        }),
      );
      return connection;
    }

    const docking = midOf(target);
    if (mode.end === "source") {
      this.modeling.reconnectStart(mode.connection, target, docking);
    } else {
      this.modeling.reconnectEnd(mode.connection, target, docking);
    }
    this.selection.select(mode.connection);
    this.announcer.announce(
      this.text.t(
        mode.end === "source"
          ? "editor.connect.reconnectedSource"
          : "editor.connect.reconnectedTarget",
        {
          connection: describe(mode.connection, this.text),
          target: describe(target, this.text),
        },
      ),
    );
    return mode.connection;
  }

  /** Cancels without changing anything. */
  cancel(): void {
    if (!this.active) return;
    this.reset();
    this.announcer.announce(this.text.t("editor.connect.cancelled"));
  }

  private reset(): void {
    this.mark(false);
    this.active = null;
  }

  private mark(on: boolean): void {
    const target = this.current();
    if (!target) return;
    try {
      if (on) this.canvas.addMarker(target, CANDIDATE_MARKER);
      else this.canvas.removeMarker(target, CANDIDATE_MARKER);
    } catch {
      // An element without graphics (not yet drawn) is not an error here.
    }
  }

  private describeCurrent(): string {
    const active = this.active;
    const target = this.current();
    if (!active || !target) return "";
    return this.text.t("editor.connect.current", {
      index: active.index + 1,
      total: active.candidates.length,
      target: describe(target, this.text),
    });
  }

  private sortByDistance(
    origin: BpmnElement,
    elements: readonly BpmnElement[],
  ): BpmnElement[] {
    const from = midOf(origin);
    return [...elements].sort((a, b) => {
      const pa = midOf(a);
      const pb = midOf(b);
      const da = (pa.x - from.x) ** 2 + (pa.y - from.y) ** 2;
      const db = (pb.x - from.x) ** 2 + (pb.y - from.y) ** 2;
      return da - db || pa.y - pb.y || pa.x - pb.x || a.id.localeCompare(b.id);
    });
  }
}

export default ConnectMode;

/** Centre point of a shape or an edge. */
export function midOf(element: BpmnElement): Point {
  const shape = element as BpmnShape;
  if (typeof shape.width === "number" && typeof shape.height === "number") {
    return { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
  }
  const waypoints = (element as BpmnConnection).waypoints;
  if (Array.isArray(waypoints) && waypoints.length > 0) {
    const index = Math.floor(waypoints.length / 2);
    return waypoints[index] ?? waypoints[0] ?? { x: 0, y: 0 };
  }
  return { x: 0, y: 0 };
}

function isConnectable(element: BpmnElement): boolean {
  const shape = element as BpmnShape;
  if (element.parent === undefined) return false;
  if (shape.labelTarget !== undefined) return false;
  if (typeof shape.width !== "number") return false;
  return true;
}

function isAllowed(result: unknown): boolean {
  if (result === true) return true;
  return (
    typeof result === "object" &&
    result !== null &&
    typeof (result as { type?: unknown }).type === "string"
  );
}

/** For the announcement only: type name of an edge. */
export function connectionTypeName(
  connection: BpmnConnection,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  const bo = connection.businessObject as { $type?: unknown };
  return getTypeLabel(
    typeof bo?.$type === "string" ? bo.$type : (connection.type ?? ""),
    text,
  );
}
