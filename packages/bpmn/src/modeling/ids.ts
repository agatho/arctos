/**
 * ID allocation across the **entire** definitions document.
 *
 * Plan §2.3.1 names collision-free IDs as one of the traps of the
 * `BpmnUpdater`. The trap is subtler than it sounds: it is not enough to
 * check against the elements of *one* plane. A BPMN file has a single ID
 * space across `rootElements`, all `flowElements` of all processes,
 * `laneSets`, `artifacts`, the entire DI and every extension element. Anyone
 * who only looks at the visible process creates a collision with an element
 * in a pool nobody is currently looking at — and `moddle` does not complain
 * on write.
 *
 * Hence: read the document once, then keep books on every allocation **and
 * every release**. Release is needed so that undo does not burn an ID
 * permanently and a redo gets the same ID back.
 */

import type { ModdleElement } from "./types";
import { walkDocument } from "./invariants";

/** `bpmn:UserTask` → `UserTask`, `bpmndi:BPMNShape` → `BPMNShape`. */
export function localName(type: string): string {
  const index = type.indexOf(":");
  return index === -1 ? type : type.slice(index + 1);
}

export class BpmnIds {
  private readonly used = new Set<string>();
  private readonly counters = new Map<string, number>();

  constructor(definitions?: ModdleElement) {
    if (definitions) this.scan(definitions);
  }

  /** Adds every ID occurring in the document to the inventory. */
  scan(definitions: ModdleElement): void {
    for (const { element } of walkDocument(definitions)) {
      const id = element["id"];
      if (typeof id === "string" && id !== "") this.used.add(id);
      // Unknown attributes can carry IDs as well (`$attrs["id"]`).
      const attrs = element["$attrs"];
      if (attrs && typeof attrs === "object") {
        const raw = (attrs as Record<string, unknown>)["id"];
        if (typeof raw === "string" && raw !== "") this.used.add(raw);
      }
    }
  }

  has(id: string): boolean {
    return this.used.has(id);
  }

  /** Reserves a specific ID. `false` if it was already taken. */
  claim(id: string): boolean {
    if (this.used.has(id)) return false;
    this.used.add(id);
    return true;
  }

  /**
   * Releases an ID again. Needed when undoing a `shape.create`: without the
   * release the counter keeps counting on redo and the generated XML differs
   * between two identical sequences of operations.
   */
  release(id: string): void {
    this.used.delete(id);
  }

  /**
   * The next free ID for a type, in the usual BPMN format
   * `UserTask_1`, `SequenceFlow_2`, …
   */
  next(type: string): string {
    const prefix = localName(type);
    let counter = this.counters.get(prefix) ?? 0;
    let candidate: string;
    do {
      counter += 1;
      candidate = `${prefix}_${String(counter)}`;
    } while (this.used.has(candidate));
    this.counters.set(prefix, counter);
    this.used.add(candidate);
    return candidate;
  }

  /** For tests and debugging only. */
  size(): number {
    return this.used.size;
  }
}
