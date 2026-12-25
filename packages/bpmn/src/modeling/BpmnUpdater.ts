/**
 * `BpmnUpdater` — the core piece and the main source of errors (brief,
 * item 2, Plan §2.3.1).
 *
 * It listens to the commands of `diagram-js` and afterwards updates the
 * semantic model and the DI. `diagram-js` maintains tree 3 itself
 * (`object-refs` binds `parent`/`children`, `host`/`attachers`,
 * `source`/`outgoing`, `target`/`incoming` on both sides); trees 1 and 2 are
 * built here.
 *
 * ## The design decision on which undo correctness depends
 *
 * Every command needs a correct inverse, otherwise undo is data loss
 * (SPIKE-MESSUNG-MODEL §6). Instead of maintaining a second, hand-written
 * backward implementation for each operation — which is wrong precisely when
 * nobody is looking — this updater works with **ways back**: every mutation
 * supplies the function that undoes it (`addToContainer`, `removeRef`,
 * `setProperty`, `setBounds`, …). They are collected in the command context
 * map and played back in reverse order on `reverted`.
 *
 * That is not only less code, it is a **structural** guarantee: the forward
 * and backward path arise in the same place from the same information. A
 * mutation without a way back is a type error, not a test failure. The tests
 * check the invariants after every undo nonetheless — the guarantee covers
 * the mechanics, not the intent.
 *
 * ## What deliberately does *not* happen here
 *
 * Cascades (when a node is deleted, also its edges, labels, boundary events)
 * do **not** run here, but as further commands in `preExecute` — partly from
 * `diagram-js` itself (`DeleteShapeHandler`, `attach-support`,
 * `label-support`), partly from `behaviors/`. That way every partial effect
 * hangs on the `commandStack` and is rolled back by a single `undo`.
 */

import CommandInterceptor from "diagram-js/lib/command/CommandInterceptor.js";
import type EventBus from "diagram-js/lib/core/EventBus.js";
import type { BpmnFactory } from "./BpmnFactory";
import {
  addDi,
  buildDiIndex,
  planeFor,
  planeOfDi,
  planesOf,
  removeDi,
} from "./di";
import { walkDocument } from "./invariants";
import {
  clearLabelBounds,
  externalLabelBounds,
  writeLabelBounds,
} from "./labels";
import { dropLaneRefs, laneFor, lanesRootOf, reassignLaneRefs } from "./lanes";
import type {
  BpmnConnection,
  BpmnElement,
  BpmnParent,
  BpmnShape,
  ModdleElement,
  Point,
} from "./types";

import {
  addRef,
  addToContainer,
  asArray,
  boOf,
  collaborationOf,
  containmentProperty,
  is,
  isAny,
  isConnectionElement,
  isLabel,
  isModdleElement,
  isShapeElement,
  removeFromContainer,
  removeRef,
  semanticContainerOf,
  setProperty,
} from "./util";

/** `diagram-js/lib/layout/CroppingConnectionDocking`, as much as needed. */
interface ConnectionDockingLike {
  getCroppedWaypoints(connection: unknown): Point[];
}

type Revert = () => void;

/** Key of the way-back list in the command context map. */
const REVERTS = "__arctosBpmnUpdaterReverts";

/**
 * Name of the `bpmn:Property` that serves as the target of an incoming data
 * association. The value is the industry-standard convention (bpmn-js,
 * Camunda) and must not change — third-party tools recognise the placeholder
 * by it.
 */
const TARGET_REF_PLACEHOLDER = "__targetRef_placeholder";

interface CommandContext {
  [key: string]: unknown;
}

function reverts(context: CommandContext): Revert[] {
  const existing = context[REVERTS];
  if (Array.isArray(existing)) return existing as Revert[];
  const created: Revert[] = [];
  context[REVERTS] = created;
  return created;
}

function undoAll(context: CommandContext): void {
  const list = context[REVERTS];
  if (!Array.isArray(list)) return;
  for (let index = list.length - 1; index >= 0; index -= 1) {
    (list[index] as Revert)();
  }
  context[REVERTS] = [];
}

export class BpmnUpdater extends CommandInterceptor {
  static $inject = ["eventBus", "bpmnFactory", "connectionDocking"];

  constructor(
    eventBus: EventBus,
    private readonly bpmnFactory: BpmnFactory,
    private readonly connectionDocking: ConnectionDockingLike,
  ) {
    super(eventBus);
    this.register();
  }

  /**
   * Crops the waypoints of an edge at the outlines of source and target.
   *
   * Failures are swallowed: `getCroppedWaypoints` computes via the SVG paths
   * of the end points, and in jsdom a path is occasionally empty. Uncropped
   * waypoints are ugly, an exception thrown in the middle of a command is a
   * data loss — the ranking of the evils is clear.
   */
  private cropConnection(context: CommandContext): void {
    if (context["cropped"] === true) return;
    const connection = context["connection"] as
      (BpmnConnection & { waypoints?: Point[] }) | undefined;
    if (!connection?.source || !connection.target) return;
    try {
      const cropped = this.connectionDocking.getCroppedWaypoints(connection);
      if (
        Array.isArray(cropped) &&
        cropped.length >= 2 &&
        cropped.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      ) {
        connection.waypoints = cropped;
      }
    } catch {
      // see comment above
    }
    context["cropped"] = true;
  }

  // -------------------------------------------------------------------------
  // Registration
  // -------------------------------------------------------------------------

  private register(): void {
    // **First** crop, then write the DI.
    //
    // `layoutConnection` returns waypoints that begin and end at the centres
    // of source and target — that is what `ManhattanLayout` requires, as it
    // needs the centres to determine the direction. That must not become
    // visible: an edge that begins at the centre of an activity lies across
    // its label. `diagram-js` ships `CroppingConnectionDocking` for this, and
    // the service was already registered here too — but nobody **called**
    // it.
    //
    // The comparison run found it, not the eye: the class
    // `waypoints/bpmn:SequenceFlow/position` consistently reported
    // differences of exactly half a shape width (measured 170 against 188 on
    // a 36 px wide event — 170 is the centre, 188 the right edge). In the
    // picture it went unnoticed because the reference images only show
    // imported diagrams, and imported DI is read, not computed.
    //
    // The hook points are the same as in the reference (`connection.layout`
    // and `connection.create`); `context.cropped` prevents cropping twice
    // when both commands run nested.
    this.executed(
      ["connection.layout", "connection.create"],
      (event: { context?: CommandContext }) => {
        const context = event.context;
        if (!context) return;
        this.cropConnection(context);
      },
    );
    this.reverted(
      ["connection.layout", "connection.create"],
      (event: { context?: CommandContext }) => {
        if (event.context) delete event.context["cropped"];
      },
    );

    const pair = (
      events: string | string[],
      apply: (context: CommandContext) => void,
    ): void => {
      this.executed(events, (event: { context?: CommandContext }) => {
        const context = event.context;
        if (!context) return;
        context[REVERTS] = [];
        apply(context);
      });
      this.reverted(events, (event: { context?: CommandContext }) => {
        if (event.context) undoAll(event.context);
      });
    };

    pair("shape.create", (c) => {
      this.onShapeCreate(c);
    });
    pair("shape.delete", (c) => {
      this.onShapeDelete(c);
    });
    pair("shape.move", (c) => {
      this.onShapeMove(c);
    });
    pair("shape.resize", (c) => {
      this.onShapeResize(c);
    });
    pair("shape.toggleCollapse", (c) => {
      this.onToggleCollapse(c);
    });
    pair("label.create", (c) => {
      this.onLabelCreate(c);
    });
    pair("connection.create", (c) => {
      this.onConnectionCreate(c);
    });
    pair("connection.delete", (c) => {
      this.onConnectionDelete(c);
    });
    pair(
      ["connection.layout", "connection.updateWaypoints", "connection.move"],
      (c) => {
        this.onConnectionGeometry(c);
      },
    );
    pair("connection.reconnect", (c) => {
      this.onConnectionReconnect(c);
    });
    pair("element.updateAttachment", (c) => {
      this.onUpdateAttachment(c);
    });
    pair("element.updateProperties", (c) => {
      this.onUpdateProperties(c);
    });
    pair("element.updateLabel", (c) => {
      this.onUpdateLabel(c);
    });
  }

  // -------------------------------------------------------------------------
  // Access to the trees
  // -------------------------------------------------------------------------

  private definitions(): ModdleElement | undefined {
    return this.bpmnFactory.getDefinitions();
  }

  /**
   * The plane to which the DI of an element belongs.
   *
   * The path runs via the graphical root: `importer.ts` attaches the
   * corresponding `BPMNPlane` as `di` to every root element. That makes the
   * assignment unambiguous, even if a document has several diagrams — the
   * case that `buildScene` in the viewer still dismisses with a warning.
   */
  private planeOf(element: BpmnElement | undefined): ModdleElement | undefined {
    let current: BpmnElement | undefined = element;
    while (current) {
      if (current.parent === undefined) break;
      current = current.parent;
    }
    const di = current?.di;
    if (isModdleElement(di) && di.$type === "bpmndi:BPMNPlane") return di;

    const definitions = this.definitions();
    if (!definitions) return undefined;
    const rootBo = boOf(current);
    if (rootBo) {
      const found = planeFor(definitions, rootBo);
      if (found) return found;
    }
    return planesOf(definitions)[0];
  }

  private diOf(element: BpmnElement): ModdleElement | undefined {
    if (isModdleElement(element.di)) return element.di;
    const definitions = this.definitions();
    const bo = boOf(element);
    if (!definitions || !bo) return undefined;
    return buildDiIndex(definitions).get(bo);
  }

  // -------------------------------------------------------------------------
  // shape.create
  // -------------------------------------------------------------------------

  private onShapeCreate(context: CommandContext): void {
    const shape = context["shape"] as BpmnShape | undefined;
    if (!shape) return;
    const undo = reverts(context);

    if (isLabel(shape)) {
      this.attachLabelToDi(shape, undo);
      return;
    }

    const bo = boOf(shape);
    if (!bo) return;

    this.insertSemantic(shape, bo, undo);
    this.createDiFor(shape, bo, undo);
    this.syncLaneMembership(shape, undo);
    this.syncBoundaryHost(shape, undo);
  }

  /**
   * Hangs the semantic object into the right container.
   *
   * The three special cases that distinguish this from "push into
   * flowElements" are exactly those from §2.3.1:
   *  - **Participant**: belongs in the `bpmn:Collaboration`, and the process
   *    behind it in `definitions.rootElements`;
   *  - **Lane**: belongs in a `bpmn:LaneSet` of the process, not in
   *    `flowElements`;
   *  - **Artifact** (TextAnnotation, Group): belongs in `artifacts`.
   */
  private insertSemantic(
    element: BpmnElement,
    bo: ModdleElement,
    undo: Revert[],
  ): void {
    const definitions = this.definitions();

    if (is(bo, "bpmn:Participant")) {
      const collaboration = definitions
        ? collaborationOf(definitions)
        : undefined;
      if (collaboration)
        undo.push(addToContainer(collaboration, bo, "participants"));

      // A pool **without** `processRef` is not a pool but a rectangle: the
      // lanes placed in it would have no process, and `flowNodeRef` would
      // point to nodes that exist nowhere. The process is therefore created
      // together with the pool and moves with it into `rootElements`.
      let process = bo["processRef"];
      if (!isModdleElement(process)) {
        process = this.bpmnFactory.create(
          "bpmn:Process",
          { isExecutable: false },
          definitions ? { parent: definitions } : {},
        );
        undo.push(setProperty(bo, "processRef", process));
      }
      if (definitions && isModdleElement(process)) {
        undo.push(addToContainer(definitions, process, "rootElements"));
      }
      return;
    }

    if (is(bo, "bpmn:Lane")) {
      const container = semanticContainerOf(element.parent);
      if (!container) return;
      const parentBo = boOf(element.parent);
      const laneSet = this.laneSetFor(container, parentBo, undo);
      undo.push(addToContainer(laneSet, bo, "lanes"));
      return;
    }

    const container = semanticContainerOf(element.parent);
    if (!container) return;
    undo.push(addToContainer(container, bo, containmentProperty(bo)));
  }

  private laneSetFor(
    container: ModdleElement,
    parentBo: ModdleElement | undefined,
    undo: Revert[],
  ): ModdleElement {
    if (parentBo && is(parentBo, "bpmn:Lane")) {
      const existing = parentBo["childLaneSet"];
      if (isModdleElement(existing)) return existing;
      const created = this.bpmnFactory.create(
        "bpmn:LaneSet",
        {},
        { parent: parentBo },
      );
      parentBo["childLaneSet"] = created;
      undo.push(() => {
        delete parentBo["childLaneSet"];
      });
      return created;
    }
    const sets = asArray(container["laneSets"]);
    const first = sets[0];
    if (first) return first;
    const created = this.bpmnFactory.create(
      "bpmn:LaneSet",
      {},
      { parent: container },
    );
    undo.push(addToContainer(container, created, "laneSets"));
    return created;
  }

  private createDiFor(
    element: BpmnElement,
    bo: ModdleElement,
    undo: Revert[],
  ): void {
    const plane = this.planeOf(element);
    if (!plane) return;
    const existing = this.diOf(element);
    if (existing) {
      // Restoration after undo/redo: the DI still exists, it only has to go
      // back into the plane. A second entry would be DI_DUPLICATE.
      if (!planeOfDi(this.definitions() ?? plane, existing)) {
        undo.push(addDi(plane, existing));
      }
      element.di = existing;
      return;
    }
    const di = isConnectionElement(element)
      ? this.bpmnFactory.createDiEdge(bo, element.waypoints)
      : this.bpmnFactory.createDiShape(bo, element as BpmnShape);
    undo.push(addDi(plane, di));
    element.di = di;
    undo.push(() => {
      element.di = undefined;
    });
  }

  /** Label shape → `BPMNLabel/bounds` on the target's DI. */
  private attachLabelToDi(label: BpmnShape, undo: Revert[]): void {
    const target = label.labelTarget;
    if (!target) return;
    const di = this.diOf(target);
    if (!di) return;
    undo.push(writeLabelBounds(this.bpmnFactory, di, label));
  }

  private onLabelCreate(context: CommandContext): void {
    const shape = context["shape"] as BpmnShape | undefined;
    if (!shape) return;
    this.attachLabelToDi(shape, reverts(context));
  }

  // -------------------------------------------------------------------------
  // shape.delete
  // -------------------------------------------------------------------------

  private onShapeDelete(context: CommandContext): void {
    const shape = context["shape"] as BpmnShape | undefined;
    if (!shape) return;
    const undo = reverts(context);

    if (isLabel(shape)) {
      const target = shape.labelTarget;
      const di = target ? this.diOf(target) : undefined;
      if (di) undo.push(clearLabelBounds(di));
      return;
    }

    const bo = boOf(shape);
    if (!bo) return;

    // 1. Lane references: a node that is deleted but remains in `flowNodeRef`
    //    is exactly the silent dangling reference that
    //    SPIKE-MESSUNG-MODEL §6.3 warns about.
    const oldParent =
      (context["oldParent"] as BpmnParent | undefined) ?? shape.parent;
    const container = semanticContainerOf(oldParent);
    if (is(bo, "bpmn:FlowNode")) {
      undo.push(...dropLaneRefs(container, bo));
    }

    // If a **lane** disappears, its nodes fall into the lane above — or into
    // none at all. `flowNodeRef` must reflect both. Without this
    // reassignment, after removing the last inner lane a node would be in no
    // lane at all, although geometrically it lies in the middle of the outer
    // one.
    if (is(bo, "bpmn:Lane")) {
      const laneRoot = oldParent
        ? (lanesRootOf(oldParent) ?? oldParent)
        : undefined;
      this.resyncLaneMembersUnder(laneRoot, undo);
    }

    // 2. Take the DI out of the plane (the DI itself stays attached to the
    //    element, so that an undo can return it unchanged).
    const di = this.diOf(shape);
    const definitions = this.definitions();
    if (di && definitions) {
      const plane = planeOfDi(definitions, di) ?? this.planeOf(shape);
      if (plane) undo.push(removeDi(plane, di));
    }

    // 3. Unhook semantically
    this.removeSemantic(bo, undo);

    // 4. Participant: the process behind it goes too — its flowElements have
    //    already been emptied by `DeleteShapeHandler` at this point.
    if (is(bo, "bpmn:Participant") && definitions) {
      const process = bo["processRef"];
      // **Unless the process has just become the root.** When the last pool
      // is deleted, `ParticipantBehavior` first rebinds the plane to this
      // process (Plan §2.3.1: the collaboration collapses). Removing it from
      // `rootElements` then would mean: the diagram shows a process that the
      // document no longer contains. The check is made on the **DI**, not
      // on the graphical tree: at this point the pool has already been taken
      // off the canvas, so its `parent` is no longer meaningful. If a plane
      // carries the process as `bpmnElement`, it is the new root and stays.
      const isPlaneRoot =
        isModdleElement(process) &&
        planesOf(definitions).some((plane) => plane["bpmnElement"] === process);
      if (isModdleElement(process) && !isPlaneRoot) {
        undo.push(removeFromContainer(definitions, process, "rootElements"));
      }
    }

    // 5. Data associations that point to the deleted element.
    this.dropDataAssociations(bo, undo);

    // 5b. Data associations that the deleted element **itself owns**.
    this.dropOwnedDataAssociationDi(bo, undo);

    // 6. The element's own diagram planes and those of its descendants.
    this.dropOwnPlanes(bo, undo);
  }

  /**
   * Takes the DI of the element's own data associations out of the plane.
   *
   * The mirror case of {@link dropDataAssociations}: there it is about
   * associations of **other** activities that point to the deleted data
   * object; here it is about those that the deleted **activity itself
   * carries**. They disappear semantically on their own — they are in
   * `activity.dataInputAssociations` and leave `flowElements` together with
   * the activity. Their `bpmndi:BPMNEdge`, however, is in the plane and is
   * left behind there, because a data association regularly has no graphical
   * element and the cascade of `DeleteShapeHandler` therefore does not touch
   * it. Result: an edge in the plane that points to an element that no
   * longer exists — `moddle` silently discards the reference on the next
   * save (round-trip report, cause 2).
   *
   * Found by the property run over 1,000 sequences:
   * `remove(D_Task_Erfassen)` in `synth-data-objects-and-artifacts`, a single
   * operation.
   */
  private dropOwnedDataAssociationDi(bo: ModdleElement, undo: Revert[]): void {
    const definitions = this.definitions();
    if (!definitions) return;
    const index = buildDiIndex(definitions);

    for (const { element } of walkDocument(bo)) {
      if (
        !isAny(element, [
          "bpmn:DataInputAssociation",
          "bpmn:DataOutputAssociation",
        ])
      ) {
        continue;
      }
      const di = index.get(element);
      if (!di) continue;
      const plane = planeOfDi(definitions, di);
      if (plane) undo.push(removeDi(plane, di));
    }
  }

  /**
   * Removes every `dataInputAssociation`/`dataOutputAssociation` in the
   * document that points to the deleted element.
   *
   * Why this does not run via the graphical cascade: in the corpus a data
   * association is regularly **not drawn**. `DataOutputAssoc_1` in
   * `synth-data-objects-and-artifacts` has only a `targetRef` and no
   * `sourceRef` at all, `DataInputAssoc_1` points to a `bpmn:Property` as a
   * placeholder. Such associations have no graphical counterpart, so
   * `DeleteShapeHandler` does not kick in — and the reference survives the
   * deletion of the data object. On the next save `moddle` silently discards
   * it (round-trip report, cause 2). Found by the property run of the
   * verification strand at sequence 90 of 200 (§3.4).
   */
  private dropDataAssociations(bo: ModdleElement, undo: Revert[]): void {
    const definitions = this.definitions();
    if (!definitions) return;

    for (const { element } of walkDocument(definitions)) {
      for (const property of [
        "dataInputAssociations",
        "dataOutputAssociations",
      ] as const) {
        for (const assoc of asArray(element[property])) {
          if (!referencesElement(assoc, bo)) continue;
          undo.push(removeFromContainer(element, assoc, property));
          const di = buildDiIndex(definitions).get(assoc);
          if (!di) continue;
          const plane = planeOfDi(definitions, di);
          if (plane) undo.push(removeDi(plane, di));
        }
      }
    }
  }

  /**
   * Removes the deleted element's own `BPMNPlane` — and those of its
   * semantic descendants.
   *
   * An expanded or collapsed sub-process can have a diagram plane of its own
   * (`<bpmndi:BPMNPlane bpmnElement="Sub_L1">`). If it is deleted, this plane
   * with all `BPMNShape`/`BPMNEdge` in it remains in the document and points
   * to elements that no longer exist (verification report §3.2: one
   * operation, no undo, seven orphaned entries).
   *
   * The **descendants** have to go too, because a collapsed sub-process never
   * gets its children graphically in the first place: they disappear with it
   * from the semantic tree without a `shape.delete` ever running for them.
   * Only this pass therefore knows their planes.
   */
  private dropOwnPlanes(bo: ModdleElement, undo: Revert[]): void {
    const definitions = this.definitions();
    if (!definitions) return;

    const removed = new Set<ModdleElement>([bo]);
    const collect = (container: ModdleElement): void => {
      for (const child of asArray(container["flowElements"])) {
        if (removed.has(child)) continue;
        removed.add(child);
        collect(child);
      }
    };
    collect(bo);

    for (const diagram of asArray(definitions["diagrams"])) {
      const plane = diagram["plane"];
      if (!isModdleElement(plane)) continue;
      const root = plane["bpmnElement"];
      if (!isModdleElement(root) || !removed.has(root)) continue;
      undo.push(removeFromContainer(definitions, diagram, "diagrams"));
    }
  }

  private removeSemantic(bo: ModdleElement, undo: Revert[]): void {
    const parent = bo["$parent"];
    if (!isModdleElement(parent)) return;
    if (is(bo, "bpmn:Lane")) {
      undo.push(removeFromContainer(parent, bo, "lanes"));
      return;
    }
    undo.push(removeFromContainer(parent, bo, containmentProperty(bo)));
  }

  // -------------------------------------------------------------------------
  // shape.move
  // -------------------------------------------------------------------------

  private onShapeMove(context: CommandContext): void {
    const shape = context["shape"] as BpmnShape | undefined;
    if (!shape) return;
    const undo = reverts(context);

    if (isLabel(shape)) {
      const target = shape.labelTarget;
      const di = target ? this.diOf(target) : undefined;
      if (di) undo.push(writeLabelBounds(this.bpmnFactory, di, shape));
      return;
    }

    const bo = boOf(shape);
    if (!bo) return;

    // Geometry
    const di = this.diOf(shape);
    if (di) undo.push(this.bpmnFactory.setBounds(di, shape));

    // Change of container: **only** if the semantic container changes. Moving
    // into another lane of the same pool does not change it — that is the
    // difference §2.3.1 names as the model case.
    const oldParent = context["oldParent"] as BpmnParent | undefined;
    const oldContainer = semanticContainerOf(oldParent);
    const newContainer = semanticContainerOf(shape.parent);
    if (newContainer && oldContainer !== newContainer) {
      this.moveSemantic(bo, oldContainer, newContainer, undo);
    }

    this.syncLaneMembership(shape, undo, oldContainer);
    this.syncBoundaryHost(shape, undo);
  }

  private moveSemantic(
    bo: ModdleElement,
    oldContainer: ModdleElement | undefined,
    newContainer: ModdleElement,
    undo: Revert[],
  ): void {
    const property = containmentProperty(bo);
    const from = isModdleElement(bo["$parent"]) ? bo["$parent"] : oldContainer;
    if (from) undo.push(removeFromContainer(from, bo, property));
    undo.push(addToContainer(newContainer, bo, property));
  }

  /**
   * Hang `flowNodeRef` on the geometrically innermost lane.
   *
   * Called after **every** create, move and attach, because each of these
   * operations can change the lane without the user having intended it — and
   * because a wrong `flowNodeRef` cannot be seen in the picture.
   */
  private syncLaneMembership(
    shape: BpmnShape,
    undo: Revert[],
    previousContainer?: ModdleElement | undefined,
  ): void {
    const bo = boOf(shape);
    if (!bo || !is(bo, "bpmn:FlowNode")) return;

    const container = semanticContainerOf(shape.parent);
    if (previousContainer && previousContainer !== container) {
      undo.push(...dropLaneRefs(previousContainer, bo));
    }
    if (!container) return;

    const root = lanesRootOf(shape);
    const lane = root ? laneFor(shape, root) : undefined;
    const laneBo = boOf(lane);
    undo.push(...reassignLaneRefs(container, bo, laneBo));
  }

  /** Align `attachedToRef` of a boundary event with the graphical host. */
  private syncBoundaryHost(shape: BpmnShape, undo: Revert[]): void {
    const bo = boOf(shape);
    if (!bo || !is(bo, "bpmn:BoundaryEvent")) return;
    const hostBo = boOf(shape.host);
    if (hostBo && bo["attachedToRef"] !== hostBo) {
      undo.push(setProperty(bo, "attachedToRef", hostBo));
    }
  }

  // -------------------------------------------------------------------------
  // shape.resize / toggleCollapse
  // -------------------------------------------------------------------------

  private onShapeResize(context: CommandContext): void {
    const shape = context["shape"] as BpmnShape | undefined;
    if (!shape) return;
    const undo = reverts(context);
    const di = this.diOf(shape);
    if (di) undo.push(this.bpmnFactory.setBounds(di, shape));
    this.syncLaneMembership(shape, undo);

    // If a **lane** grows or shrinks, it is not its own coordinates that
    // change membership, but those of the nodes that thereby newly fall into
    // or out of it. Without this line a node stays attached to the deleted
    // lane after `lane.remove` — an error that looks perfectly correct in the
    // picture and that only `LANE_REF_NOT_IN_DOCUMENT` makes visible.
    const bo = boOf(shape);
    if (is(bo, "bpmn:Lane") || is(bo, "bpmn:Participant")) {
      this.resyncLaneMembers(shape, undo);
    }
  }

  /** Reassign all flow nodes under the lane root. */
  private resyncLaneMembers(shape: BpmnShape, undo: Revert[]): void {
    this.resyncLaneMembersUnder(lanesRootOf(shape) ?? shape, undo);
  }

  private resyncLaneMembersUnder(
    root: BpmnParent | undefined,
    undo: Revert[],
  ): void {
    if (!root) return;
    const children = (root as BpmnShape).children ?? [];
    for (const child of children) {
      if (!isShapeElement(child)) continue;
      const childBo = boOf(child);
      if (!is(childBo, "bpmn:FlowNode")) continue;
      this.syncLaneMembership(child, undo);
    }
  }

  private onToggleCollapse(context: CommandContext): void {
    const shape = context["shape"] as BpmnShape | undefined;
    if (!shape) return;
    const undo = reverts(context);
    const di = this.diOf(shape);
    if (!di) return;
    undo.push(setProperty(di, "isExpanded", shape.collapsed !== true));
    undo.push(this.bpmnFactory.setBounds(di, shape));
  }

  // -------------------------------------------------------------------------
  // Connections
  // -------------------------------------------------------------------------

  private onConnectionCreate(context: CommandContext): void {
    const connection = context["connection"] as BpmnConnection | undefined;
    if (!connection) return;
    const undo = reverts(context);
    const bo = boOf(connection);
    if (!bo) return;

    const source =
      (context["source"] as BpmnElement | undefined) ?? connection.source;
    const target =
      (context["target"] as BpmnElement | undefined) ?? connection.target;

    this.wireEndpoints(bo, source, target, undo);
    this.insertConnectionSemantic(connection, bo, source, target, undo);
    this.createDiFor(connection, bo, undo);
  }

  /**
   * `sourceRef`/`targetRef` **and** the `incoming`/`outgoing` lists on both
   * sides. Both directions, always — the invariants `OUTGOING_MISSING`,
   * `INCOMING_MISSING`, `OUTGOING_STALE` and `INCOMING_STALE` check exactly
   * that, because `moddle` only serialises `sourceRef` on writing and a
   * half-maintained list only shows up on the next read.
   */
  private wireEndpoints(
    bo: ModdleElement,
    source: BpmnElement | undefined,
    target: BpmnElement | undefined,
    undo: Revert[],
  ): void {
    const sourceBo = boOf(source);
    const targetBo = boOf(target);

    // [ARCTOS-FULL-2026-08-31 · OP-044] Data associations do not keep
    // incoming/outgoing lists — and their ends are **not** the activity.
    //
    // This used to say `sourceRef: [sourceBo]` and `targetRef: targetBo` for
    // both directions, i.e. the activity once in `sourceRef` and once in
    // `targetRef`. Both violate the schema: `bpmn:DataAssociation` types
    // `sourceRef` and `targetRef` as `bpmn:ItemAwareElement` (data object,
    // data store, property, DataInput/DataOutput). A `bpmn:Task` is none of
    // these. An XSD-validating reader rejects the file; a non-validating one
    // resolves the reference to a type it does not expect there.
    //
    // `STUFE2-A1-MODELING.md` §7.8 describes the item as "flat instead of
    // `ioSpecification`". Measured again, the matter is narrower and easier
    // to repair: what is missing is not the `ioSpecification` but a
    // permissible target. The means for that is state of the art and is in
    // the reference explicitly "as demanded by the BPMN 2.0 XSD schema"
    // (`DataInputAssociationBehavior`): a `bpmn:Property` with the agreed
    // name `__targetRef_placeholder` on the activity, to which `targetRef`
    // points. It is created when needed and removed again as soon as the
    // last association lets go of it.
    //
    // For the outgoing direction nothing at all is needed: `sourceRef` is
    // 0..*, and the reference leaves it empty. The activity is there
    // anyway — as the `$parent` of the association.
    if (is(bo, "bpmn:DataInputAssociation")) {
      if (sourceBo) undo.push(setProperty(bo, "sourceRef", [sourceBo]));
      if (targetBo) {
        undo.push(
          setProperty(
            bo,
            "targetRef",
            this.targetRefPlaceholder(targetBo, undo),
          ),
        );
      }
      return;
    }
    if (is(bo, "bpmn:DataOutputAssociation")) {
      undo.push(setProperty(bo, "sourceRef", []));
      if (targetBo) undo.push(setProperty(bo, "targetRef", targetBo));
      return;
    }

    // **Sequence flows only.** In the BPMN 2.0 metamodel,
    // `bpmn:FlowNode.incoming` and `.outgoing` are typed as references to
    // `bpmn:SequenceFlow`. A message flow standing there is resolved by the
    // next reader as a sequence flow — the diagram looks right, the process
    // is a different one. The comparison run against `bpmn-js` decided the
    // case (verification report §3.3): same input, same operation, the
    // reference disagrees, and the metamodel sides with the reference.
    const twoSided = is(bo, "bpmn:SequenceFlow");

    if (sourceBo) {
      undo.push(setProperty(bo, "sourceRef", sourceBo));
      if (twoSided) undo.push(addRef(sourceBo, "outgoing", bo));
    }
    if (targetBo) {
      undo.push(setProperty(bo, "targetRef", targetBo));
      if (twoSided) undo.push(addRef(targetBo, "incoming", bo));
    }
  }

  /**
   * The `bpmn:Property` to which the `targetRef` of an incoming data
   * association may point.
   *
   * [ARCTOS-FULL-2026-08-31 · OP-044] The name `__targetRef_placeholder` is
   * not an invention of this layer but the convention that `bpmn-js` and the
   * Camunda tools adhere to. It is the reason why a file produced this way
   * stays interchangeable in both directions: a third-party tool recognises
   * the property as a placeholder and does not show it as a property of the
   * activity.
   *
   * Idempotent: an activity with several incoming data associations gets
   * **one** property, not one per edge.
   */
  private targetRefPlaceholder(
    activityBo: ModdleElement,
    undo: Revert[],
  ): ModdleElement {
    const existing = asArray(activityBo["properties"]).find(
      (property) => property["name"] === TARGET_REF_PLACEHOLDER,
    );
    if (existing) return existing;
    const created = this.bpmnFactory.create("bpmn:Property", {
      name: TARGET_REF_PLACEHOLDER,
    });
    undo.push(addToContainer(activityBo, created, "properties"));
    return created;
  }

  /**
   * Which container does an edge belong in?
   *
   *  - `MessageFlow` → the `bpmn:Collaboration`, always;
   *  - `Association` → `artifacts` of the common container;
   *  - `DataInput/OutputAssociation` → on the activity, not in
   *    `flowElements`;
   *  - `SequenceFlow` → `flowElements` of the **common** container of source
   *    and target. A jump across container boundaries would make the edge
   *    against the rules anyway; the rules catch that beforehand.
   */
  private insertConnectionSemantic(
    connection: BpmnConnection,
    bo: ModdleElement,
    source: BpmnElement | undefined,
    target: BpmnElement | undefined,
    undo: Revert[],
  ): void {
    const definitions = this.definitions();

    if (is(bo, "bpmn:MessageFlow")) {
      const collaboration = definitions
        ? collaborationOf(definitions)
        : undefined;
      if (collaboration)
        undo.push(addToContainer(collaboration, bo, "messageFlows"));
      return;
    }

    if (is(bo, "bpmn:DataInputAssociation")) {
      const activityBo = boOf(target);
      if (activityBo) {
        undo.push(addToContainer(activityBo, bo, "dataInputAssociations"));
      }
      return;
    }
    if (is(bo, "bpmn:DataOutputAssociation")) {
      const activityBo = boOf(source);
      if (activityBo) {
        undo.push(addToContainer(activityBo, bo, "dataOutputAssociations"));
      }
      return;
    }

    const container =
      semanticContainerOf(connection.parent) ??
      semanticContainerOf(source?.parent) ??
      semanticContainerOf(target?.parent);
    if (!container) return;
    undo.push(addToContainer(container, bo, containmentProperty(bo)));
  }

  private onConnectionDelete(context: CommandContext): void {
    const connection = context["connection"] as BpmnConnection | undefined;
    if (!connection) return;
    const undo = reverts(context);
    const bo = boOf(connection);
    if (!bo) return;

    const sourceBo = boOf(
      (context["source"] as BpmnElement | undefined) ?? connection.source,
    );
    const targetBo = boOf(
      (context["target"] as BpmnElement | undefined) ?? connection.target,
    );

    // `default` flow: whoever deletes the default exit of a gateway must take
    // the back reference along. Otherwise `default` points into nothing on
    // the next save and moddle silently swallows it.
    if (sourceBo && sourceBo["default"] === bo) {
      undo.push(setProperty(sourceBo, "default", undefined));
    }

    if (sourceBo) undo.push(removeRef(sourceBo, "outgoing", bo));
    if (targetBo) undo.push(removeRef(targetBo, "incoming", bo));

    const di = this.diOf(connection);
    const definitions = this.definitions();
    if (di && definitions) {
      const plane = planeOfDi(definitions, di) ?? this.planeOf(connection);
      if (plane) undo.push(removeDi(plane, di));
    }

    const parent = bo["$parent"];
    if (isModdleElement(parent)) {
      undo.push(removeFromContainer(parent, bo, this.connectionProperty(bo)));
    }
  }

  private connectionProperty(bo: ModdleElement): string {
    if (is(bo, "bpmn:MessageFlow")) return "messageFlows";
    if (is(bo, "bpmn:DataInputAssociation")) return "dataInputAssociations";
    if (is(bo, "bpmn:DataOutputAssociation")) return "dataOutputAssociations";
    if (is(bo, "bpmn:Association")) return "artifacts";
    return "flowElements";
  }

  private onConnectionGeometry(context: CommandContext): void {
    const connection = context["connection"] as BpmnConnection | undefined;
    if (!connection) return;
    const undo = reverts(context);
    const di = this.diOf(connection);
    if (di) undo.push(this.bpmnFactory.setWaypoints(di, connection.waypoints));

    // `connection.move` can change the container (edge into a SubProcess):
    // then `flowElements` moves too.
    const bo = boOf(connection);
    if (!bo || is(bo, "bpmn:MessageFlow")) return;
    const oldParent = context["oldParent"] as BpmnParent | undefined;
    if (!oldParent) return;
    const oldContainer = semanticContainerOf(oldParent);
    const newContainer = semanticContainerOf(connection.parent);
    if (newContainer && oldContainer !== newContainer) {
      this.moveSemantic(bo, oldContainer, newContainer, undo);
    }
  }

  /**
   * Reconnecting an edge: `sourceRef`/`targetRef`, **both** lists on **both**
   * the old and the new nodes, and the waypoints. The case that Plan §2.3.1
   * names as the second example.
   */
  private onConnectionReconnect(context: CommandContext): void {
    const connection = context["connection"] as BpmnConnection | undefined;
    if (!connection) return;
    const undo = reverts(context);
    const bo = boOf(connection);
    if (!bo) return;

    const oldSource = boOf(context["oldSource"] as BpmnElement | undefined);
    const oldTarget = boOf(context["oldTarget"] as BpmnElement | undefined);
    const newSource = boOf(
      (context["newSource"] as BpmnElement | undefined) ?? connection.source,
    );
    const newTarget = boOf(
      (context["newTarget"] as BpmnElement | undefined) ?? connection.target,
    );

    // Adding only for sequence flows (see `wireEndpoints`), **removing**, on
    // the other hand, always: a legacy file can wrongly list a message flow
    // in the lists, and then reconnecting must remove it from there as well.
    const twoSided = is(bo, "bpmn:SequenceFlow");

    if (newSource && newSource !== oldSource) {
      if (oldSource) {
        if (oldSource["default"] === bo) {
          undo.push(setProperty(oldSource, "default", undefined));
        }
        undo.push(removeRef(oldSource, "outgoing", bo));
      }
      undo.push(setProperty(bo, "sourceRef", newSource));
      if (twoSided) undo.push(addRef(newSource, "outgoing", bo));
    }

    if (newTarget && newTarget !== oldTarget) {
      if (oldTarget) undo.push(removeRef(oldTarget, "incoming", bo));
      undo.push(setProperty(bo, "targetRef", newTarget));
      if (twoSided) undo.push(addRef(newTarget, "incoming", bo));
    }

    const di = this.diOf(connection);
    if (di) undo.push(this.bpmnFactory.setWaypoints(di, connection.waypoints));
  }

  // -------------------------------------------------------------------------
  // Attaching
  // -------------------------------------------------------------------------

  private onUpdateAttachment(context: CommandContext): void {
    const shape = context["shape"] as BpmnShape | undefined;
    if (!shape) return;
    const undo = reverts(context);
    const bo = boOf(shape);
    if (!bo) return;

    const newHost = context["newHost"] as BpmnShape | undefined;
    const hostBo = boOf(newHost);
    undo.push(setProperty(bo, "attachedToRef", hostBo));

    // A detached boundary event remains a `bpmn:BoundaryEvent` without a
    // host — that is an invalid model. The rules therefore forbid detaching;
    // here only the state that `diagram-js` produced is tracked, so that the
    // invariant *reports* the error instead of hiding it.
    if (hostBo) {
      const container = semanticContainerOf(newHost?.parent);
      const currentContainer = isModdleElement(bo["$parent"])
        ? bo["$parent"]
        : undefined;
      if (container && currentContainer !== container) {
        this.moveSemantic(bo, currentContainer, container, undo);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Properties and label
  // -------------------------------------------------------------------------

  /**
   * After `element.updateProperties` the semantics have already been written
   * by the handler (that is also where the way back lives). What remains
   * here is keeping the other two trees in step: a changed `id` must arrive
   * in the `elementRegistry` — the handler takes care of that — and a changed
   * label needs a label box in the DI.
   */
  private onUpdateProperties(context: CommandContext): void {
    const element = context["element"] as BpmnElement | undefined;
    if (!element) return;
    const undo = reverts(context);
    this.syncLabelBox(element, undo);
  }

  private onUpdateLabel(context: CommandContext): void {
    const element = context["element"] as BpmnElement | undefined;
    if (!element) return;
    this.syncLabelBox(element, reverts(context));
  }

  private syncLabelBox(element: BpmnElement, undo: Revert[]): void {
    const target = isLabel(element)
      ? ((element as BpmnShape).labelTarget ?? element)
      : element;
    const di = this.diOf(target);
    if (!di) return;
    const labelShape = Array.isArray(target.labels)
      ? target.labels[0]
      : undefined;
    if (labelShape) {
      undo.push(writeLabelBounds(this.bpmnFactory, di, labelShape));
      return;
    }
    const text = boOf(target)?.["name"];
    if (typeof text === "string" && text !== "") {
      undo.push(
        writeLabelBounds(this.bpmnFactory, di, externalLabelBounds(target, di)),
      );
    }
  }
}

export default BpmnUpdater;

/**
 * Does a data association point to `target`? Both ends are checked, and
 * `sourceRef` also as a collection property — the schema allows several
 * there.
 */
function referencesElement(
  assoc: ModdleElement,
  target: ModdleElement,
): boolean {
  for (const property of ["sourceRef", "targetRef"] as const) {
    const value = assoc[property];
    if (value === target) return true;
    if (Array.isArray(value) && value.includes(target)) return true;
  }
  return false;
}

/** Tests only: are all three trees connected at an element? */
export function isFullyLinked(element: BpmnElement): boolean {
  return (
    isModdleElement(element.businessObject) &&
    (isLabel(element) || isModdleElement(element.di)) &&
    (isShapeElement(element) || isConnectionElement(element))
  );
}
