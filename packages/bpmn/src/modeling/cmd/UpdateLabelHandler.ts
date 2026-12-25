/**
 * `element.updateLabel` — change a label (brief, item 7).
 *
 * Separate from `updateProperties`, because the label is more than a
 * property: it decides whether there is an **external label shape**. The
 * handler writes the text, the `postExecute` creates or removes the shape —
 * as a command of its own, so that an `undo` reverts both together.
 *
 * Which field carries the text depends on the type: `bpmn:TextAnnotation`
 * uses `text`, everything else `name`. That is not a subtlety — whoever
 * writes `name` on an annotation produces a file in which the text is shown
 * in the editor and missing in a third-party tool.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-030] `bpmn:Group` is the third case, and the
 * only one in which the text does **not hang on the element at all**: a
 * group carries no name but a reference `categoryValueRef` to a
 * `bpmn:CategoryValue`, which sits as a `bpmn:Category` under
 * `bpmn:Definitions`. `bpmn:Group` has no `name` attribute in the schema —
 * whoever sets it anyway gets no error but silence: `moddle` keeps the
 * property in memory and leaves it out on writing.
 *
 * What that meant in operation (measured, not assumed): the user renames a
 * group, the editor keeps showing the OLD text — because `labelText()` has
 * always read correctly from `categoryValueRef.value` — and on saving the
 * input is gone without a trace. Not only "when exchanging with other
 * tools": already in our own round trip.
 */

import type { BpmnFactory } from "../BpmnFactory";
import type { BpmnElement, BpmnShape, ModdleElement } from "../types";
import { boOf, is, isLabel, isModdleElement } from "../util";

export interface UpdateLabelContext {
  element: BpmnElement;
  newLabel: string;
  oldLabel?: string;
  oldExisted?: boolean;
  /** Undoing the group branch — see {@link UpdateLabelHandler}. */
  undoCategory?: () => void;
}

/**
 * The property in which a type keeps its label.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-030] For `bpmn:Group` there is none — the
 * text sits in a different object. The function therefore returns
 * `undefined` instead of returning `"name"` and thereby perpetuating the lie
 * that made up the defect. Callers outside this handler treat `undefined` as
 * "this type is not labelled via a single property".
 */
export function labelProperty(element: BpmnElement): string | undefined {
  const bo = boOf(element);
  if (is(bo, "bpmn:Group")) return undefined;
  return is(bo, "bpmn:TextAnnotation") ? "text" : "name";
}

export class UpdateLabelHandler {
  static $inject = ["bpmnFactory"];

  constructor(private readonly bpmnFactory: BpmnFactory) {}

  execute(context: UpdateLabelContext): BpmnElement[] {
    const target = targetOf(context.element);
    const bo = boOf(target);
    if (!bo) return [context.element];

    if (is(bo, "bpmn:Group")) {
      context.undoCategory = this.writeCategoryValue(bo, context.newLabel);
      return this.dirty(target);
    }

    const property = labelProperty(target)!;
    context.oldExisted = property in bo;
    context.oldLabel =
      typeof bo[property] === "string" ? (bo[property] as string) : undefined;
    bo[property] = context.newLabel;

    return this.dirty(target);
  }

  revert(context: UpdateLabelContext): BpmnElement[] {
    const target = targetOf(context.element);
    const bo = boOf(target);
    if (!bo) return [context.element];

    if (context.undoCategory) {
      context.undoCategory();
      context.undoCategory = undefined;
      return this.dirty(target);
    }

    const property = labelProperty(target);
    if (property === undefined) return this.dirty(target);
    if (context.oldExisted) {
      bo[property] = context.oldLabel;
    } else {
      delete bo[property];
    }
    return this.dirty(target);
  }

  /**
   * Writes the text of a group and returns the way back.
   *
   * Three cases, and the third is the one from which garbage in the document
   * otherwise arises:
   *
   *  1. There already is a `categoryValueRef` → change only its `value`. The
   *     `bpmn:Category` stays where it is; other groups can point to the
   *     same value, and replacing it here would be a silent change to other
   *     elements.
   *  2. There is none and the new text is not empty → create a
   *     `bpmn:Category` with exactly one `bpmn:CategoryValue` and hang it
   *     under `definitions.rootElements`. A category of its OWN and not an
   *     existing one reused: `bpmn:Category` itself carries a `name` and is
   *     thus a domain classification, not a storage compartment — sharing
   *     someone else's folder because it happens to be there changes its
   *     meaning.
   *  3. There is none and the new text is empty → create **nothing**. An
   *     empty label is not an element but nothing; `needsLabelShape()`
   *     follows the same rule for the label shape. Otherwise every accidental
   *     Enter in the label field would leave an empty category in the file.
   */
  private writeCategoryValue(bo: ModdleElement, text: string): () => void {
    const existing = bo["categoryValueRef"];
    if (isModdleElement(existing)) {
      const had = Object.hasOwn(existing, "value");
      const previous = existing["value"];
      existing["value"] = text;
      return () => {
        if (had) existing["value"] = previous;
        else delete existing["value"];
      };
    }

    if (text.trim() === "") return () => undefined;

    const definitions = this.bpmnFactory.getDefinitions();
    if (!definitions) {
      // Without a document there is no `rootElements` that the category would
      // belong in. Better to write nothing than a reference to an object
      // that is not written along on export — that would again be exactly
      // the silent loss that OP-030 means.
      return () => undefined;
    }

    const category = this.bpmnFactory.create(
      "bpmn:Category",
      {},
      {
        parent: definitions,
      },
    );
    const categoryValue = this.bpmnFactory.create(
      "bpmn:CategoryValue",
      { value: text },
      { parent: category },
    );
    category["categoryValue"] = [categoryValue];

    const roots = Array.isArray(definitions["rootElements"])
      ? (definitions["rootElements"] as ModdleElement[])
      : [];
    definitions["rootElements"] = roots;
    roots.push(category);
    bo["categoryValueRef"] = categoryValue;

    return () => {
      delete bo["categoryValueRef"];
      const at = roots.indexOf(category);
      if (at >= 0) roots.splice(at, 1);
      // Return the IDs, otherwise an undo/redo cycle counts the counters up
      // and the next `Category_…` is named differently than the first time.
      const categoryId = category.id;
      const valueId = categoryValue.id;
      if (typeof categoryId === "string")
        this.bpmnFactory.releaseId(categoryId);
      if (typeof valueId === "string") this.bpmnFactory.releaseId(valueId);
    };
  }

  private dirty(target: BpmnElement): BpmnElement[] {
    const labels = Array.isArray(target.labels) ? target.labels : [];
    return [target, ...labels];
  }
}

function targetOf(element: BpmnElement): BpmnElement {
  return isLabel(element)
    ? ((element as BpmnShape).labelTarget ?? element)
    : element;
}

export default UpdateLabelHandler;
