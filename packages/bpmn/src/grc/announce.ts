/// <reference lib="dom" />

/**
 * Making audible what is visible (Plan §4.2).
 *
 * The viewer already has an `aria-live="polite"` status region and announces
 * a sentence on every focus change. This building block supplies the *GRC
 * part* of that sentence and the key controls `.` / `,`, with which a
 * screen-reader user steps through the badges of the focused element one by
 * one.
 *
 * Why a dedicated control at all: the badges are deliberately **not** tab
 * stops of their own. A diagram with 40 activities and three badges per
 * element would otherwise have 120 extra stops — an imposition on keyboard
 * users. The information is therefore in the accessible name (once, complete),
 * and whoever wants to step through it item by item uses `.` and `,`.
 */

import type { GrcInteraction, GrcInteractionHandler } from "./contract";
import type { GrcOverlayModel } from "./engine";
import { SLOT_ORDER } from "./slots";
import { viewTitle } from "./views";

export interface GrcBadgeEntry {
  readonly layerId: string;
  readonly layerTitle: string;
  readonly slot: string;
  readonly text: string;
  readonly describe: string;
  readonly interaction: GrcInteraction;
}

/** All badges of an element in a fixed order (TL, TR, BL, BR, collector). */
export function badgesOf(
  model: GrcOverlayModel,
  elementId: string,
): readonly GrcBadgeEntry[] {
  const decoration = model.elements.get(elementId);
  if (!decoration) {
    return [];
  }
  const text = model.context.text;
  const entries: GrcBadgeEntry[] = [];
  for (const slot of SLOT_ORDER) {
    const owned = decoration.resolution.badges.get(slot);
    if (!owned) {
      continue;
    }
    entries.push({
      layerId: owned.layerId,
      layerTitle: owned.layerTitle,
      slot,
      text: owned.signal.text,
      describe: owned.signal.describe,
      interaction: {
        type: "badge.activate",
        elementId,
        layerId: owned.layerId,
        slot,
        refs: owned.signal.refs ?? [],
      },
    });
  }
  const overflow = decoration.resolution.overflow;
  if (overflow) {
    entries.push({
      layerId: "overflow",
      layerTitle: text.t("grc.overflow.title"),
      slot: overflow.slot,
      text: `+${String(overflow.count)}`,
      describe: text.count("grc.overflow.describe", overflow.count, {
        list: overflow.suppressed.map((entry) => entry.text).join("; "),
      }),
      interaction: {
        type: "overflow.open",
        elementId,
        suppressed: overflow.suppressed.map((entry) => ({
          layerId: entry.layerId,
          text: entry.text,
        })),
      },
    });
  }
  const pin = decoration.resolution.pin;
  if (pin) {
    entries.push({
      layerId: pin.layerId,
      layerTitle: pin.layerTitle,
      slot: "pin",
      text: pin.signal.text,
      describe: pin.signal.describe,
      interaction: {
        type: "pin.open",
        elementId,
        openThreads: pin.signal.openThreads,
      },
    });
  }
  return entries;
}

export interface BadgeCursorHost {
  /** Hand text to the viewer's live region. */
  announce(message: string): void;
  /** The currently focused element (the viewer knows it). */
  focusedElementId(): string | undefined;
}

/**
 * `.` and `,` cycle through the badges of the focused element, `Enter` on
 * a badge reached this way fires its event.
 */
export class GrcBadgeCursor {
  private index = -1;
  private elementId: string | undefined;

  constructor(
    private model: GrcOverlayModel,
    private readonly host: BadgeCursorHost,
    private readonly onInteract?: GrcInteractionHandler,
  ) {}

  /** After a view change: the same element, new badges. */
  update(model: GrcOverlayModel): void {
    this.model = model;
    this.index = -1;
  }

  /** Handles a key; `true` if it was consumed. */
  handleKey(event: KeyboardEvent): boolean {
    if (event.key === "." || event.key === ",") {
      this.step(event.key === "." ? 1 : -1);
      return true;
    }
    if (event.key === "Enter" && this.index >= 0) {
      return this.activate();
    }
    return false;
  }

  private step(direction: 1 | -1): void {
    const text = this.model.context.text;
    const elementId = this.host.focusedElementId();
    if (!elementId) {
      this.host.announce(text.t("grc.announce.noFocus"));
      return;
    }
    if (elementId !== this.elementId) {
      this.elementId = elementId;
      this.index = -1;
    }
    const entries = badgesOf(this.model, elementId);
    if (entries.length === 0) {
      this.host.announce(text.t("grc.announce.noBadges"));
      return;
    }
    this.index =
      (this.index + direction + entries.length + 1) % (entries.length + 1);
    if (this.index === entries.length) {
      this.index = direction === 1 ? 0 : entries.length - 1;
    }
    const entry = entries[this.index];
    if (entry) {
      this.host.announce(
        text.t("grc.announce.badge", {
          layer: entry.layerTitle,
          index: this.index + 1,
          total: entries.length,
          describe: entry.describe,
        }),
      );
    }
  }

  private activate(): boolean {
    const elementId = this.elementId;
    if (!elementId || !this.onInteract) {
      return false;
    }
    const entry = badgesOf(this.model, elementId)[this.index];
    if (!entry) {
      return false;
    }
    this.onInteract(entry.interaction);
    return true;
  }
}

/**
 * The GRC part of the focus announcement.
 *
 * The viewer puts its own sentence in front ("Activity 'Check invoice',
 * step 4 of 17, lane Accounting."); the domain part comes here.
 */
export function announcementFor(
  model: GrcOverlayModel,
  elementId: string,
): string {
  const decoration = model.elements.get(elementId);
  if (!decoration) {
    return "";
  }
  return decoration.descriptions.join(" ");
}

/** Header lines to be announced once when entering the diagram. */
export function diagramAnnouncement(model: GrcOverlayModel): string {
  const text = model.context.text;
  const parts = [
    text.t("grc.announce.view", { view: viewTitle(model.view, text) }),
    ...model.banners.map((banner) => banner.signal.describe),
  ];
  const flagged = [...model.elements.values()].filter(
    (decoration) => decoration.descriptions.length > 0,
  ).length;
  parts.push(
    text.t("grc.announce.flagged", {
      flagged,
      total: model.context.graph.shapes.size,
    }),
  );
  parts.push(text.t("grc.announce.asOf", { computedAt: model.computedAt }));
  return parts.join(" ");
}
