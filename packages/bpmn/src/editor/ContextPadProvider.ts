/// <reference lib="dom" />

/**
 * The context menu on the element (ContextPad).
 *
 * What is offered is what is obvious **at this point** — and only what the
 * rules also permit at this point. A menu entry that says "not possible" when
 * clicked is worse than a missing entry: it costs an interaction step and
 * teaches the user not to trust the menu. That is why `rules.allowed(…)` is
 * asked **when building** the menu, not only when triggering.
 *
 * The entries are real `<button>`s with `aria-label` — the `diagram-js`
 * framework otherwise creates `<div class="entry">` with `title`, which works
 * with the mouse and not with the keyboard. The framework provides
 * `entry.html` precisely for this.
 */

import type { EditorAnnouncer } from "./announce";
import type { EditorConfiguration } from "./config";
import type { ConnectMode } from "./ConnectMode";
import type { ContainerMode } from "./ContainerMode";
import type { BpmnCopyPaste } from "./CopyPaste";
import type { AlignDistribute } from "./AlignDistribute";
import type { BendpointEditing } from "./BendpointEditing";
import type { ElementCreation } from "./ElementCreation";
import type { LabelEditing } from "./LabelEditing";
import type { ReplaceMenu } from "./ReplaceMenu";
import { describe } from "./ElementCreation";
import { escapeHtml } from "./dom";
import { textFrom, type BpmnText } from "../i18n/text";
import type { ProbeFactory } from "./probe";
import { boOf, is, isAny } from "../modeling/util";
import type {
  BpmnConnection,
  BpmnElement,
  BpmnShape,
  ModelingLike,
  PaletteItem,
  RulesLike,
  SelectionLike,
} from "./types";

interface ContextPadLike {
  registerProvider(provider: unknown): void;
  close(): void;
}

interface InjectorLike {
  get<T>(name: string, strict?: boolean): T | null;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-018] The slice of plane navigation that the
 * context menu needs. The service is plugged in by `BpmnCanvas`; a third-party
 * `diagram-js` setup without it loses only this one entry.
 */
interface PlaneNavigationLike {
  canDrillDown(elementId: string): boolean;
  drillDown(elementId: string): boolean;
}

type EntryAction = (
  event: Event,
  target: BpmnElement | BpmnElement[],
  autoActivate: boolean,
) => unknown;

interface ContextPadEntry {
  action: Record<string, EntryAction>;
  className?: string;
  group?: string;
  html?: string;
  title?: string;
}

/**
 * Additional entries that do not exist in the palette. The `group` values
 * are the palette's group identifiers (`catalog.ts`), not text.
 */
function boundaryItem(text: BpmnText): PaletteItem {
  return {
    id: "append.boundary-event",
    type: "bpmn:BoundaryEvent",
    title: text.t("editor.contextPad.boundaryItem.title"),
    group: "events",
    eventDefinitionType: "bpmn:TimerEventDefinition",
    description: text.t("editor.contextPad.boundaryItem.description"),
  };
}

function annotationItem(text: BpmnText): PaletteItem {
  return {
    id: "append.text-annotation",
    type: "bpmn:TextAnnotation",
    title: text.t("editor.contextPad.annotationItem.title"),
    group: "artifacts",
    description: text.t("editor.contextPad.annotationItem.description"),
  };
}

/** The three appendages that most often follow in the flow. */
const APPEND_IDS = [
  "create.task",
  "create.exclusive-gateway",
  "create.end-event",
] as const;

export class ArctosContextPadProvider {
  static $inject = [
    "contextPad",
    "injector",
    "modeling",
    "rules",
    "selection",
    "editorConfig",
    "editorAnnouncer",
    "probeFactory",
  ];

  private readonly text: BpmnText;

  constructor(
    private readonly contextPad: ContextPadLike,
    private readonly injector: InjectorLike,
    private readonly modeling: ModelingLike,
    private readonly rules: RulesLike,
    private readonly selection: SelectionLike,
    private readonly config: EditorConfiguration,
    private readonly announcer: EditorAnnouncer,
    private readonly probes: ProbeFactory,
  ) {
    this.text = textFrom(injector);
    contextPad.registerProvider(this);
  }

  // -------------------------------------------------------------------------

  getContextPadEntries(element: BpmnElement): Record<string, ContextPadEntry> {
    if (!this.config.editable) return {};
    const entries: Record<string, ContextPadEntry> = {};
    const shape = element as BpmnShape;
    if (shape.labelTarget !== undefined) return {};

    const isConnection = Array.isArray((element as BpmnConnection).waypoints);

    // -- label -------------------------------------------------------------
    const labelEditing = this.injector.get<LabelEditing>("labelEditing", false);
    if (labelEditing?.canEdit(element)) {
      entries["edit.label"] = this.entry(
        this.text.t("editor.contextPad.editLabel"),
        "edit",
        "bpmn-icon-screw-wrench",
        () => {
          this.contextPad.close();
          labelEditing.activate(element);
        },
      );
    }

    if (!isConnection) {
      // -- connect --------------------------------------------------------
      const connectMode = this.injector.get<ConnectMode>("connectMode", false);
      if (connectMode) {
        entries["connect"] = this.entry(
          this.text.t("editor.contextPad.connect"),
          "connect",
          "bpmn-icon-connection-multi",
          () => {
            this.contextPad.close();
            connectMode.start(element);
          },
        );
      }

      // -- append ---------------------------------------------------------
      const creation = this.injector.get<ElementCreation>(
        "elementCreation",
        false,
      );
      if (creation) {
        for (const id of APPEND_IDS) {
          const item = this.config.paletteItems.find(
            (candidate) => candidate.id === id,
          );
          if (!item) continue;
          if (!this.canAppend(shape, item)) continue;
          entries[`append.${id}`] = this.entry(
            this.text.t("editor.contextPad.append", { title: item.title }),
            "append",
            item.className ?? "",
            () => {
              this.contextPad.close();
              creation.append(shape, item);
            },
          );
        }
        const annotation = annotationItem(this.text);
        if (this.canAppend(shape, annotation)) {
          entries["append.text-annotation"] = this.entry(
            this.text.t("editor.contextPad.appendAnnotation"),
            "append",
            "bpmn-icon-text-annotation",
            () => {
              this.contextPad.close();
              creation.append(shape, annotation);
            },
          );
        }
        // [ARCTOS-FULL-2026-08-31 · OP-019] The reverse route: attach **this**
        // event to an activity. It runs via the container change (`m`),
        // because that is where the question "where does this belong?" is
        // already asked; the context menu only lists it so that it can be
        // found with the mouse.
        const containerMode = this.injector.get<ContainerMode>(
          "containerMode",
          false,
        );
        if (
          containerMode &&
          isAny(boOf(shape), [
            "bpmn:IntermediateCatchEvent",
            "bpmn:IntermediateThrowEvent",
            "bpmn:BoundaryEvent",
          ])
        ) {
          entries["attach.to-activity"] = this.entry(
            this.text.t("editor.contextPad.attachToActivity"),
            "append",
            "bpmn-icon-intermediate-event-catch-timer",
            () => {
              this.contextPad.close();
              containerMode.start([shape]);
            },
          );
        }
        if (
          this.rules.allowed("shape.attach", {
            shape: this.probes.shape("bpmn:BoundaryEvent"),
            target: shape,
          }) === "attach"
        ) {
          entries["attach.boundary"] = this.entry(
            this.text.t("editor.contextPad.attachBoundary"),
            "append",
            "bpmn-icon-intermediate-event-catch-timer",
            () => {
              this.contextPad.close();
              creation.attachBoundary(shape, boundaryItem(this.text));
            },
          );
        }
      }

      // -- open plane -----------------------------------------------------
      // [ARCTOS-FULL-2026-08-31 · OP-018] The mouse route to drill-down
      // alongside the double-click. The entry only appears when there really
      // is a separate `BPMNPlane` behind the element — in the corpus that is
      // true of one in four nested subprocesses. An entry that says "not
      // possible" for the other three would be exactly the menu entry that
      // the header of this file rules out.
      const planes = this.injector.get<PlaneNavigationLike>(
        "planeNavigation",
        false,
      );
      if (planes?.canDrillDown(shape.id) === true) {
        entries["plane.drill-down"] = this.entry(
          this.text.t("editor.contextPad.drillDown"),
          "navigate",
          "bpmn-icon-subprocess-expanded",
          () => {
            this.contextPad.close();
            planes.drillDown(shape.id);
          },
        );
      }

      // -- change type ----------------------------------------------------
      const replaceMenu = this.injector.get<ReplaceMenu>("replaceMenu", false);
      if (replaceMenu && replaceMenu.optionsFor(shape).length > 0) {
        entries["replace"] = this.entry(
          this.text.t("editor.contextPad.replace"),
          "edit",
          "bpmn-icon-screw-wrench",
          () => {
            this.contextPad.close();
            replaceMenu.openFor(shape);
          },
        );
      }

      // -- Lanes ----------------------------------------------------------
      if (isAny(boOf(shape), ["bpmn:Participant", "bpmn:Lane"])) {
        entries["lane.add.below"] = this.entry(
          this.text.t("editor.contextPad.addLaneBelow"),
          "structure",
          "bpmn-icon-lane-insert-below",
          () => {
            this.contextPad.close();
            this.modeling.addLane(shape, "bottom");
            this.announcer.announce(
              this.text.t("editor.contextPad.laneAddedBelow", {
                element: describe(shape, this.text),
              }),
            );
          },
        );
        if (is(boOf(shape), "bpmn:Lane")) {
          entries["lane.remove"] = this.entry(
            this.text.t("editor.contextPad.removeLane"),
            "structure",
            "bpmn-icon-lane-divide-two",
            () => {
              this.contextPad.close();
              this.modeling.removeLane(shape);
              this.announcer.announce(
                this.text.t("editor.contextPad.laneRemoved"),
              );
            },
          );
        }
      }
    } else {
      // -- edges ----------------------------------------------------------
      const bendpoints = this.injector.get<BendpointEditing>(
        "bendpointEditing",
        false,
      );
      const connection = element as BpmnConnection;
      if (bendpoints) {
        entries["bendpoint.add"] = this.entry(
          this.text.t("editor.contextPad.addBendpoint"),
          "edit",
          "bpmn-icon-connection",
          () => {
            this.contextPad.close();
            bendpoints.add(connection);
          },
        );
      }
      const connectMode = this.injector.get<ConnectMode>("connectMode", false);
      if (connectMode) {
        entries["reconnect.start"] = this.entry(
          this.text.t("editor.contextPad.reconnectStart"),
          "connect",
          "bpmn-icon-connection-multi",
          () => {
            this.contextPad.close();
            connectMode.startReconnect(connection, "source");
          },
        );
        entries["reconnect.end"] = this.entry(
          this.text.t("editor.contextPad.reconnectEnd"),
          "connect",
          "bpmn-icon-connection-multi",
          () => {
            this.contextPad.close();
            connectMode.startReconnect(connection, "target");
          },
        );
      }
    }

    // -- delete -----------------------------------------------------------
    if (this.canDelete([element])) {
      entries["delete"] = this.entry(
        this.text.t("editor.contextPad.delete"),
        "remove",
        "bpmn-icon-trash",
        () => {
          this.contextPad.close();
          this.remove([element]);
        },
      );
    }

    return entries;
  }

  getMultiElementContextPadEntries(
    elements: BpmnElement[],
  ): Record<string, ContextPadEntry> {
    if (!this.config.editable) return {};
    const entries: Record<string, ContextPadEntry> = {};
    const align = this.injector.get<AlignDistribute>("alignDistribute", false);
    if (align) {
      const alignments: ReadonlyArray<[string, string]> = [
        ["left", this.text.t("editor.contextPad.alignLeft")],
        ["center", this.text.t("editor.contextPad.alignCenter")],
        ["right", this.text.t("editor.contextPad.alignRight")],
        ["top", this.text.t("editor.contextPad.alignTop")],
        ["middle", this.text.t("editor.contextPad.alignMiddle")],
        ["bottom", this.text.t("editor.contextPad.alignBottom")],
      ];
      for (const [id, title] of alignments) {
        entries[`align.${id}`] = this.entry(
          title,
          "align",
          `bpmn-icon-align-${id}`,
          () => {
            this.contextPad.close();
            align.align(id as never, elements);
          },
        );
      }
      entries["distribute.horizontal"] = this.entry(
        this.text.t("editor.contextPad.distributeHorizontal"),
        "align",
        "bpmn-icon-distribute-horizontal",
        () => {
          this.contextPad.close();
          align.distribute("horizontal", elements);
        },
      );
      entries["distribute.vertical"] = this.entry(
        this.text.t("editor.contextPad.distributeVertical"),
        "align",
        "bpmn-icon-distribute-vertical",
        () => {
          this.contextPad.close();
          align.distribute("vertical", elements);
        },
      );
    }

    const copyPaste = this.injector.get<BpmnCopyPaste>("bpmnCopyPaste", false);
    if (copyPaste) {
      entries["copy"] = this.entry(
        this.text.t("editor.contextPad.copy"),
        "edit",
        "bpmn-icon-copy",
        () => {
          this.contextPad.close();
          copyPaste.copy(elements);
        },
      );
    }

    if (this.canDelete(elements)) {
      entries["delete"] = this.entry(
        this.text.t("editor.contextPad.deleteSelection"),
        "remove",
        "bpmn-icon-trash",
        () => {
          this.contextPad.close();
          this.remove(elements);
        },
      );
    }
    return entries;
  }

  // -------------------------------------------------------------------------

  /** Delete with announcement — the one route the keyboard uses too. */
  remove(elements: readonly BpmnElement[]): void {
    const removable = this.removable(elements);
    if (removable.length === 0) {
      this.announcer.reject(this.text.t("editor.contextPad.nothingToDelete"));
      return;
    }
    const names = removable
      .map((element) => describe(element, this.text))
      .join(", ");
    this.modeling.removeElements([...removable]);
    this.selection.select(null);
    this.announcer.announce(
      this.text.t("editor.contextPad.deleted", { names }),
    );
  }

  canDelete(elements: readonly BpmnElement[]): boolean {
    return this.removable(elements).length > 0;
  }

  private removable(elements: readonly BpmnElement[]): BpmnElement[] {
    const allowed = this.rules.allowed("elements.delete", {
      elements: [...elements],
    });
    if (Array.isArray(allowed)) return allowed as BpmnElement[];
    return allowed === true ? [...elements] : [];
  }

  private canAppend(source: BpmnShape, item: PaletteItem): boolean {
    const target = this.probes.shapeIn(item.type, source.parent);
    const result = this.rules.allowed("connection.create", { source, target });
    if (result === true) return true;
    return (
      typeof result === "object" &&
      result !== null &&
      typeof (result as { type?: unknown }).type === "string"
    );
  }

  private entry(
    title: string,
    group: string,
    className: string,
    action: () => void,
  ): ContextPadEntry {
    return {
      group,
      title,
      className,
      html:
        `<button type="button" class="entry" aria-label="${escapeHtml(title)}">` +
        `<span class="djs-context-pad-icon" aria-hidden="true"></span></button>`,
      action: {
        click: (event: Event) => {
          action();
          event.preventDefault();
          event.stopPropagation();
        },
      },
    };
  }
}

export default ArctosContextPadProvider;
