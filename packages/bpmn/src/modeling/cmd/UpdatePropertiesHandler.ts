/**
 * `element.updateProperties` — change the properties of a semantic object.
 *
 * A dedicated handler instead of an interceptor, because the inverse has to be
 * **exact** here: `undefined` and "property was not set" are distinguishable
 * in `moddle`, and an undo that leaves a never-set property behind as
 * `undefined` produces an empty attribute on write. The handler therefore
 * remembers not the value but the **state** (present/not present plus value).
 *
 * Special case `id`: it lives in three trees. Semantically on the
 * businessObject, graphically as the key of the `elementRegistry`, and in the
 * DI **not** at all — the DI refers via object identity, not via the id. That
 * is exactly why an ID change is cheap here and expensive in a string-based
 * model.
 */

import type ElementRegistry from "diagram-js/lib/core/ElementRegistry.js";
import type { BpmnElement, ModdleElement } from "../types";
import { boOf, isModdleElement } from "../util";

interface Snapshot {
  readonly existed: boolean;
  readonly value: unknown;
}

export interface UpdatePropertiesContext {
  element: BpmnElement;
  properties: Record<string, unknown>;
  /** Set when the target is not the businessObject itself. */
  moddleElement?: ModdleElement;
  oldProperties?: Record<string, Snapshot>;
  oldId?: string;
  changed?: BpmnElement[];
}

export class UpdatePropertiesHandler {
  static $inject = ["elementRegistry"];

  constructor(private readonly elementRegistry: ElementRegistry) {}

  execute(context: UpdatePropertiesContext): BpmnElement[] {
    const element = context.element;
    const target = context.moddleElement ?? boOf(element);
    if (!isModdleElement(target)) return [element];

    const snapshots: Record<string, Snapshot> = {};
    for (const [key, value] of Object.entries(context.properties)) {
      // `Object.hasOwn`, not `in`: `moddle` stores schema default values on
      // the **prototype chain**. With `in`, every property with a default
      // would count as "present", and the undo would write the default value
      // back as an own property — which on export would produce an attribute
      // that never appeared in the input.
      snapshots[key] = {
        existed: Object.hasOwn(target, key),
        value: target[key],
      };
      if (value === undefined) {
        delete target[key];
      } else {
        target[key] = value;
      }
    }
    context.oldProperties = snapshots;

    const nextId = context.properties["id"];
    if (typeof nextId === "string" && nextId !== element.id) {
      context.oldId = element.id;
      this.elementRegistry.updateId(element as never, nextId);
      element.id = nextId;
    }

    context.changed = [element];
    return context.changed;
  }

  revert(context: UpdatePropertiesContext): BpmnElement[] {
    const element = context.element;
    const target = context.moddleElement ?? boOf(element);

    if (context.oldId !== undefined) {
      this.elementRegistry.updateId(element as never, context.oldId);
      element.id = context.oldId;
      delete context.oldId;
    }

    if (isModdleElement(target) && context.oldProperties) {
      for (const [key, snapshot] of Object.entries(context.oldProperties)) {
        if (snapshot.existed) {
          target[key] = snapshot.value;
        } else {
          delete target[key];
        }
      }
    }
    return [element];
  }
}

export default UpdatePropertiesHandler;
