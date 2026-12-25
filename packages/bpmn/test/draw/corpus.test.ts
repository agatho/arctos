/// <reference lib="dom" />

import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { buildScene, type Scene } from "../../src/draw/scene";
import { renderScene, toSvgString } from "../../src/draw/StaticRenderer";
import type { ModdleElement } from "../../src/draw/types";
import { importXml } from "../../src/model/index";
import { buildTextAlternative } from "../../src/viewer/TextAlternative";

/**
 * Rendering pass over the entire test corpus.
 *
 * Guaranteed (task 4):
 * - no error while drawing
 * - every element of the scene has an SVG counterpart
 * - no zero areas
 * - no NaN coordinates in the generated SVG
 *
 * As a side effect the visible evidence is produced in `test/draw/rendered/`.
 */

const here = dirname(fileURLToPath(import.meta.url));
const CORPUS_DIR = join(here, "..", "corpus");
const OUT_DIR = join(here, "rendered");

interface CorpusEntry {
  readonly name: string;
  readonly xml: string;
}

interface Rendered {
  readonly name: string;
  readonly scene: Scene;
  readonly svg: string;
  readonly svgRoot: SVGSVGElement;
}

const entries: CorpusEntry[] = readdirSync(CORPUS_DIR)
  .filter((file) => file.endsWith(".bpmn"))
  .sort()
  .map((file) => ({
    name: file.replace(/\.bpmn$/, ""),
    xml: readFileSync(join(CORPUS_DIR, file), "utf8"),
  }));

const rendered: Rendered[] = [];
const empty: string[] = [];

beforeAll(async () => {
  rmSync(OUT_DIR, { recursive: true, force: true });
  mkdirSync(OUT_DIR, { recursive: true });

  for (const entry of entries) {
    let definitions: ModdleElement;
    try {
      const result = await importXml(entry.xml);
      definitions = result.definitions;
    } catch {
      // Unreadable files are the model layer's business, not the renderer's
      // — deliberately skipped here instead of wrongly being counted as
      // render errors.
      continue;
    }

    const scene = buildScene(definitions);
    if (scene.shapes.length === 0 && scene.connections.length === 0) {
      empty.push(entry.name);
      continue;
    }

    const alternative = buildTextAlternative(scene);
    const result = renderScene(scene, {
      title: entry.name,
      description: alternative.prose.slice(0, 600),
    });
    const svg = toSvgString(result);
    rendered.push({ name: entry.name, scene, svg, svgRoot: result.svg });
    writeFileSync(join(OUT_DIR, `${entry.name}.svg`), svg, "utf8");
  }

  writeFileSync(join(OUT_DIR, "_index.html"), contactSheet(rendered), "utf8");
}, 180_000);

describe("corpus rendering", () => {
  it("the corpus is not empty", () => {
    expect(entries.length).toBeGreaterThan(10);
  });

  it("at least five diagrams were stored as standalone SVG files", () => {
    const files = readdirSync(OUT_DIR).filter((file) => file.endsWith(".svg"));
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it("files without DI produce an empty scene instead of an error", () => {
    // The corpus deliberately contains diagrams without a DI section.
    expect(empty.length).toBeGreaterThan(0);
    for (const name of empty) {
      const source = entries.find((entry) => entry.name === name)?.xml ?? "";
      // Empty is only right if the file really has no drawable DI.
      expect(source, name).not.toMatch(/BPMNShape/);
    }
  });

  it("every element of the scene has exactly one SVG counterpart", () => {
    for (const item of rendered) {
      const ids = new Set<string>();
      for (const node of Array.from(
        item.svgRoot.querySelectorAll("[data-element-id]"),
      )) {
        const id = node.getAttribute("data-element-id");
        if (id) {
          ids.add(id);
        }
      }
      for (const shape of item.scene.shapes) {
        expect(
          ids.has(shape.id),
          `${item.name}: node ${shape.id} is missing in the SVG`,
        ).toBe(true);
      }
      for (const connection of item.scene.connections) {
        expect(
          ids.has(connection.id),
          `${item.name}: edge ${connection.id} is missing in the SVG`,
        ).toBe(true);
      }
    }
  });

  it("every element group carries a role and an accessible name", () => {
    for (const item of rendered) {
      for (const node of Array.from(
        item.svgRoot.querySelectorAll("g.djs-element"),
      )) {
        expect(node.getAttribute("role"), `${item.name}`).toMatch(
          /^(button|img)$/,
        );
        expect(
          (node.getAttribute("aria-label") ?? "").length,
          `${item.name}`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("no zero areas", () => {
    for (const item of rendered) {
      for (const shape of item.scene.shapes) {
        expect(shape.width, `${item.name}/${shape.id}`).toBeGreaterThan(0);
        expect(shape.height, `${item.name}/${shape.id}`).toBeGreaterThan(0);
      }
    }
  });

  it("no NaN or Infinity coordinates in the produced SVG", () => {
    for (const item of rendered) {
      expect(item.svg, item.name).not.toMatch(/NaN/);
      expect(item.svg, item.name).not.toMatch(/Infinity/);
      expect(item.svg, item.name).not.toMatch(/undefined/);
    }
  });

  it("every drawn element carries its BPMN type", () => {
    for (const item of rendered) {
      for (const visual of Array.from(
        item.svgRoot.querySelectorAll("g.djs-visual"),
      )) {
        expect(visual.getAttribute("data-bpmn-type"), item.name).toBeTruthy();
      }
    }
  });

  it("the viewport encloses all elements", () => {
    for (const item of rendered) {
      const viewBox = (item.svgRoot.getAttribute("viewBox") ?? "")
        .split(" ")
        .map(Number);
      const [vx, vy, vw, vh] = viewBox;
      expect(vx, item.name).not.toBeNaN();
      if (
        vx === undefined ||
        vy === undefined ||
        vw === undefined ||
        vh === undefined
      ) {
        throw new Error(`${item.name}: incomplete viewBox`);
      }
      for (const shape of item.scene.shapes) {
        expect(shape.x, `${item.name}/${shape.id}`).toBeGreaterThanOrEqual(vx);
        expect(shape.y, `${item.name}/${shape.id}`).toBeGreaterThanOrEqual(vy);
        expect(
          shape.x + shape.width,
          `${item.name}/${shape.id}`,
        ).toBeLessThanOrEqual(vx + vw);
        expect(
          shape.y + shape.height,
          `${item.name}/${shape.id}`,
        ).toBeLessThanOrEqual(vy + vh);
      }
    }
  });

  it("unsupported types are marked, not invisible", () => {
    const unsupported = new Set<string>();
    for (const item of rendered) {
      for (const node of Array.from(
        item.svgRoot.querySelectorAll("[data-unsupported]"),
      )) {
        const visual = node.closest("g.djs-visual");
        const type = visual?.getAttribute("data-bpmn-type");
        if (type) {
          unsupported.add(type);
        }
      }
    }
    // Documents the current state: whatever shows up here is missing in the renderer.
    expect([...unsupported].sort()).toEqual([]);
  });

  it("the text alternative counts as many steps as the scene has nodes", () => {
    for (const item of rendered) {
      const alternative = buildTextAlternative(item.scene);
      const navigable = item.scene.shapes.filter(
        (shape) => shape.type !== "bpmn:Group",
      ).length;
      expect(alternative.rows.length, item.name).toBe(navigable);
      const indexes = alternative.rows.map((row) => row.index);
      expect(indexes, item.name).toEqual([...indexes].sort((a, b) => a - b));
    }
  });
});

function contactSheet(items: readonly Rendered[]): string {
  const cards = items
    .map(
      (item) =>
        `<figure><figcaption>${escapeHtml(item.name)} — ${String(
          item.scene.shapes.length,
        )} nodes, ${String(item.scene.connections.length)} edges</figcaption>` +
        `<img src="${encodeURIComponent(item.name)}.svg" alt="${escapeHtml(item.name)}"></figure>`,
    )
    .join("\n");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>ARCTOS BPMN renderer — corpus</title>
<style>
 body { font: 14px/1.5 system-ui, sans-serif; margin: 2rem; background: #f6f7f9; color: #12181f; }
 figure { background: #fff; border: 1px solid #d5d9de; border-radius: 6px; margin: 0 0 1.5rem; padding: 1rem; }
 figcaption { font-weight: 600; margin-bottom: .75rem; }
 img { max-width: 100%; height: auto; }
</style></head>
<body><h1>Rendered test corpus (${String(items.length)} diagrams)</h1>
${cards}
</body></html>
`;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"]/g, (char) =>
    char === "&"
      ? "&amp;"
      : char === "<"
        ? "&lt;"
        : char === ">"
          ? "&gt;"
          : "&quot;",
  );
}
