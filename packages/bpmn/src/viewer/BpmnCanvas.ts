/// <reference lib="dom" />

import Diagram from "diagram-js";
import type Canvas from "diagram-js/lib/core/Canvas.js";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry.js";
import type EventBus from "diagram-js/lib/core/EventBus.js";
import type { ConnectionLike, ShapeLike } from "diagram-js/lib/core/Types.js";

import { buildScene, type Scene } from "../draw/scene";
import {
  planeIndexFor,
  planeLabel,
  planePath,
  planesOf,
  type PlaneInfo,
} from "../draw/planes";
import { renderScene, toSvgString } from "../draw/StaticRenderer";
import type {
  BpmnConnection,
  BpmnRendererConfig,
  BpmnShape,
  ModdleElement,
} from "../draw/types";
import { editorModulesFor, type DiagramModule } from "../editor/modules";
import type { EditorChrome, EditorConfig } from "../editor/types";
import type { BpmnImporter } from "../modeling/importer";
import {
  BPMN_TEXT_SERVICE,
  createBpmnText,
  type BpmnText,
  type BpmnTranslate,
} from "../i18n/text";
import { GraphA11y } from "./a11y";
import { isEditable, type BpmnCanvasMode } from "./modules";
import { buildGraphOrder, type GraphOrder } from "./order";
import {
  buildTextAlternative,
  type TextAlternativeModel,
} from "./TextAlternative";

/**
 * One component, three modes (plan §2.4).
 *
 * `read` is **not** a second implementation but the same setup without the
 * editing modules — the mode alone determines the module list at the
 * `didi` bootstrap. That way a diagram in the employee portal looks
 * pixel-identical to the one in the editor; there is no second shape language
 * any more.
 *
 * **The mode alone decides the module list.** `read` and `review` simply do
 * not register the editing modules; `edit` additionally gets the modelling
 * layer (`src/modeling`) and the interaction layer (`src/editor`) via
 * {@link editorModulesFor}. There is still **one** component and **one**
 * truth about the mode — no second component for the editor.
 *
 * The import differs with the mode, and for a substantive reason: for
 * *drawing* the flat scene from `src/draw/scene.ts` is enough; for *editing*
 * the nested tree with `parent`/`children`, `host`/`attachers` and
 * `labelTarget` that `src/modeling/importer.ts` builds is needed — every
 * operation asks "which container is this in?". In editor mode the scene is
 * created as well, but only as a **projection** for the text alternative,
 * graph navigation and SVG export; it is recomputed after every change
 * instead of being updated incrementally, so that there is no second truth
 * about the state of the model.
 */

/** Contract with the model layer (`src/model/index.ts`, another work strand). */
export interface ImportXmlResult {
  readonly definitions: ModdleElement;
  readonly warnings: readonly unknown[];
}

export type ImportXmlFn = (xml: string) => Promise<ImportXmlResult>;

/**
 * Serialisation. If it is missing, editor mode uses `exportXml` from
 * `src/model/io.js` — passable symmetrically to {@link ImportXmlFn}, so that
 * an application can read and write with **one** moddle registry.
 */
export type ExportXmlFn = (definitions: ModdleElement) => Promise<string>;

export interface BpmnCanvasOptions {
  readonly container: HTMLElement;
  readonly mode?: BpmnCanvasMode;
  /**
   * Model layer. If it is missing, `../model/index.js` is only loaded on the
   * first import — deliberately indirect, so that this package can also be
   * compiled and tested when the model layer is not in place yet.
   */
  readonly importXml?: ImportXmlFn;
  /** Serialisation; only used in `edit` mode. */
  readonly exportXml?: ExportXmlFn;
  readonly renderer?: BpmnRendererConfig;
  /** Enable the accessibility layer (default: on). */
  readonly a11y?: boolean;
  /**
   * Second axis from plan §2.4: does the surface show its controls even when
   * editing is not allowed? `full` shows the palette disabled together with
   * the reason (right where `read` follows from a missing permission),
   * `minimal` leaves it out. Default `minimal` — a read-only surface gets no
   * grey toolbar without an explicit request.
   */
  readonly chrome?: EditorChrome;
  /** Configuration of the interaction layer (`config.editor`). */
  readonly editor?: EditorConfig;
  /**
   * [OP-546] Host translation of the engine text (`src/i18n/text.ts`).
   * Without it, or where it returns `undefined`, the text is English.
   */
  readonly translate?: BpmnTranslate;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-018] Level navigation as the interaction layer
 * sees it. Registered as the `didi` service `planeNavigation`.
 */
export interface PlaneNavigation {
  canDrillDown(elementId: string): boolean;
  canDrillUp(): boolean;
  drillDown(elementId: string): boolean;
  drillUp(): boolean;
  planeLabel(): string;
  planePath(): readonly PlaneInfo[];
}

export interface ImportDiagramResult {
  readonly scene: Scene;
  readonly warnings: readonly string[];
  readonly elementCount: number;
}

type ElementListener = (event: { element?: { id?: string } }) => void;

interface CommandStackLike {
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;
}

export class BpmnCanvas {
  readonly mode: BpmnCanvasMode;

  private readonly diagram: Diagram;
  private readonly canvas: Canvas;
  private readonly elementRegistry: ElementRegistry;
  private readonly eventBus: EventBus;
  private readonly container: HTMLElement;
  private readonly importXmlFn: ImportXmlFn | undefined;
  private readonly exportXmlFn: ExportXmlFn | undefined;
  private readonly useA11y: boolean;
  /** [OP-546] The same text service the `didi` modules receive. */
  private readonly text: BpmnText;

  private scene: Scene | null = null;
  private order: GraphOrder | null = null;
  private a11y: GraphA11y | null = null;
  private destroyed = false;

  /** The moddle tree of the loaded file — only kept in `edit` mode. */
  private definitions: ModdleElement | null = null;
  /** The input text, basis of guarantee Z-D. */
  private sourceXml: string | null = null;
  /** Has a command run since the import? Ends Z-D. */
  private modified = false;
  /** The scene is a projection; to be recomputed after every change. */
  private sceneStale = false;
  /**
   * [ARCTOS-FULL-2026-08-31 · OP-018] Which `BPMNPlane` is currently shown.
   *
   * Until now this number was kept nowhere — `buildScene` received the
   * implicit `0` everywhere, and that is why every further level of a
   * document was unreachable. It lives here and not in the interaction layer,
   * because read mode drills down too and because `currentScene()` has to
   * know it: a scene recomputed after an edit must compute the same level as
   * the one on screen.
   */
  private planeIndex = 0;

  constructor(options: BpmnCanvasOptions) {
    this.mode = options.mode ?? "read";
    this.container = options.container;
    this.importXmlFn = options.importXml;
    this.exportXmlFn = options.exportXml;
    this.useA11y = options.a11y !== false;
    this.text = createBpmnText(options.translate);

    const modules: DiagramModule[] = [
      ...editorModulesFor({
        mode: this.mode,
        chrome: options.chrome ?? "minimal",
      }),
    ];
    if (options.editor) {
      // The service name is literally `config.editor`: `didi` only resolves a
      // name with a dot via the options object if there is no provider of
      // that name.
      modules.push({
        "config.editor": ["value", options.editor],
      } as unknown as DiagramModule);
    }

    // [ARCTOS-FULL-2026-08-31 · OP-018] Level navigation as a service.
    //
    // It belongs to this class — `planeIndex` lives here, the moddle tree is
    // here. So that the context menu (`src/editor`) can still offer it
    // without knowing `BpmnCanvas`, it is plugged in as a `didi` value. The
    // detour via a separate service with its own state would have created a
    // second truth about the current level.
    const navigation: PlaneNavigation = {
      canDrillDown: (id) => this.canDrillDown(id),
      canDrillUp: () => this.canDrillUp(),
      drillDown: (id) => this.drillDown(id),
      drillUp: () => this.drillUp(),
      planeLabel: () => this.currentPlaneLabel(),
      planePath: () => this.getPlanePath(),
    };
    modules.push({
      planeNavigation: ["value", navigation],
    } as unknown as DiagramModule);
    // [OP-546] Registered after the module list, so it replaces the English
    // default every mode starts with.
    modules.push({
      [BPMN_TEXT_SERVICE]: ["value", this.text],
    } as unknown as DiagramModule);

    this.diagram = new Diagram({
      canvas: { container: options.container },
      modules: modules as never,
      bpmnRenderer: options.renderer ?? {},
    });
    this.canvas = this.diagram.get<Canvas>("canvas");
    this.elementRegistry = this.diagram.get<ElementRegistry>("elementRegistry");
    this.eventBus = this.diagram.get<EventBus>("eventBus");

    if (isEditable(this.mode)) {
      // A single listener decides about Z-D. It hangs on the command stack
      // and not on a declaration of intent by the caller: "edited" means "a
      // command has run", nothing else.
      this.eventBus.on("commandStack.changed", () => {
        this.modified = true;
        this.sceneStale = true;
      });
    }

    // [ARCTOS-FULL-2026-08-31 · OP-018] The mouse route to drill-down, in
    // **all** modes: a double click on a subprocess with its own level opens
    // it. It lives here and not in `src/editor`, because the read-only
    // surface drills down too and no interaction layer is registered there.
    // `canDrillDown` filters — a double click on anything else remains
    // available to the application (`apps/web` uses it to jump to the called
    // process).
    this.eventBus.on("element.dblclick", (event: unknown) => {
      const id = (event as { element?: { id?: string } }).element?.id;
      if (id && this.canDrillDown(id)) this.drillDown(id);
    });
  }

  /** Access to a `diagram-js` service (the same five as today). */
  get<T>(name: string): T {
    return this.diagram.get<T>(name);
  }

  on(event: string, listener: ElementListener): void {
    this.eventBus.on(event, listener as never);
  }

  off(event: string, listener: ElementListener): void {
    this.eventBus.off(event, listener as never);
  }

  /** Imports BPMN XML and draws it. */
  async importXml(xml: string): Promise<ImportDiagramResult> {
    const importer = this.importXmlFn ?? (await loadModelLayer());
    const result = await importer(xml);
    const imported = this.importDefinitions(
      result.definitions,
      result.warnings.map(String),
    );
    // The input text is the basis of Z-D. It is remembered **after** the
    // import, because the import clears the surface first.
    this.sourceXml = xml;
    return imported;
  }

  /** Draws an already loaded moddle tree. */
  importDefinitions(
    definitions: ModdleElement,
    externalWarnings: readonly string[] = [],
  ): ImportDiagramResult {
    if (!isEditable(this.mode)) {
      const scene = buildScene(definitions);
      this.renderScene(scene);
      this.definitions = definitions;
      return {
        scene,
        warnings: [...externalWarnings, ...scene.warnings],
        elementCount: scene.shapes.length + scene.connections.length,
      };
    }

    this.clear();
    const importer = this.diagram.get<BpmnImporter>("bpmnImporter");
    const result = importer.import(definitions as never, {
      repairMissingDi: true,
    });
    const scene = buildScene(definitions);
    this.definitions = definitions;
    this.scene = scene;
    this.order = buildGraphOrder(scene);
    this.fitViewport();
    this.installA11y(scene);
    // The import itself is not a user step: it bypasses the command chain,
    // and Z-D must still hold afterwards.
    this.modified = false;
    this.sceneStale = false;
    return {
      scene,
      warnings: [...externalWarnings, ...result.warnings, ...scene.warnings],
      elementCount: this.elementRegistry
        .getAll()
        .filter((element) => (element as { id?: string }).id !== undefined)
        .length,
    };
  }

  private renderScene(scene: Scene): void {
    this.clear();
    this.scene = scene;
    this.order = buildGraphOrder(scene);

    const root = this.canvas.setRootElement({
      id: "__implicit_root",
      isImplicit: true,
    });

    for (const shape of scene.shapes) {
      this.canvas.addShape(toMutableShape(shape), root);
    }
    for (const connection of scene.connections) {
      this.canvas.addConnection(toMutableConnection(connection), root);
    }
    for (const label of scene.labels) {
      this.canvas.addShape(toMutableShape(label), root);
    }

    this.fitViewport();
    this.installA11y(scene);
  }

  private installA11y(scene: Scene): void {
    if (this.useA11y) {
      this.a11y?.destroy();
      this.a11y = new GraphA11y(
        {
          container: this.container,
          getGraphics: (id) => {
            try {
              return this.elementRegistry.getGraphics(id) ?? null;
            } catch {
              return null;
            }
          },
          select: (id) => {
            this.select(id);
          },
          reveal: (id) => {
            const element = this.elementRegistry.get(id);
            if (element) {
              this.canvas.scrollToElement(element, 50);
            }
          },
          zoom: (step) => {
            if (step === "fit") {
              this.fitViewport();
              return;
            }
            const current = this.canvas.zoom();
            this.canvas.zoom(step === "in" ? current * 1.2 : current / 1.2);
          },
          pan: (dx, dy) => {
            this.canvas.scroll({ dx, dy });
          },
          activate: (id) => {
            this.eventBus.fire("element.activate", {
              element: this.elementRegistry.get(id),
            });
          },
          // [ARCTOS-FULL-2026-08-31 · OP-018] Drill-down belongs in **both**
          // interaction styles and in **all** modes. The interaction layer
          // (`src/editor`) does not exist in read mode; the a11y layer does —
          // that is why the key binding lives there and not in
          // `EditorKeyboard`.
          drillDown: (id) => this.drillDown(id),
          drillUp: () => this.drillUp(),
          canDrillDown: (id) => this.canDrillDown(id),
          planeLabel: () => this.currentPlaneLabel(),
        },
        scene,
        { text: this.text },
      );
    }
  }

  /** Set the selection (selection ≠ focus). */
  select(elementId: string | null): void {
    const selection = this.diagram.get<{
      select: (element: unknown) => void;
    }>("selection");
    selection.select(
      elementId ? (this.elementRegistry.get(elementId) ?? null) : null,
    );
  }

  /** Focuses an element in the keyboard order. */
  focusElement(elementId: string): void {
    this.a11y?.focusElement(elementId);
  }

  zoom(scale?: number | "fit-viewport"): number {
    return scale === undefined ? this.canvas.zoom() : this.canvas.zoom(scale);
  }

  /**
   * Fit to the viewport.
   *
   * With a safeguard: if the computation yields no usable zoom level — for
   * example because the container has no size (yet) — it falls back to 1. A
   * NaN zoom level would silently empty the surface, and exactly such silent
   * failures should not be possible here.
   */
  fitViewport(): void {
    let scale = Number.NaN;
    try {
      scale = this.canvas.zoom("fit-viewport");
    } catch {
      scale = Number.NaN;
    }
    if (!Number.isFinite(scale) || scale <= 0) {
      this.canvas.zoom(1);
    }
  }

  scroll(delta: { dx: number; dy: number }): void {
    this.canvas.scroll(delta);
  }

  /**
   * The scene, recomputed on demand in editor mode.
   *
   * After an edit the old projection is wrong. Refreshing it here instead of
   * updating it incrementally is the cheaper and the more honest solution:
   * the truth lives in the moddle tree, and `buildScene` reads it.
   */
  private currentScene(): Scene | null {
    if (this.sceneStale && this.definitions) {
      // [ARCTOS-FULL-2026-08-31 · OP-018] `this.planeIndex` instead of the
      // implicit 0: after an edit on level 2 the recomputation would
      // otherwise have returned level 1 — the text alternative and the SVG
      // export would have described a different picture from the one on
      // screen.
      this.scene = buildScene(this.definitions, this.planeIndex);
      this.order = buildGraphOrder(this.scene);
      this.sceneStale = false;
    }
    return this.scene;
  }

  /** Text alternative to the image (table + prose). */
  getTextAlternative(): TextAlternativeModel {
    const scene = this.currentScene();
    if (!scene) {
      return {
        rows: [],
        prose: this.text.t("viewer.canvas.noDiagram"),
        warnings: [],
      };
    }
    return buildTextAlternative(scene, this.order ?? undefined, this.text);
  }

  /**
   * SVG export.
   *
   * Deliberately via the static renderer instead of a serialisation of the
   * canvas DOM: that way the file contains the ARIA names and no canvas state
   * (zoom, selection markers, outline leftovers).
   */
  exportSvg(title?: string): string {
    const scene = this.currentScene();
    if (!scene) {
      throw new Error("No diagram is loaded.");
    }
    const alternative = buildTextAlternative(
      scene,
      this.order ?? undefined,
      this.text,
    );
    return toSvgString(
      renderScene(scene, {
        title: title ?? this.text.t("draw.svg.title"),
        description: alternative.prose,
        text: this.text,
      }),
    );
  }

  /**
   * BPMN XML export.
   *
   * **Guarantee Z-D remains in force as long as nothing has been edited:** if
   * no command has run since the import, the input text comes back
   * byte-for-byte unchanged. That is the strongest form of "bit-faithful"
   * there is, and it holds for every read-only surface without any effort.
   *
   * As soon as a command has run, it no longer holds — then the output *has*
   * to come from the model, otherwise the edit would be lost. The switch
   * hangs on the command stack, not on a guess.
   */
  async exportXml(): Promise<string> {
    if (!this.definitions) {
      throw new Error("No diagram is loaded.");
    }
    if (!this.modified && this.sourceXml !== null) return this.sourceXml;
    const exporter = this.exportXmlFn ?? (await loadModelExport());
    return exporter(this.definitions);
  }

  /** Has a command been executed since the import? (Z-D no longer holds.) */
  get dirty(): boolean {
    return this.modified;
  }

  /** The loaded moddle tree, or `null`. */
  getDefinitions(): ModdleElement | null {
    return this.definitions;
  }

  // -------------------------------------------------------------------------
  // Command stack — in read mode there is none, and then these methods say
  // so instead of pretending to be able to act.
  // -------------------------------------------------------------------------

  private commandStack(): CommandStackLike | null {
    if (!isEditable(this.mode)) return null;
    try {
      return this.diagram.get<CommandStackLike>("commandStack");
    } catch {
      return null;
    }
  }

  undo(): void {
    const stack = this.commandStack();
    if (stack?.canUndo()) stack.undo();
  }

  redo(): void {
    const stack = this.commandStack();
    if (stack?.canRedo()) stack.redo();
  }

  canUndo(): boolean {
    return this.commandStack()?.canUndo() ?? false;
  }

  canRedo(): boolean {
    return this.commandStack()?.canRedo() ?? false;
  }

  getScene(): Scene | null {
    return this.currentScene();
  }

  // -------------------------------------------------------------------------
  // [ARCTOS-FULL-2026-08-31 · OP-018] Levels and drill-down
  //
  // Measured on `test/corpus/synth-nested-subprocesses.bpmn`: the document has
  // two `BPMNPlane`s (3 shapes + 2 edges on level 1, 4 shapes + 3 edges on
  // level 2). Before this work level 2 was reachable by no interaction, even
  // though `buildScene` has always been able to draw it — only the
  // navigation was missing. `buildScene` even warned about it ("Definitions
  // contain 2 diagrams; drawing no. 1"), without anyone being able to do
  // anything.
  // -------------------------------------------------------------------------

  /** All levels of the loaded document. Empty as long as nothing is loaded. */
  getPlanes(): readonly PlaneInfo[] {
    return this.definitions ? planesOf(this.definitions) : [];
  }

  /** Which level is currently shown. */
  getPlaneIndex(): number {
    return this.planeIndex;
  }

  /** The path from the top level to the current one — the breadcrumb. */
  getPlanePath(): readonly PlaneInfo[] {
    return this.definitions ? planePath(this.definitions, this.planeIndex) : [];
  }

  /** Is there a level of its own behind this element? */
  canDrillDown(elementId: string): boolean {
    if (!this.definitions) return false;
    const index = planeIndexFor(this.definitions, elementId);
    return index !== undefined && index !== this.planeIndex;
  }

  /** Is there a parent level? */
  canDrillUp(): boolean {
    return this.getPlanePath().length > 1;
  }

  /**
   * Shows another level of the same document.
   *
   * **What is preserved and what is not.** The moddle tree is the truth and
   * is not touched: every edit made on another level remains in it and goes
   * into the export. Guarantee Z-D is preserved as well — if nothing was
   * edited, `exportXml()` still returns the input text byte-for-byte.
   *
   * What is **not** preserved in edit mode is the undo chain: the level
   * switch rebuilds the element objects, and a command stack pointing at the
   * old objects would work on corpses at the next Ctrl+Z (the same
   * consideration as in `UMSETZUNG-WELLE-1C.md` §6 on collapsed subprocesses).
   * The clean solution would be to import all levels at the same time as
   * `root` elements; that lives in `src/modeling/importer.ts` and thus under
   * someone else's file ownership — see `docs/UMSETZUNG-WELLE-2B.md`, "What
   * is passed on to the following waves". The switch announces this instead
   * of letting it happen.
   */
  showPlane(index: number): boolean {
    const definitions = this.definitions;
    if (!definitions) return false;
    if (index === this.planeIndex) return false;
    if (!planesOf(definitions).some((plane) => plane.index === index)) {
      return false;
    }

    // `clear()` and `renderScene()` both reset `definitions`, `sourceXml` and
    // `modified` — they are meant for "a different document", and this here
    // is the same document from a different angle.
    const keptXml = this.sourceXml;
    const keptModified = this.modified;

    if (isEditable(this.mode)) {
      this.clear();
      const importer = this.diagram.get<BpmnImporter>("bpmnImporter");
      importer.import(definitions as never, {
        repairMissingDi: true,
        diagramIndex: index,
      });
      const scene = buildScene(definitions, index);
      this.scene = scene;
      this.order = buildGraphOrder(scene);
      this.fitViewport();
      this.installA11y(scene);
    } else {
      this.renderScene(buildScene(definitions, index));
    }

    this.definitions = definitions;
    this.sourceXml = keptXml;
    this.modified = keptModified;
    this.sceneStale = false;
    this.planeIndex = index;

    // The announcement lives here and not in `GraphA11y`: the level switch
    // sets the a11y layer up anew, and the live region of the old instance is
    // removed from the document afterwards. It names target **and** size —
    // after a switch the whole screen is a different one, and whoever cannot
    // see it needs both to get their bearings again.
    const scene = this.scene;
    this.a11y?.announce(
      this.text.count(
        "viewer.canvas.planeChanged",
        (scene?.shapes.length ?? 0) + (scene?.connections.length ?? 0),
        { plane: this.currentPlaneLabel() },
      ),
    );

    this.eventBus.fire("plane.changed", {
      index,
      path: this.getPlanePath(),
    } as never);
    return true;
  }

  /** Opens the level behind `elementId`, if there is one. */
  drillDown(elementId: string): boolean {
    if (!this.definitions) return false;
    const index = planeIndexFor(this.definitions, elementId);
    if (index === undefined) return false;
    return this.showPlane(index);
  }

  /** One level back. */
  drillUp(): boolean {
    const path = this.getPlanePath();
    const parent = path[path.length - 2];
    if (!parent) return false;
    return this.showPlane(parent.index);
  }

  /** Display name of the current level — for breadcrumb and announcement. */
  currentPlaneLabel(): string {
    const path = this.getPlanePath();
    const current = path[path.length - 1];
    return current
      ? planeLabel(current, this.text)
      : this.text.t("draw.planes.fallback");
  }

  get editable(): boolean {
    return isEditable(this.mode);
  }

  clear(): void {
    this.a11y?.destroy();
    this.a11y = null;
    this.diagram.clear();
    this.scene = null;
    this.order = null;
    this.definitions = null;
    this.sourceXml = null;
    this.modified = false;
    this.sceneStale = false;
    this.planeIndex = 0;
  }

  /** Cleans up the diagram, events and the a11y layer. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.a11y?.destroy();
    this.a11y = null;
    this.diagram.destroy();
    this.container.replaceChildren();
    for (const attribute of [
      "role",
      "aria-roledescription",
      "aria-label",
      "tabindex",
    ]) {
      this.container.removeAttribute(attribute);
    }
  }
}

/**
 * Loads the model layer only on first use.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-167] Here the module path was in a
 * **variable** (`const specifier = "../model/index.js"`) together with
 * `/* @vite-ignore *\/`, with the rationale: "this way the package compiles
 * even if `src/model/index.ts` (another work strand) does not exist yet."
 * The strand has landed, the file is in place, and the crutch has turned
 * into a defect:
 *
 *   * A specifier in a variable cannot be resolved by the bundler. The
 *     production build reported `Module not found: Can't resolve
 *     '../model/index.js'` — four warnings, measured on the build of
 *     2026-09-03.
 *   * On top of that, the `.js` extension is the defect class that in this
 *     audit already affected 711 imports in 139 files once: the tree is
 *     TypeScript, `../model/index.js` does not exist.
 *   * `try/catch` did not turn this into a clear message but hid the
 *     resolution error behind "The model layer is not available" — the
 *     bundler would have reported it at build time, the code caught it at
 *     runtime.
 *
 * Now an ordinary dynamic import with a literal specifier: the bundler
 * resolves it and creates a chunk of its own, so the laziness is preserved —
 * it was the only part of this construction that had a purpose.
 */
async function loadModelLayer(): Promise<ImportXmlFn> {
  const loaded = await import("../model/index");
  if (typeof loaded.importXml === "function") {
    return loaded.importXml as ImportXmlFn;
  }
  throw new Error(
    "The model layer (src/model) does not export `importXml`. " +
      "Pass importXml in the options instead.",
  );
}

/** The same laziness for the way back — see {@link loadModelLayer}. */
async function loadModelExport(): Promise<ExportXmlFn> {
  const loaded = await import("../model/index");
  if (typeof loaded.exportXml === "function") {
    const serialise = loaded.exportXml as (
      definitions: ModdleElement,
      options?: { format?: boolean },
    ) => Promise<string>;
    return (definitions) => serialise(definitions, { format: true });
  }
  throw new Error(
    "The model layer (src/model) does not export `exportXml`. " +
      "Pass exportXml in the options instead.",
  );
}

function toMutableShape(shape: BpmnShape): ShapeLike {
  return {
    id: shape.id,
    type: shape.type,
    x: shape.x,
    y: shape.y,
    width: shape.width,
    height: shape.height,
    businessObject: shape.businessObject,
    di: shape.di,
    labelTarget: shape.labelTarget,
    isFrame: shape.isFrame,
  };
}

function toMutableConnection(connection: BpmnConnection): ConnectionLike {
  return {
    id: connection.id,
    type: connection.type,
    waypoints: connection.waypoints.map((point) => ({
      x: point.x,
      y: point.y,
    })),
    businessObject: connection.businessObject,
    di: connection.di,
  };
}
