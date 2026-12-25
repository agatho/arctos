/**
 * Slot and budget system (Plan §3.3.1 and §3.3.2).
 *
 * The actual design decision of the section: a diagram with 40 activities and
 * eight object types must not turn into wallpaper. That is why there are
 * **fixed docking points** instead of free overlays, a **budget** and a
 * **deterministic conflict resolution**.
 *
 * ```
 *        ┌──────────────────────────────┐
 *    [TL]│                              │[TR]     TL,TR,BL,BR : badge slots
 *    ▌   │      Check invoice           │         ▌           : LoD edge
 *    ▌   │                              │         area        : shape coding
 *    [BL]│                              │[BR]
 *        └──────────────────────────────┘
 *   ◉     ▬▬▬ 4,2 min · 18 € · 1.240×                ◉ : pin rail
 * ```
 *
 * Determinism is not an end in itself here: the same data must produce the
 * same picture in the browser, in the server-side PDF export and in the test,
 * otherwise an exported audit diagram is no evidence.
 */

import { DEFAULT_BPMN_TEXT, type BpmnText } from "../i18n/text";
import type { GrcObjectRef } from "./contract";
import type { GrcTone, HatchDensity } from "./tokens";

/** The four badge slots. */
export type GrcSlot = "TL" | "TR" | "BL" | "BR";

export const SLOT_ORDER: readonly GrcSlot[] = ["TL", "TR", "BL", "BR"];

/**
 * At most three badge slots occupied at the same time (§3.3.2). The fourth
 * stays free for the collector badge — even when it is not needed at all.
 */
export const MAX_BADGES = 3;

/** Order in which a free slot is searched for the collector badge. */
const OVERFLOW_PREFERENCE: readonly GrcSlot[] = ["BR", "TR", "BL", "TL"];

/* ------------------------------------------------------------------ *
 * Signals
 * ------------------------------------------------------------------ */

interface SignalBase {
  /**
   * Textual equivalent — **mandatory**.
   *
   * Without it there is no signal: the accessible name, the live region and
   * the text alternative are built from exactly this field (§3.3.5 rule 3).
   */
  readonly describe: string;
}

export interface GrcBadgeSignal extends SignalBase {
  readonly kind: "badge";
  readonly slot: GrcSlot;
  /** Short text in the badge, e.g. `2·16` or `1/3`. */
  readonly text: string;
  readonly tone: GrcTone;
  /** Deviating shape glyph; the default is that of the tone. */
  readonly glyph?: string;
  /** Objects behind the badge — payload of the click event. */
  readonly refs?: readonly GrcObjectRef[];
}

export interface GrcShapeSignal extends SignalBase {
  readonly kind: "shape";
  readonly tone: GrcTone;
  readonly hatch: HatchDensity;
  /** Numeric value that additionally carries the level (§4.4 rule 3). */
  readonly value?: string;
}

export interface GrcGutterSignal extends SignalBase {
  readonly kind: "gutter";
  readonly entries: readonly string[];
}

export interface GrcPinSignal extends SignalBase {
  readonly kind: "pin";
  readonly text: string;
  readonly tone: GrcTone;
  readonly openThreads: number;
}

export interface GrcStripeSignal extends SignalBase {
  readonly kind: "stripe";
  readonly tone: GrcTone;
  readonly label: string;
}

/**
 * [ARCTOS-FULL-2026-08-31 · OP-006] The lane footer — the eighth slot.
 *
 * `STUFE2-A2-GRC.md` §6 deferred F11 (cost distribution) because the share
 * bar below the lane "is a slot of its own that §3.3.1 does not provide
 * for — inventing it would have softened the slot system before it had proven
 * itself". It has proven itself: 23 layers, nine views, a budget that holds
 * across eight pieces of visible evidence. The slot is coming now, and with
 * the same guarantees as the seven others:
 *
 * - **Only on frames.** Lane and pool have a bottom edge where nothing else
 *   sits; on an activity it would lie on the gutter.
 * - **At most one.** Like the shape coding: two share bars on top of each
 *   other would be two statements about the same area.
 * - **Colour is never the only carrier.** The bar carries its share as a
 *   number and its reference quantity in the text (`label`), not only as a
 *   length.
 *
 * Why not the gutter: the gutter is a text line with at most three metrics. A
 * share is a comparison between frames — it needs a length, otherwise the
 * reader has to sort percentages in their head.
 */
export interface GrcLaneFooterSignal extends SignalBase {
  readonly kind: "lane-footer";
  /** Share, 0…1 — the length of the bar. */
  readonly share: number;
  readonly tone: GrcTone;
  /** The numeric value in words, e.g. `18.400 € · 34 %`. */
  readonly label: string;
}

/** Dim instead of hide (§3.3.5 rule 1). */
export interface GrcDimSignal extends SignalBase {
  readonly kind: "dim";
}

export interface GrcEdgeSignal extends SignalBase {
  readonly kind: "edge";
  readonly tone: GrcTone;
  readonly style: "solid" | "dashed" | "double";
  readonly width?: number;
  /** Small chip in the middle of the edge, e.g. country code `US`. */
  readonly chip?: string;
  readonly glyph?: string;
}

export interface GrcArcSignal extends SignalBase {
  readonly kind: "arc";
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly tone: GrcTone;
  readonly label: string;
  /** Draws a lock symbol in the middle of the arc (SoD). */
  readonly lock?: boolean;
}

/** Additionally drawn path that does not exist in the model (§3.8). */
export interface GrcGhostEdgeSignal extends SignalBase {
  readonly kind: "ghost-edge";
  readonly id: string;
  readonly fromId: string;
  readonly toId: string;
  readonly tone: GrcTone;
  readonly label: string;
}

export interface GrcBannerSignal extends SignalBase {
  readonly kind: "banner";
  readonly tone: GrcTone;
  readonly text: string;
}

export type GrcElementSignal =
  | GrcBadgeSignal
  | GrcShapeSignal
  | GrcGutterSignal
  | GrcPinSignal
  | GrcStripeSignal
  | GrcLaneFooterSignal
  | GrcDimSignal;

export type GrcDiagramSignal =
  GrcArcSignal | GrcGhostEdgeSignal | GrcBannerSignal;

export type GrcSignal = GrcElementSignal | GrcDiagramSignal | GrcEdgeSignal;

/** A signal with its origin. The engine appends layer ID and rank. */
export interface OwnedSignal<T extends GrcSignal = GrcSignal> {
  readonly layerId: string;
  readonly layerTitle: string;
  readonly priority: number;
  readonly signal: T;
}

/* ------------------------------------------------------------------ *
 * Resolution
 * ------------------------------------------------------------------ */

export interface SuppressedSignal {
  readonly layerId: string;
  readonly text: string;
}

export interface SlotResolution {
  /** Occupied badge slots after the budget check. */
  readonly badges: ReadonlyMap<GrcSlot, OwnedSignal<GrcBadgeSignal>>;
  /** The collector badge, if something was displaced. */
  readonly overflow:
    | {
        readonly slot: GrcSlot;
        readonly count: number;
        readonly suppressed: readonly SuppressedSignal[];
      }
    | undefined;
  readonly shape: OwnedSignal<GrcShapeSignal> | undefined;
  readonly gutter: readonly OwnedSignal<GrcGutterSignal>[];
  readonly pin: OwnedSignal<GrcPinSignal> | undefined;
  readonly stripe: OwnedSignal<GrcStripeSignal> | undefined;
  /** [OP-006] At most one, like the shape coding. */
  readonly laneFooter: OwnedSignal<GrcLaneFooterSignal> | undefined;
  readonly dimmed: boolean;
  /** All descriptions in display order — the basis of the ARIA texts. */
  readonly descriptions: readonly string[];
}

/**
 * Comparison for conflict resolution: higher priority wins; on a tie the
 * layer ID decides alphabetically. No randomness, no insertion order —
 * otherwise the picture would depend on the order of registration.
 */
function byPriority(a: OwnedSignal, b: OwnedSignal): number {
  return b.priority - a.priority || a.layerId.localeCompare(b.layerId);
}

/**
 * Resolves the slot occupancy of an element.
 *
 * Procedure:
 * 1. empty layers occupy nothing (they deliver no signal at all),
 * 2. per slot the higher priority wins,
 * 3. more than three occupied slots → the weakest move into the collector
 *    badge,
 * 4. at most one shape coding; displaced shape codings likewise move into the
 *    list of suppressed signals — otherwise they would be gone without a
 *    trace.
 */
export function resolveSlots(
  signals: readonly OwnedSignal<GrcElementSignal>[],
  text: BpmnText = DEFAULT_BPMN_TEXT,
): SlotResolution {
  const perSlot = new Map<GrcSlot, OwnedSignal<GrcBadgeSignal>[]>();
  const shapes: OwnedSignal<GrcShapeSignal>[] = [];
  const gutters: OwnedSignal<GrcGutterSignal>[] = [];
  const pins: OwnedSignal<GrcPinSignal>[] = [];
  const stripes: OwnedSignal<GrcStripeSignal>[] = [];
  const laneFooters: OwnedSignal<GrcLaneFooterSignal>[] = [];
  let dimmed = false;

  for (const owned of signals) {
    const signal = owned.signal;
    switch (signal.kind) {
      case "badge": {
        const list = perSlot.get(signal.slot) ?? [];
        list.push(owned as OwnedSignal<GrcBadgeSignal>);
        perSlot.set(signal.slot, list);
        break;
      }
      case "shape":
        shapes.push(owned as OwnedSignal<GrcShapeSignal>);
        break;
      case "gutter":
        gutters.push(owned as OwnedSignal<GrcGutterSignal>);
        break;
      case "pin":
        pins.push(owned as OwnedSignal<GrcPinSignal>);
        break;
      case "stripe":
        stripes.push(owned as OwnedSignal<GrcStripeSignal>);
        break;
      case "lane-footer":
        laneFooters.push(owned as OwnedSignal<GrcLaneFooterSignal>);
        break;
      case "dim":
        dimmed = true;
        break;
    }
  }

  const suppressed: SuppressedSignal[] = [];

  // 2. Conflict per slot
  const winners: OwnedSignal<GrcBadgeSignal>[] = [];
  for (const slot of SLOT_ORDER) {
    const list = (perSlot.get(slot) ?? []).slice().sort(byPriority);
    const [winner, ...losers] = list;
    if (winner) {
      winners.push(winner);
    }
    for (const loser of losers) {
      suppressed.push({
        layerId: loser.layerId,
        text: loser.signal.describe,
      });
    }
  }

  // 3. Budget
  winners.sort(byPriority);
  const placed = winners.slice(0, MAX_BADGES);
  for (const dropped of winners.slice(MAX_BADGES)) {
    suppressed.push({
      layerId: dropped.layerId,
      text: dropped.signal.describe,
    });
  }

  const badges = new Map<GrcSlot, OwnedSignal<GrcBadgeSignal>>();
  for (const owned of placed) {
    badges.set(owned.signal.slot, owned);
  }

  // 4. exactly one shape coding
  shapes.sort(byPriority);
  const [shape, ...shadowed] = shapes;
  for (const owned of shadowed) {
    suppressed.push({ layerId: owned.layerId, text: owned.signal.describe });
  }

  // 5. exactly one lane footer (OP-006)
  //
  // Before the collector-badge calculation, not after: a displaced signal
  // that only arises after counting would be gone without a trace — and the
  // collector badge is the only promise that nothing disappears silently
  // (§3.3.2).
  laneFooters.sort(byPriority);
  const [laneFooter, ...shadowedFooters] = laneFooters;
  for (const owned of shadowedFooters) {
    suppressed.push({ layerId: owned.layerId, text: owned.signal.describe });
  }

  const overflowSlot = OVERFLOW_PREFERENCE.find((slot) => !badges.has(slot));
  const overflow =
    suppressed.length > 0 && overflowSlot
      ? {
          slot: overflowSlot,
          count: suppressed.length,
          suppressed: [...suppressed],
        }
      : undefined;

  gutters.sort(byPriority);
  pins.sort(byPriority);
  stripes.sort(byPriority);

  const descriptions: string[] = [];
  if (shape) {
    descriptions.push(shape.signal.describe);
  }
  for (const slot of SLOT_ORDER) {
    const owned = badges.get(slot);
    if (owned) {
      descriptions.push(owned.signal.describe);
    }
  }
  for (const owned of gutters) {
    descriptions.push(owned.signal.describe);
  }
  const stripe = stripes[0];
  if (stripe) {
    descriptions.push(stripe.signal.describe);
  }
  if (laneFooter) {
    descriptions.push(laneFooter.signal.describe);
  }
  const pin = pins[0];
  if (pin) {
    descriptions.push(pin.signal.describe);
  }
  if (overflow) {
    // The collector badge is never silent: it names what it covers.
    descriptions.push(
      text.count("grc.overflow.describe", overflow.count, {
        list: overflow.suppressed.map((entry) => entry.text).join("; "),
      }),
    );
  }
  if (dimmed) {
    descriptions.push(text.t("grc.slots.dimmed"));
  }

  return {
    badges,
    overflow,
    shape,
    gutter: gutters,
    pin,
    stripe,
    laneFooter,
    dimmed,
    descriptions,
  };
}
