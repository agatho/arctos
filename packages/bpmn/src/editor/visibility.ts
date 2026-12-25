/**
 * [ARCTOS-FULL-2026-08-31 · OP-033] What the user can see — and what is
 * therefore operable.
 *
 * ── The finding ───────────────────────────────────────────────────────
 *
 * `shape.toggleCollapse` collapses a sub-process. `diagram-js` does **not**
 * remove its children from the `elementRegistry` in doing so; it sets
 * `hidden = true` on them (A1 §7.5, B1 §7.3). Measured on `COLLABORATION`:
 * after collapsing `Sub_A`, `Sub_Start`, `Sub_End` and `Sub_Flow` are still
 * in the registry, `Ctrl+A` selects them too, and the announcement still
 * says "15 elements selected" — the same number as before collapsing,
 * although three of them are not on the screen.
 *
 * For a sighted user this is a nuisance (deleting hits more than looks
 * selected). For a screen reader user it is orientation itself: the
 * announcement is their only information about what is currently selected.
 *
 * ── The decision that A1 §7.5 left open ───────────────────────────────
 *
 * A1 §7.5 recorded: "To be clarified before building the selection." Two
 * answers were on the table.
 *
 * **(A) Remove the children from the registry on collapse** and recreate
 * them on expand. That would be the tidy registry — and the most expensive
 * path imaginable. The children carry object identity: the `CommandStack`
 * holds them in the contexts of all previous commands, and `attachers`,
 * `labels`, `incoming`/`outgoing` and `labelTarget` are references to
 * exactly these objects. An expand that creates new objects turns every
 * older undo into an operation on corpses. The effort would be spent on a
 * problem that does not lie in the model at all: the DI stays valid on
 * collapse (A1 §7.5 states this explicitly), and the export remains correct.
 *
 * **(B) Take `hidden` as the truth and bind the INTERACTION to it.**
 * `hidden` is the representation that `diagram-js` itself keeps for "in the
 * tree, but not shown"; `label-support`, `attach-support` and the renderer
 * rely on it. The defect is entirely one of interaction — what may be
 * selected, jumped to, connected and counted.
 *
 * **Chosen: (B).** One rule, in one place: *an invisible element is not an
 * operable element.* It thereby applies to `Ctrl+A`, to the candidate lists
 * of the connect and container modes, to `Tab` in label mode, to search and
 * to the question of whether a spot on the canvas is free — instead of being
 * decided seven times separately.
 *
 * ── The price of this decision, named openly ──────────────────────────
 *
 * Search (`Find.ts`) now **no longer** finds an element in a collapsed
 * sub-process. That is right as long as there is no drill-down (OP-018):
 * selecting a match that one then cannot see is worse than no match. As soon
 * as drill-down exists, search is the first place that needs it — it should
 * then find AND open the level. The note is here because this is where the
 * decision is made.
 */

import type { BpmnElement, BpmnShape } from "../modeling/types";

/**
 * Deliberately the narrowest form this file needs, and not `ElementRegistry`
 * from `diagram-js`: the interaction layer works throughout against
 * `ElementRegistryLike` from `./types` (the same signature), and the test
 * bench passes the real registry in. A file that has to serve both worlds
 * would otherwise require a cast at every call site.
 */
interface RegistryLike {
  getAll(): BpmnElement[];
}

/**
 * Is this element invisible on the canvas?
 *
 * Not just `element.hidden`: with nested sub-processes, `diagram-js` sets
 * the flag on the children of the level that was collapsed. A grandchild can
 * be marked visible while its parent is hidden — so the chain has to be
 * checked as well. Label shapes inherit the visibility of their target, even
 * if they hang elsewhere in the tree.
 */
export function isHiddenInDiagram(element: BpmnElement | undefined): boolean {
  let current: BpmnElement | undefined = element;
  const seen = new Set<BpmnElement>();
  while (current && !seen.has(current)) {
    seen.add(current);
    if ((current as { hidden?: boolean }).hidden === true) return true;
    const target = (current as BpmnShape).labelTarget;
    if (target && !seen.has(target) && isHiddenInDiagram(target)) return true;
    current = current.parent as BpmnElement | undefined;
  }
  return false;
}

/** The inverse — the form that reads well in `filter(...)`. */
export function isVisibleInDiagram(element: BpmnElement | undefined): boolean {
  return element !== undefined && !isHiddenInDiagram(element);
}

/**
 * All elements the user can see and can therefore operate.
 *
 * **This function is the only permitted way to iterate over all elements in
 * `src/editor/`.** `test/editor/visibility.test.ts` checks this via the
 * source text: a new `elementRegistry.getAll()` in this layer turns the test
 * red. The reason is the finding itself — OP-033 was not one forgotten
 * filter, but seven enumerations, each of which looked plausible on its own.
 */
export function visibleElements(registry: RegistryLike): BpmnElement[] {
  return registry.getAll().filter(isVisibleInDiagram);
}
