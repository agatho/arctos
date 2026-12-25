import { describe, expect, it } from "vitest";

import { layoutText, measureText } from "../../src/draw/text";

/**
 * Text layout is the part of the renderer that has to manage without DOM
 * measurement (jsdom, worker, SVG export). That is why the estimate itself
 * is checked.
 */

/** Joins hard-broken lines back together into the original text. */
function joinBroken(lines: readonly string[]): string {
  return lines
    .map((line, index) =>
      index < lines.length - 1 ? line.replace(/-$/, "") : line,
    )
    .join("");
}

describe("text layout", () => {
  it("estimates widths monotonically and proportionally to the font size", () => {
    expect(measureText("", 12)).toBe(0);
    expect(measureText("iiii", 12)).toBeLessThan(measureText("WWWW", 12));
    expect(measureText("Rechnung", 24)).toBeCloseTo(
      measureText("Rechnung", 12) * 2,
      5,
    );
  });

  it("wraps at spaces", () => {
    const layout = layoutText("Eingehende Rechnung sachlich prüfen", {
      width: 90,
      fontSize: 12,
    });
    expect(layout.lines.length).toBeGreaterThan(1);
    for (const line of layout.lines) {
      expect(measureText(line, 12)).toBeLessThanOrEqual(90);
    }
  });

  it("also breaks words that do not fit on their own", () => {
    const layout = layoutText("Lieferantenstammdatenpflegeprozess", {
      width: 60,
      fontSize: 12,
    });
    expect(layout.lines.length).toBeGreaterThan(1);
    // The hyphen is an addition, not a loss of characters: without it the
    // original word is back.
    expect(joinBroken(layout.lines)).toBe("Lieferantenstammdatenpflegeprozess");
  });

  it("keeps existing line breaks", () => {
    const layout = layoutText("Zeile eins\nZeile zwei", {
      width: 200,
      fontSize: 12,
    });
    expect(layout.lines).toEqual(["Zeile eins", "Zeile zwei"]);
  });

  it("truncates with an ellipsis when the height is not enough", () => {
    const layout = layoutText(
      "Ein sehr langer Text, der in eine flache Form nicht hineinpasst und deshalb gekürzt werden muss",
      { width: 80, fontSize: 12, maxHeight: 30 },
    );
    expect(layout.lines).toHaveLength(2);
    expect(layout.lines.at(-1)).toMatch(/…$/);
  });

  it("returns height and width matching the lines", () => {
    const layout = layoutText("Kurz", { width: 200, fontSize: 12 });
    expect(layout.lines).toEqual(["Kurz"]);
    expect(layout.height).toBeCloseTo(12 * 1.2, 5);
    expect(layout.width).toBeCloseTo(measureText("Kurz", 12), 5);
  });

  it("umlauts and special characters count", () => {
    expect(measureText("Prüfung", 12)).toBeGreaterThan(
      measureText("Prfung", 12),
    );
  });

  /**
   * The core of the wrapping rule, measured on the case from the corpus
   * (`repo-seed-goods-receipt`: the task `"Nach Behandlungsklassen
   * sortieren"` in a 100 px wide shape, i.e. 90 px text width).
   *
   * Checked against `measureText` — our own measuring function. jsdom has no
   * text metrics: `getComputedTextLength` is missing, `getBBox` returns zero
   * areas. A check against the DOM would measure nothing, but merely confirm
   * jsdom's zero values.
   */
  describe("word boundaries", () => {
    const WIDTH = 90;
    const SIZE = 12;

    it("splits no word that fits on a line on its own", () => {
      const words = ["Nach", "Behandlungsklassen", "sortieren"];
      const layout = layoutText(words.join(" "), {
        width: WIDTH,
        fontSize: SIZE,
      });

      for (const line of layout.lines) {
        for (const raw of line.split(" ")) {
          const fragment = raw.replace(/-$/, "");
          if (fragment === "") continue;
          if (words.includes(fragment)) continue;
          // Not a complete word: that is only permissible if the word the
          // fragment comes from is on its own wider than the line.
          const source = words.find((word) => word.includes(fragment));
          expect(
            source,
            `fragment "${fragment}" belongs to no word`,
          ).toBeDefined();
          expect(measureText(source ?? "", SIZE)).toBeGreaterThan(WIDTH);
        }
      }
    });

    it("keeps every line within the measured width", () => {
      const texts = [
        "Nach Behandlungsklassen sortieren",
        "Eingehende Rechnung sachlich und rechnerisch prüfen",
        "Antrags-Prüfung durch die zweite Verteidigungslinie",
        "wareneingangPruefungDurchfuehren",
        "A2b7f19c4e88d0a1b2c3d4e5f60718293a4b5c6d",
        "Ü",
      ];
      for (const text of texts) {
        const layout = layoutText(text, { width: WIDTH, fontSize: SIZE });
        for (const line of layout.lines) {
          expect(
            measureText(line, SIZE),
            `line "${line}" of "${text}"`,
          ).toBeLessThanOrEqual(WIDTH);
        }
      }
    });

    it("breaks inside a word only when the word is wider than the line", () => {
      const layout = layoutText("Antrag pruefen und danach entscheiden", {
        width: WIDTH,
        fontSize: SIZE,
      });
      for (const word of "Antrag pruefen und danach entscheiden".split(" ")) {
        expect(measureText(word, SIZE)).toBeLessThanOrEqual(WIDTH);
      }
      expect(layout.lines.some((line) => line.endsWith("-"))).toBe(false);
      expect(layout.lines.join(" ")).toBe(
        "Antrag pruefen und danach entscheiden",
      );
    });

    it("marks a hard break with a hyphen", () => {
      expect(measureText("Behandlungsklassen", SIZE)).toBeGreaterThan(WIDTH);
      const layout = layoutText("Behandlungsklassen", {
        width: WIDTH,
        fontSize: SIZE,
      });
      expect(layout.lines.length).toBeGreaterThan(1);
      expect(layout.lines[0]?.endsWith("-")).toBe(true);
      expect(layout.lines.at(-1)?.endsWith("-")).toBe(false);
      expect(joinBroken(layout.lines)).toBe("Behandlungsklassen");
    });

    it("prefers existing break points over the hard break", () => {
      const layout = layoutText("Lieferanten-Stammdaten-Pflege", {
        width: WIDTH,
        fontSize: SIZE,
      });
      expect(layout.lines).toEqual(["Lieferanten-", "Stammdaten-", "Pflege"]);
    });

    it("breaks camelCase at the word transition", () => {
      const layout = layoutText("wareneingangPruefungDurchfuehren", {
        width: WIDTH,
        fontSize: SIZE,
      });
      expect(layout.lines).toEqual([
        "wareneingang",
        "Pruefung",
        "Durchfuehren",
      ]);
    });
  });
});
