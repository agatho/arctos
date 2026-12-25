/**
 * Presentation tokens of the GRC layer (Plan §3.3.1, §4.4).
 *
 * Two things are fixed here and nowhere else:
 *
 * 1. **The colour and shape-glyph pairs.** Every tone has a fill *and* a
 *    shape glyph; colour is never the only carrier (§3.3.5 rule 2). The
 *    values are computed against the rules from §4.4 —
 *    `test/grc/contrast.test.ts` recomputes them on every run, so that a
 *    "just make it a bit lighter" gets caught.
 * 2. **The geometry of the slots.** Badges, gutter, pin rail and LoD edge
 *    have fixed dimensions; no layer may invent its own.
 */

import {
  DEFAULT_BPMN_TEXT,
  type BpmnText,
  type BpmnTextKey,
} from "../i18n/text";

/** The six signal tones. There are no more — layers choose from this list. */
export type GrcTone =
  "neutral" | "ok" | "info" | "warn" | "critical" | "accent";

/**
 * Shape glyph per tone (§3.3.5 rule 2, §4.4 rule 5).
 *
 * Chosen from the geometric block of Unicode and the Latin-1 repertoire,
 * because these characters exist in every common font and do not turn into
 * boxes when rasterised. That is not caution on suspicion: the first version
 * used ◆, ↗, ⚑ and 📄 — in the rasterised evidence there were empty
 * rectangles in their place. Emoji and arrow symbols are a mistake here.
 */
export const TONE_GLYPH: Readonly<Record<GrcTone, string>> = {
  critical: "▲", // ▲ high
  warn: "■", // ■ medium
  ok: "●", // ● low
  info: "▪", // ▪ note
  neutral: "○", // ○ without a finding
  accent: "§", // § special channel (data protection, legal reference)
};

/**
 * Word mark per tone — for text alternative and live region.
 *
 * [OP-546] A table of catalogue keys; {@link toneWord} turns one into text.
 */
export const TONE_WORD: Readonly<Record<GrcTone, BpmnTextKey>> = {
  critical: "grc.tone.critical",
  warn: "grc.tone.warn",
  ok: "grc.tone.ok",
  info: "grc.tone.info",
  neutral: "grc.tone.neutral",
  accent: "grc.tone.accent",
};

/** The word mark of a tone in the language of `text`. */
export function toneWord(
  tone: GrcTone,
  text: BpmnText = DEFAULT_BPMN_TEXT,
): string {
  return text.t(TONE_WORD[tone]);
}

export interface ToneColors {
  /** Badge fill: dark, white text (≥ 4.5:1), ≥ 3:1 against white. */
  readonly solid: string;
  /** Heatmap tint: L* ≥ 80, label keeps 4.5:1. */
  readonly tint: string;
  /** Hatch stroke on the tint. */
  readonly hatch: string;
}

/**
 * The palette.
 *
 * Computed values (WCAG 2.2, see `contrast.ts`):
 *
 * | Tone     | solid   | white tx | vs white | tint    | L\*  | text 4.5:1 |
 * |----------|---------|---------:|---------:|---------|-----:|-----------:|
 * | critical | #A4262C |     7.26 |     7.26 | #F5C2BC | 82.7 |      11.33 |
 * | warn     | #8A5A00 |     5.93 |     5.93 | #FBE3A2 | 90.8 |      14.12 |
 * | ok       | #1F6B3A |     6.52 |     6.52 | #C9E7D2 | 89.0 |      13.47 |
 * | info     | #1C4E80 |     8.57 |     8.57 | #D6E4F7 | 90.1 |      13.86 |
 * | neutral  | #444D56 |     8.60 |     8.60 | #EEF1F4 | 95.0 |      15.75 |
 * | accent   | #5B3E9B |     8.05 |     8.05 | #E4D8F5 | 88.1 |      13.13 |
 *
 * Worst badge-against-tint pair: `warn` on the `critical` tint at 3.76:1 —
 * above the 3:1 threshold from §4.4 rule 2.
 */
export const GRC_PALETTE: Readonly<Record<GrcTone, ToneColors>> = {
  critical: { solid: "#A4262C", tint: "#F5C2BC", hatch: "#7A2B27" },
  warn: { solid: "#8A5A00", tint: "#FBE3A2", hatch: "#6B4A00" },
  ok: { solid: "#1F6B3A", tint: "#C9E7D2", hatch: "#17512C" },
  info: { solid: "#1C4E80", tint: "#D6E4F7", hatch: "#2F4858" },
  neutral: { solid: "#444D56", tint: "#EEF1F4", hatch: "#4A5158" },
  accent: { solid: "#5B3E9B", tint: "#E4D8F5", hatch: "#452E77" },
};

/** Text on a badge fill. */
export const BADGE_TEXT = "#FFFFFF";
/** Element label — the same colour as in `draw/theme.ts`. */
export const ELEMENT_TEXT = "#12181f";
/** Canvas background — the reference surface for rule 2 from §4.4. */
export const CANVAS_BACKGROUND = "#ffffff";

/**
 * Hatch density. The level carries the intensity *in addition* to the colour
 * (§4.4 rule 3): graded by line spacing, not by colour saturation.
 */
export type HatchDensity = "none" | "light" | "medium" | "heavy";

export const HATCH_SPACING: Readonly<Record<HatchDensity, number>> = {
  none: 0,
  light: 10,
  medium: 6,
  heavy: 4,
};

/* ------------------------------------------------------------------ *
 * Geometry
 * ------------------------------------------------------------------ */

export const BADGE = {
  height: 18,
  minWidth: 20,
  paddingX: 5,
  radius: 4,
  fontSize: 11,
  /** How far the badge protrudes beyond the element edge. */
  overhang: 7,
  /** Character width at `fontSize` — an estimate, as in `draw/text.ts`. */
  charWidth: 6.2,
} as const;

export const GUTTER = {
  offsetY: 6,
  height: 15,
  fontSize: 10.5,
  /** At most three metrics in one line (§3.3.1). */
  maxEntries: 3,
} as const;

export const PIN = {
  /** Distance of the pin rail to the left outside the shape. */
  offsetX: 15,
  radius: 8,
  fontSize: 10,
} as const;

/**
 * [ARCTOS-FULL-2026-08-31 · OP-006] The lane footer — dimensions of the
 * eighth slot.
 *
 * The bar lies **inside** the lane at the bottom edge, not below it: below a
 * lane in a pool the next one begins immediately, and a bar between two
 * frames would visibly belong to neither of them. The height is deliberately
 * smaller than a gutter line — it is a comparison, not a metrics line, and
 * must not crowd the activities in the lane.
 */
export const LANE_FOOTER = {
  /** Height of the bar. */
  height: 6,
  /** Distance to the bottom edge of the lane. */
  offsetY: 4,
  /** Maximum width as a share of the lane width — never beyond the edge. */
  maxWidthRatio: 0.6,
  /** Minimum width, so that even a share of 1 % stays visible. */
  minWidth: 3,
  fontSize: 10,
  /** Gap between bar and label. */
  labelGap: 6,
} as const;

export const LOD_STRIPE = {
  width: 4,
  /** Offset to the left, so that the edge does not cover the outline. */
  offsetX: 3,
} as const;

export const ARC = {
  strokeWidth: 2,
  dash: "7,4",
  /** How far the arc veers out of the direct connection. */
  bulge: 55,
  lockSize: 11,
  /** The arc labels itself briefly — otherwise the text lies across the picture. */
  maxLabelWidth: 150,
} as const;

export const EDGE_DECORATION = {
  /** Width of the outer line of the double edge (trust boundary). */
  outerWidth: 7,
  innerWidth: 3,
  chipHeight: 16,
  chipFontSize: 10,
  /** Stroke-width range for the frequency coding. */
  minFlowWidth: 1.5,
  maxFlowWidth: 6,
} as const;

export const BANNER = {
  height: 26,
  fontSize: 12,
  paddingX: 10,
  offsetY: 34,
} as const;

export const LEGEND = {
  offsetY: 24,
  rowHeight: 18,
  swatch: 13,
  fontSize: 11,
  paddingX: 8,
} as const;

/** Estimated width of a badge for `text`. */
export function badgeWidth(text: string): number {
  return Math.max(
    BADGE.minWidth,
    Math.round(text.length * BADGE.charWidth + BADGE.paddingX * 2),
  );
}
