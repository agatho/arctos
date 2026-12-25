/// <reference lib="dom" />

/**
 * Keyboard operation of the editor — the standard this layer measures itself
 * against.
 *
 * Audit finding S14-10 recorded: in the legacy module there is **not a
 * single** keyboard handler across all six files. The viewer now has one
 * (`src/viewer/a11y.ts`): it *navigates*. What is built here is the
 * *editing* — creating, connecting, deleting, moving, labelling, setting
 * bendpoints, undoing. **A complete diagram must be buildable without a
 * mouse.**
 *
 * ## Why a listener of its own and not `features/keyboard`
 *
 * `diagram-js` ships `keyboard`; it binds to a node the application
 * specifies. This layer instead listens on `canvas.getContainer()`, for a
 * reason that carries the whole key map: the viewer listens on the **outer**
 * container. Events bubble from the SVG via `.djs-container` outwards —
 * whoever listens on the inside sees them **first**. The layering thus
 * follows by itself:
 *
 *   *editing* keys are handled here and stopped;
 *   *navigating* keys pass on untouched to the viewer.
 *
 * That is the technical implementation of the requirement "the navigation
 * key map stays identical, so that reading and editing feel the same" (plan
 * §4.2). Arrow keys on their own therefore still navigate; with `Shift` they
 * move.
 *
 * ## The key map
 *
 * | Key | Effect |
 * |---|---|
 * | `F6` / `Shift+F6` | Switch region: canvas ↔ palette |
 * | `F2` | Label of the focused element |
 * | `Del` / `Backspace` | Delete selection |
 * | `Shift+Arrow` | Move selection on the grid |
 * | `Shift+Alt+Arrow` | Move selection finely |
 * | `Ctrl+Shift+Arrow` | Make selection larger/smaller |
 * | `c` | Connect: cycle through targets, `Enter` connects |
 * | `m` | Place into another container: cycle through pools, lanes, subprocesses |
 * | `/` | Search in the diagram |
 * | `?` | Keyboard help |
 * | `r` | Change type (shape) or reattach edge start (edge) |
 * | `Shift+R` | Reattach edge end |
 * | `b` | Bendpoint mode on an edge |
 * | `g` | Toggle snapping to the grid |
 * | `Shift+F10`, `ContextMenu` | Open the context menu on the element |
 * | `Ctrl+Z` / `Ctrl+Y`, `Ctrl+Shift+Z` | undo / redo |
 * | `Ctrl+C` / `X` / `V` / `D` | copy / cut / paste / duplicate |
 * | `Ctrl+A` | select all |
 * | `Ctrl+Shift+A` | everything in the container of the focused element (OP-032) |
 * | `Ctrl+Space` | add the focused element to the selection |
 * | `Shift+Space` | range from the anchor to the focused element (OP-032) |
 * | `h` / `l` / `s` | hand, lasso, space tool on and off (OP-031) |
 * | `o` / `Shift+O` | open / leave level (OP-018; handled by the viewer) |
 * | `Escape` | Cancel mode or menu |
 *
 * Each of these actions reports its result to the live region — the
 * announcement is not here but in the service that performs the action, so
 * that the mouse path and the keyboard path say the same sentence.
 */

import type { EditorAnnouncer } from "./announce";
import type { AlignDistribute } from "./AlignDistribute";
import type { BendpointEditing } from "./BendpointEditing";
import type { EditorConfiguration } from "./config";
import type { ConnectMode } from "./ConnectMode";
import type { ContainerMode } from "./ContainerMode";
import type { DiagramFind } from "./Find";
import type { KeyboardHelp } from "./KeyboardHelp";
import type { ArctosContextPadProvider } from "./ContextPadProvider";
import type { BpmnCopyPaste } from "./CopyPaste";
import type { LabelEditing } from "./LabelEditing";
import type { PaletteChrome } from "./PaletteChrome";
import type { ReplaceMenu } from "./ReplaceMenu";
import type { ResizeBehavior } from "./ResizeBehavior";
import type { EditorTools } from "./Tools";
import type { RangeSelection } from "./RangeSelection";
import { describe } from "./ElementCreation";
import { textFrom, type BpmnText } from "../i18n/text";
import { focusDiagram, isTextInput } from "./dom";
import type {
  BpmnConnection,
  BpmnElement,
  BpmnShape,
  CanvasLike,
  CommandStackLike,
  ElementRegistryLike,
  EventBusLike,
  ModelingLike,
  SelectionLike,
} from "./types";
import { visibleElements } from "./visibility";

/** Regions of the DOM whose keys belong to the respective component. */
const OWNED_BY_OTHERS =
  ".djs-palette, .djs-context-pad, .arctos-bpmn-replace-menu, .arctos-bpmn-label-editing";

interface ContextPadLike {
  open(target: BpmnElement | BpmnElement[], force?: boolean): void;
  close(): void;
  isOpen(target?: BpmnElement | BpmnElement[]): boolean;
}

interface InjectorLike {
  get<T>(name: string, strict?: boolean): T | null;
}

/** State of the bendpoint mode. */
interface BendpointState {
  readonly connection: BpmnConnection;
  index: number;
}

export class EditorKeyboard {
  static $inject = [
    "eventBus",
    "canvas",
    "injector",
    "elementRegistry",
    "selection",
    "modeling",
    "commandStack",
    "editorConfig",
    "editorAnnouncer",
  ];

  private readonly onKeyDown: (event: KeyboardEvent) => void;
  /** Keys that land on the canvas's focus host instead of the container. */
  private readonly onHostKeyDown: (event: KeyboardEvent) => void;
  private bendpointState: BendpointState | null = null;
  private destroyed = false;
  private readonly text: BpmnText;

  constructor(
    eventBus: EventBusLike,
    private readonly canvas: CanvasLike,
    private readonly injector: InjectorLike,
    private readonly elementRegistry: ElementRegistryLike,
    private readonly selection: SelectionLike,
    private readonly modeling: ModelingLike,
    private readonly commandStack: CommandStackLike,
    private readonly config: EditorConfiguration,
    private readonly announcer: EditorAnnouncer,
  ) {
    this.text = textFrom(injector);
    this.onKeyDown = (event) => {
      this.handle(event);
    };
    canvas.getContainer().addEventListener("keydown", this.onKeyDown);

    // [WAVE-6C · 2026-09-08] The second half of the path — the key press that
    // never reaches the container at all.
    //
    // The canvas's tab stop sits on an ANCESTOR of `canvas.getContainer()`:
    // `GraphA11y` (`viewer/a11y.ts`) puts it on the outer `<div>`, and that
    // is exactly why `focusDiagram` searches for it upwards. But a `keydown`
    // bubbles up, not down — a key press by a user whose focus is on that
    // `<div>` never reached the listener on the container. Measured in the
    // browser at `f512c704`: connect mode active, target announced ("Target
    // 1 of 1: Task Task_1"), `Enter` without any effect. The unit tests send
    // their events directly to the container and could not see this.
    //
    // The host cannot be known yet at construction time — `GraphA11y` only
    // runs after the import —, so instead of binding to a node, the document
    // listener checks whether the target is the FOCUS HOST of this canvas: an
    // ancestor of the container with its own `tabindex`. `body` and `html`
    // have none and are therefore not picked up; keys from the rest of the
    // page remain untouched.
    this.onHostKeyDown = (event) => {
      // Only while a mode is actually waiting for keys. Otherwise arrow
      // keys, `Enter` and `Escape` still belong to the accessibility layer,
      // and the fix would no longer be the fix of ONE defect.
      if (!this.modeActive()) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const container = this.canvas.getContainer();
      // From the container itself: the listener there already has it.
      if (container.contains(target)) return;
      if (!target.contains(container)) return;
      if (!target.hasAttribute("tabindex")) return;
      this.handle(event);
    };
    // `capture: true`. The listener must run BEFORE that of the
    // accessibility layer: `GraphA11y` (`viewer/a11y.ts:129`) hangs on the
    // same outer `<div>` and ends `Enter`, `Escape` and the arrow keys with
    // `event.stopPropagation()` (`a11y.ts:346`). In the bubbling phase,
    // therefore, nothing arrived here — measured: the listener was never
    // called. When the mode takes effect, `handle` in turn calls
    // `stopPropagation`, so that the accessibility layer does not interpret
    // the consumed key a second time.
    canvas
      .getContainer()
      .ownerDocument.addEventListener("keydown", this.onHostKeyDown, true);
    eventBus.on("diagram.destroy", () => {
      this.destroy();
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    const container = this.canvas.getContainer();
    container.removeEventListener("keydown", this.onKeyDown);
    container.ownerDocument.removeEventListener(
      "keydown",
      this.onHostKeyDown,
      true,
    );
  }

  /** The bendpoint mode — for tests and announcements. */
  bendpointMode(): BendpointState | null {
    return this.bendpointState;
  }

  // -------------------------------------------------------------------------
  // Dispatch
  // -------------------------------------------------------------------------

  /**
   * Handles a key press. Public, because a test checks the interaction via
   * real events and a caller should be able to hook it up to a toolbar of
   * its own.
   *
   * `true` means: handled and stopped.
   */
  handle(event: KeyboardEvent): boolean {
    if (this.destroyed || !this.config.editable) return false;
    if (isTextInput(event.target)) return false;
    const target = event.target;
    const elsewhere =
      target instanceof Element && target.closest(OWNED_BY_OTHERS) !== null;

    // `F6` is the **only** key that has to work everywhere: it switches the
    // region, and a region switch that only works in one direction traps a
    // keyboard user in the palette.
    if (event.key === "F6") {
      const handled = this.cycleRegion(event.shiftKey);
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      }
      return handled;
    }
    if (elsewhere) return false;

    const handled =
      this.handleModes(event) ||
      this.handleCommands(event) ||
      this.handleActions(event);
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
    return handled;
  }

  // -------------------------------------------------------------------------
  // Modes (connecting, bendpoints) take precedence
  // -------------------------------------------------------------------------

  /**
   * Is a mode currently waiting for keys?
   *
   * [WAVE-6C · 2026-09-08] Only then does the bridge in the constructor reach
   * for the focus host. The enumeration is the same as in
   * {@link handleModes} — what takes precedence there is the condition here.
   */
  private modeActive(): boolean {
    if (this.destroyed || !this.config.editable) return false;
    if (this.bendpointState) return true;
    if (this.service<EditorTools>("editorTools")?.active() != null) return true;
    if (this.service<ConnectMode>("connectMode")?.isActive() === true)
      return true;
    if (this.service<ContainerMode>("containerMode")?.isActive() === true)
      return true;
    return false;
  }

  private handleModes(event: KeyboardEvent): boolean {
    // [ARCTOS-FULL-2026-08-31 · OP-031] An active tool takes precedence over
    // everything else — that is the meaning of "tool": while it is on, the
    // keys mean something different. Without this precedence the state would
    // merely be an indicator.
    const tools = this.service<EditorTools>("editorTools");
    const activeTool = tools?.active() ?? null;
    if (activeTool !== null) {
      if (event.key === "Escape") {
        tools?.cancel();
        return true;
      }
      if (activeTool === "space" && !event.ctrlKey && !event.metaKey) {
        const delta = arrowDelta(
          event.key,
          event.altKey ? this.config.fineStep : this.config.gridStep,
        );
        if (delta) {
          const shape = this.focused() as BpmnShape | undefined;
          if (!shape || typeof shape.width !== "number") {
            this.announcer.reject(
              this.text.t("editor.keyboard.spaceNeedsOrigin"),
            );
            return true;
          }
          tools?.makeSpace(shape, delta);
          return true;
        }
      }
    }

    const connectMode = this.service<ConnectMode>("connectMode");
    if (connectMode?.isActive()) {
      switch (event.key) {
        case "ArrowRight":
        case "ArrowDown":
          connectMode.step(1);
          return true;
        case "ArrowLeft":
        case "ArrowUp":
          connectMode.step(-1);
          return true;
        case "Enter":
          connectMode.confirm();
          return true;
        case "Escape":
          connectMode.cancel();
          return true;
        default:
          return false;
      }
    }

    // The container change uses the **same** keys as connecting. That is
    // neither coincidence nor thrift: both modes ask the same question
    // ("which one of these?"), and whoever knows one should not have to
    // learn the other afresh.
    const containerMode = this.service<ContainerMode>("containerMode");
    if (containerMode?.isActive()) {
      switch (event.key) {
        case "ArrowRight":
        case "ArrowDown":
          containerMode.step(1);
          return true;
        case "ArrowLeft":
        case "ArrowUp":
          containerMode.step(-1);
          return true;
        case "Enter":
          containerMode.confirm();
          return true;
        case "Escape":
          containerMode.cancel();
          return true;
        default:
          return false;
      }
    }

    const help = this.service<KeyboardHelp>("keyboardHelp");
    if (help?.isOpen() && event.key === "Escape") {
      help.close();
      return true;
    }

    const menu = this.service<ReplaceMenu>("replaceMenu");
    if (menu?.isOpen() && event.key === "Escape") {
      menu.close(true);
      return true;
    }

    const state = this.bendpointState;
    if (state) {
      return this.handleBendpointMode(event, state);
    }
    return false;
  }

  private handleBendpointMode(
    event: KeyboardEvent,
    state: BendpointState,
  ): boolean {
    const bendpoints = this.service<BendpointEditing>("bendpointEditing");
    if (!bendpoints) return false;
    const step = event.altKey ? this.config.fineStep : this.config.gridStep;

    if (event.key === "Escape") {
      this.bendpointState = null;
      this.announcer.announce(this.text.t("editor.keyboard.bendpointsEnded"));
      return true;
    }
    if (event.key === "Insert" || event.key === "+") {
      const index = bendpoints.add(state.connection);
      if (index >= 0) state.index = index;
      return true;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      if (bendpoints.remove(state.connection, state.index)) {
        state.index = Math.max(0, state.index - 1);
        if (bendpoints.count(state.connection) === 0) {
          this.bendpointState = null;
          this.announcer.announce(
            this.text.t("editor.keyboard.bendpointsEnded"),
          );
        }
      }
      return true;
    }
    const delta = arrowDelta(event.key, step);
    if (delta) {
      if (event.shiftKey) {
        bendpoints.move(state.connection, state.index, delta);
      } else {
        const count = bendpoints.count(state.connection);
        if (count === 0) return true;
        const direction = delta.x + delta.y > 0 ? 1 : -1;
        state.index = (state.index + direction + count) % count;
        const point = bendpoints.bendpoints(state.connection)[state.index];
        this.announcer.announce(
          this.text.t("editor.keyboard.bendpointAt", {
            index: state.index + 1,
            count,
            x: Math.round(point?.x ?? 0),
            y: Math.round(point?.y ?? 0),
          }),
        );
      }
      return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // Commands with the Control key
  // -------------------------------------------------------------------------

  private handleCommands(event: KeyboardEvent): boolean {
    const command = event.ctrlKey || event.metaKey;
    if (!command) return false;
    const key = event.key.toLowerCase();

    if (key === "z" && !event.shiftKey) {
      this.undo();
      return true;
    }
    if (key === "y" || (key === "z" && event.shiftKey)) {
      this.redo();
      return true;
    }
    if (key === "c") {
      this.service<BpmnCopyPaste>("bpmnCopyPaste")?.copy();
      return true;
    }
    if (key === "x") {
      this.service<BpmnCopyPaste>("bpmnCopyPaste")?.cut();
      return true;
    }
    if (key === "v") {
      this.service<BpmnCopyPaste>("bpmnCopyPaste")?.paste();
      return true;
    }
    if (key === "d") {
      this.service<BpmnCopyPaste>("bpmnCopyPaste")?.duplicate();
      return true;
    }
    if (key === "a") {
      // [ARCTOS-FULL-2026-08-31 · OP-032] `Ctrl+Shift+A` is "everything in
      // this lane" — the case B1 §7.11 names as missing. It deliberately
      // stands next to `Ctrl+A` and not instead of it: both questions occur,
      // and whoever means the container should not have to select everything
      // first and then deselect.
      if (event.shiftKey) {
        this.service<RangeSelection>("rangeSelection")?.selectContainer(
          this.focused(),
        );
        return true;
      }
      this.selectAll();
      return true;
    }
    if (event.key === " ") {
      this.extendSelection();
      return true;
    }
    // Ctrl/Alt + arrows belong to the viewer (panning the canvas) — except
    // with Shift, which means resizing.
    if (event.shiftKey) {
      const delta = arrowDelta(event.key, this.config.gridStep);
      if (delta) {
        this.resizeSelection(delta);
        return true;
      }
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // Editing without the Control key
  // -------------------------------------------------------------------------

  private handleActions(event: KeyboardEvent): boolean {
    if (event.ctrlKey || event.metaKey) return false;

    if (event.key === "F6") {
      return this.cycleRegion(event.shiftKey);
    }
    if (event.key === "F2") {
      const element = this.focused();
      if (!element) {
        this.announcer.reject(this.text.t("editor.keyboard.noElementSelected"));
        return true;
      }
      this.service<LabelEditing>("labelEditing")?.activate(element);
      return true;
    }
    if (event.key === "Delete" || event.key === "Backspace") {
      this.deleteSelection();
      return true;
    }
    if (event.key === "F10" && event.shiftKey) {
      return this.openContextPad();
    }
    // [ARCTOS-FULL-2026-08-31 · OP-032] `Shift+Space` spans the range from
    // the anchor to here — the keyboard form of "click, then Shift-click
    // somewhere else".
    if (event.key === " " && event.shiftKey) {
      this.service<RangeSelection>("rangeSelection")?.extendRange(
        this.focused(),
      );
      return true;
    }
    if (event.key === "ContextMenu") {
      return this.openContextPad();
    }
    if (event.shiftKey && event.key.length > 1) {
      const delta = arrowDelta(
        event.key,
        event.altKey ? this.config.fineStep : this.config.gridStep,
      );
      if (delta) {
        this.moveSelection(delta);
        return true;
      }
    }

    // Single keys. They only apply when no modifiers are involved —
    // otherwise they collide with the browser shortcuts.
    if (event.altKey) return false;
    switch (event.key) {
      case "c":
      case "C":
        return this.startConnect();
      case "r":
        return this.startReplaceOrReconnect(false);
      case "R":
        return this.startReplaceOrReconnect(true);
      case "m":
      case "M":
        return this.startContainerMode();
      case "/":
        this.service<DiagramFind>("diagramFind")?.open();
        return true;
      case "?":
        this.service<KeyboardHelp>("keyboardHelp")?.toggle();
        return true;
      case "b":
      case "B":
        return this.startBendpointMode();
      case "g":
      case "G":
        this.service<AlignDistribute>("alignDistribute")?.toggleGrid();
        return true;
      // [ARCTOS-FULL-2026-08-31 · OP-031] The three tools. The same keys as
      // in every BPMN tool (H, L, S), so that nobody has to relearn.
      case "h":
      case "H":
        this.service<EditorTools>("editorTools")?.toggle("hand");
        return true;
      case "l":
      case "L":
        this.service<EditorTools>("editorTools")?.toggle("lasso");
        return true;
      case "s":
      case "S":
        this.service<EditorTools>("editorTools")?.toggle("space");
        return true;
      default:
        return false;
    }
  }

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------

  undo(): void {
    if (!this.commandStack.canUndo()) {
      this.announcer.reject(this.text.t("editor.keyboard.nothingToUndo"));
      return;
    }
    this.commandStack.undo();
    this.announcer.announce(this.text.t("editor.keyboard.undone"));
  }

  redo(): void {
    if (!this.commandStack.canRedo()) {
      this.announcer.reject(this.text.t("editor.keyboard.nothingToRedo"));
      return;
    }
    this.commandStack.redo();
    this.announcer.announce(this.text.t("editor.keyboard.redone"));
  }

  /** Delete — the same path the context menu takes. */
  deleteSelection(): void {
    const elements = this.selectionOrFocus();
    if (elements.length === 0) {
      this.announcer.reject(this.text.t("editor.keyboard.nothingSelected"));
      return;
    }
    const pad = this.service<ArctosContextPadProvider>("contextPadProvider");
    if (pad) {
      pad.remove(elements);
      return;
    }
    this.modeling.removeElements(elements);
    this.selection.select(null);
    this.announcer.announce(
      this.text.count("editor.keyboard.deleted", elements.length),
    );
  }

  /** Move the selection on the grid. */
  moveSelection(delta: { x: number; y: number }): void {
    const shapes = this.selectionOrFocus().filter(
      (element) =>
        typeof (element as BpmnShape).width === "number" &&
        (element as BpmnShape).labelTarget === undefined,
    );
    if (shapes.length === 0) {
      this.announcer.reject(this.text.t("editor.keyboard.noShapeSelected"));
      return;
    }
    // `moveElements` and not `moveShape`: labels and attachers hang on the
    // composite command (STUFE2-A1 §7, point 7). The wrong call would leave
    // the label behind at the old position.
    this.modeling.moveElements(shapes, delta);
    const first = shapes[0] as BpmnShape | undefined;
    this.announcer.announce(
      shapes.length === 1 && first
        ? this.text.t("editor.keyboard.movedTo", {
            element: describe(first, this.text),
            x: Math.round(first.x),
            y: Math.round(first.y),
          })
        : this.text.t("editor.keyboard.movedBy", {
            n: shapes.length,
            dx: delta.x,
            dy: delta.y,
          }),
    );
  }

  /** Make the selection larger or smaller (bottom-right corner). */
  resizeSelection(delta: { x: number; y: number }): void {
    const resize = this.service<ResizeBehavior>("resizeBehavior");
    const shape = this.selectionOrFocus()[0] as BpmnShape | undefined;
    if (!resize || !shape || typeof shape.width !== "number") {
      this.announcer.reject(this.text.t("editor.keyboard.noShapeSelected"));
      return;
    }
    resize.resizeBy(shape, "se", delta);
  }

  /** Start connect mode. */
  startConnect(): boolean {
    const element = this.focused();
    if (!element) {
      this.announcer.reject(this.text.t("editor.keyboard.noElementSelected"));
      return true;
    }
    this.service<ConnectMode>("connectMode")?.start(element);
    return true;
  }

  /**
   * Start the container change — the gap from `STUFE2-B1-EDITOR.md` §7.
   *
   * Unlike connecting, the **whole selection** counts here: placing several
   * activities into a lane together is the normal case when tidying up a
   * pool diagram, and moving them one by one would leave the diagram, in
   * between, in a state the invariants rightly complain about.
   */
  startContainerMode(): boolean {
    const elements = this.selectionOrFocus();
    if (elements.length === 0) {
      this.announcer.reject(this.text.t("editor.keyboard.noElementSelected"));
      return true;
    }
    this.service<ContainerMode>("containerMode")?.start(elements);
    return true;
  }

  private startReplaceOrReconnect(useEnd: boolean): boolean {
    const element = this.focused();
    if (!element) {
      this.announcer.reject(this.text.t("editor.keyboard.noElementSelected"));
      return true;
    }
    if (Array.isArray((element as BpmnConnection).waypoints)) {
      this.service<ConnectMode>("connectMode")?.startReconnect(
        element as BpmnConnection,
        useEnd ? "target" : "source",
      );
      return true;
    }
    this.service<ReplaceMenu>("replaceMenu")?.openFor(element as BpmnShape);
    return true;
  }

  private startBendpointMode(): boolean {
    const element = this.focused();
    const bendpoints = this.service<BendpointEditing>("bendpointEditing");
    if (!element || !Array.isArray((element as BpmnConnection).waypoints)) {
      this.announcer.reject(
        this.text.t("editor.keyboard.bendpointsOnlyOnEdges"),
      );
      return true;
    }
    if (!bendpoints) return true;
    const connection = element as BpmnConnection;
    if (bendpoints.count(connection) === 0) {
      const index = bendpoints.add(connection);
      if (index < 0) return true;
      this.bendpointState = { connection, index };
    } else {
      this.bendpointState = { connection, index: 0 };
      this.announcer.announce(
        this.text.count(
          "editor.keyboard.bendpointMode",
          bendpoints.count(connection),
          { element: describe(connection, this.text) },
        ),
      );
    }
    return true;
  }

  private openContextPad(): boolean {
    const elements = this.selectionOrFocus();
    if (elements.length === 0) {
      this.announcer.reject(this.text.t("editor.keyboard.noElementSelected"));
      return true;
    }
    const pad = this.injector.get<ContextPadLike>("contextPad", false);
    if (!pad) return true;
    pad.open(
      elements.length === 1 ? (elements[0] as BpmnElement) : elements,
      true,
    );
    const node = this.canvas
      .getContainer()
      .querySelector<HTMLElement>(".djs-context-pad button.entry");
    if (node) {
      node.tabIndex = 0;
      node.focus();
    }
    this.announcer.announce(this.text.t("editor.keyboard.contextPadOpened"));
    return true;
  }

  private cycleRegion(backwards: boolean): boolean {
    const palette = this.service<PaletteChrome>("paletteChrome");
    if (!palette) return false;
    const active = this.canvas.getContainer().ownerDocument.activeElement;
    const inPalette =
      active instanceof Element && active.closest(".djs-palette") !== null;
    if (inPalette || backwards) {
      focusDiagram(this.canvas.getContainer());
      this.announcer.announce(this.text.t("editor.keyboard.canvasRegion"));
      return true;
    }
    if (palette.focus()) return true;
    focusDiagram(this.canvas.getContainer());
    return true;
  }

  private selectAll(): void {
    // [ARCTOS-FULL-2026-08-31 · OP-033] `visibleElements` instead of
    // `getAll()`: the children of a collapsed subprocess remain in the
    // registry. Selecting them as well meant that `Del` hit more than looked
    // selected — and that the announcement gave a number that matched
    // nothing on the screen.
    const all = visibleElements(this.elementRegistry).filter(
      (element) =>
        element.parent !== undefined &&
        (element as BpmnShape).labelTarget === undefined,
    );
    this.selection.select(all);
    this.announcer.announce(
      this.text.count("editor.keyboard.selectedAll", all.length),
    );
  }

  private extendSelection(): void {
    const element = this.focusedFromDom();
    if (!element) {
      this.announcer.reject(this.text.t("editor.keyboard.noElementFocused"));
      return;
    }
    if (this.selection.isSelected(element)) {
      this.selection.deselect(element);
      this.announcer.announce(
        this.text.t("editor.keyboard.removedFromSelection", {
          element: describe(element, this.text),
          n: this.selection.get().length,
        }),
      );
      return;
    }
    this.selection.select(element, true);
    this.announcer.announce(
      this.text.t("editor.keyboard.addedToSelection", {
        element: describe(element, this.text),
        n: this.selection.get().length,
      }),
    );
  }

  // -------------------------------------------------------------------------

  /**
   * The element an action refers to.
   *
   * **Focus before selection** — that is the order the plan prescribes
   * ("selection ≠ focus", §4.2). Whoever has moved onto an element with the
   * arrow keys and presses `F2` means that one, not the last selected one.
   */
  focused(): BpmnElement | undefined {
    return this.focusedFromDom() ?? this.selection.get()[0];
  }

  private focusedFromDom(): BpmnElement | undefined {
    const active = this.canvas.getContainer().ownerDocument.activeElement;
    if (!(active instanceof Element)) return undefined;
    const node = active.closest("[data-element-id]");
    const id = node?.getAttribute("data-element-id");
    if (!id) return undefined;
    return this.elementRegistry.get(id);
  }

  private selectionOrFocus(): BpmnElement[] {
    const selected = this.selection.get();
    if (selected.length > 0) return selected;
    const focused = this.focused();
    return focused ? [focused] : [];
  }

  private service<T>(name: string): T | null {
    return this.injector.get<T>(name, false);
  }
}

export default EditorKeyboard;

/** Arrow key → offset. `null` if it was not an arrow key. */
export function arrowDelta(
  key: string,
  step: number,
): { x: number; y: number } | null {
  switch (key) {
    case "ArrowLeft":
      return { x: -step, y: 0 };
    case "ArrowRight":
      return { x: step, y: 0 };
    case "ArrowUp":
      return { x: 0, y: -step };
    case "ArrowDown":
      return { x: 0, y: step };
    default:
      return null;
  }
}
