/// <reference lib="dom" />

import { describe, expect, it } from "vitest";

import {
  contrastRatio,
  lightness,
  perceptualDistance,
  simulateCvd,
  type ColorVisionDeficiency,
} from "../../src/grc/contrast";
import {
  BADGE_TEXT,
  CANVAS_BACKGROUND,
  ELEMENT_TEXT,
  GRC_PALETTE,
  TONE_GLYPH,
  TONE_WORD,
  type GrcTone,
} from "../../src/grc/tokens";
import { DEFAULT_PALETTE } from "../../src/draw/theme";

/**
 * The contrast rules from plan §4.4 — computed, not claimed.
 *
 * `axe-core` switches `color-contrast` off in jsdom, because it cannot
 * determine the actual colours. That is why this computes against the token
 * values: a deterministic test that immediately exposes a "just make it a
 * bit lighter". The measured values are in the protocol as a table.
 */

const TONES = Object.keys(GRC_PALETTE) as GrcTone[];

describe("§4.4 rule 1 — badge text to badge fill ≥ 4.5:1", () => {
  for (const tone of TONES) {
    it(`${tone}: white text on ${GRC_PALETTE[tone].solid}`, () => {
      expect(
        contrastRatio(BADGE_TEXT, GRC_PALETTE[tone].solid),
      ).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe("§4.4 rule 2 — badge fill to shape fill and canvas ≥ 3:1", () => {
  it("against the canvas background", () => {
    for (const tone of TONES) {
      expect(
        contrastRatio(GRC_PALETTE[tone].solid, CANVAS_BACKGROUND),
        tone,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it("against the white default fill of the shapes", () => {
    for (const tone of TONES) {
      expect(
        contrastRatio(GRC_PALETTE[tone].solid, DEFAULT_PALETTE.fill),
        tone,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it("against every heatmap tint — badges overlap the edge, both neighbourhoods count", () => {
    for (const badge of TONES) {
      for (const fill of TONES) {
        const ratio = contrastRatio(
          GRC_PALETTE[badge].solid,
          GRC_PALETTE[fill].tint,
        );
        expect(ratio, `${badge} on ${fill}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});

describe("§4.4 rule 3 — heatmap fills with L* ≥ 80", () => {
  for (const tone of TONES) {
    it(`${tone}: ${GRC_PALETTE[tone].tint}`, () => {
      expect(lightness(GRC_PALETTE[tone].tint)).toBeGreaterThanOrEqual(80);
      // Consequence: the element label keeps its 4.5:1 against the fill.
      expect(
        contrastRatio(ELEMENT_TEXT, GRC_PALETTE[tone].tint),
      ).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe("§4.4 rule 4 — the element outline survives every encoding", () => {
  it("outline to every tint ≥ 3:1", () => {
    for (const tone of TONES) {
      expect(
        contrastRatio(DEFAULT_PALETTE.stroke, GRC_PALETTE[tone].tint),
        tone,
      ).toBeGreaterThanOrEqual(3);
    }
  });

  it("hatch stroke to its tint ≥ 3:1", () => {
    for (const tone of TONES) {
      expect(
        contrastRatio(GRC_PALETTE[tone].hatch, GRC_PALETTE[tone].tint),
        tone,
      ).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("§4.4 rule 5 — no red/green alone", () => {
  it("every tone carries its own shape glyph and its own word", () => {
    const glyphs = TONES.map((tone) => TONE_GLYPH[tone]);
    const words = TONES.map((tone) => TONE_WORD[tone]);
    expect(new Set(glyphs).size).toBe(TONES.length);
    expect(new Set(words).size).toBe(TONES.length);
  });

  const deficiencies: ColorVisionDeficiency[] = [
    "protanopia",
    "deuteranopia",
    "tritanopia",
  ];

  for (const kind of deficiencies) {
    it(`${kind}: the text stays readable even when colours merge`, () => {
      for (const tone of TONES) {
        const solid = simulateCvd(GRC_PALETTE[tone].solid, kind);
        const tint = simulateCvd(GRC_PALETTE[tone].tint, kind);
        expect(
          contrastRatio(BADGE_TEXT, solid),
          `${tone} solid`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrastRatio(ELEMENT_TEXT, tint),
          `${tone} tint`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  it("proves why the shape glyph is needed: critical and warning merge", () => {
    // Exactly the proof rule 5 demands: after the simulation the two warning
    // colours are so close to each other that colour alone does not carry.
    const critical = simulateCvd(GRC_PALETTE.critical.solid, "deuteranopia");
    const warn = simulateCvd(GRC_PALETTE.warn.solid, "deuteranopia");
    const distanceBefore = perceptualDistance(
      GRC_PALETTE.critical.solid,
      GRC_PALETTE.warn.solid,
    );
    const distanceAfter = perceptualDistance(critical, warn);
    expect(distanceAfter).toBeLessThan(distanceBefore);
    expect(TONE_GLYPH.critical).not.toBe(TONE_GLYPH.warn);
  });
});

describe("Colour arithmetic", () => {
  it("computes known contrasts correctly", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    // Reference value from the WCAG example calculation.
    expect(contrastRatio("#767676", "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });

  it("computes L* correctly at the end points", () => {
    expect(lightness("#ffffff")).toBeCloseTo(100, 3);
    expect(lightness("#000000")).toBeCloseTo(0, 3);
  });

  it("leaves grey unchanged under colour vision deficiency", () => {
    const grey = "#808080";
    for (const kind of ["protanopia", "deuteranopia", "tritanopia"] as const) {
      expect(
        Math.abs(lightness(simulateCvd(grey, kind)) - lightness(grey)),
      ).toBeLessThan(2);
    }
  });
});
