/**
 * Image comparison over a selection of the corpus.
 *
 * Why this test exists at all is in the header of `src/verify/raster.ts`: the
 * two worst defects of the spike were found by rasterising and looking, not by
 * any of the 118 tests that were running at the time.
 *
 * **Regenerating the reference images:**
 *
 *     cd packages/bpmn && UPDATE_BASELINES=1 npx vitest run test/verify/raster.test.ts
 *
 * Only after looking at the result. `test/verify/baseline/README.md` says the
 * same thing where someone will find it.
 *
 * Two tests guard the comparison itself — one proves it tolerates antialiasing,
 * one proves it catches a two-pixel shift. Without those, a comparison that
 * silently always passed would look exactly like a comparison that works.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { installSvgPolyfills } from "../draw/helpers/jsdom-svg";
import { renderDefinitions, toSvgString } from "../../src/draw/StaticRenderer";
import { importXml } from "../../src/model/io";
import { loadCorpus } from "../model/corpus";
import {
  compareBitmaps,
  decodePng,
  rasterFingerprint,
  rasterize,
  rasterToolsAvailable,
  type Bitmap,
} from "../../src/verify/raster";

installSvgPolyfills();

const BASELINE_DIR = join(dirname(fileURLToPath(import.meta.url)), "baseline");
const UPDATE = process.env["UPDATE_BASELINES"] === "1";

/**
 * [OP-300] Whether THIS machine can judge these images at all.
 *
 * The reference PNGs are a function of the model, the renderer and the
 * rasteriser. The third one is not ours: `src/verify/raster.ts` says in its
 * header that a different fontconfig changes every glyph, so the comparison
 * fails for a reason that has nothing to do with the renderer. On 2026-10-09
 * that is exactly what happened -- eleven of eleven failed on a Debian runner
 * against references made on a hosted Ubuntu one, reporting `size changed:
 * 900x337 vs 900x338`, every number true and every conclusion wrong.
 *
 * Pinning the job to the hosted runner was the first answer and is not
 * available: hosted runners are hard-stopped on this account. So the decision
 * is made here, from evidence:
 *
 *   * `baseline/RASTERISER.txt` holds the fingerprint of the machine that last
 *     wrote the references. When it matches this machine, compare -- wherever
 *     this runs. `UPDATE_BASELINES=1` writes it, so the next regeneration
 *     leaves it behind and every run after that decides on the fingerprint
 *     alone.
 *   * Until such a file exists, fall back to what is known: the committed
 *     references were made on a GitHub-hosted runner.
 *   * `ARCTOS_RASTER_BASELINES=compare` forces the comparison -- for a
 *     developer whose machine does match, and for whoever regenerates.
 *
 * When none of that holds, the per-image tests are SKIPPED, not passed, and
 * vitest reports them as skipped. The renderer is not left unguarded: the
 * SVG-structure snapshots in `test/draw/` check the same geometry without a
 * rasteriser, which is what the module header calls the font-independent half
 * of this job.
 */
const RASTERISER_FILE = join(BASELINE_DIR, "RASTERISER.txt");
const HERE = rasterToolsAvailable().ok ? rasterFingerprint() : "";
const RECORDED = existsSync(RASTERISER_FILE)
  ? readFileSync(RASTERISER_FILE, "utf8").trim()
  : null;
const CAN_JUDGE =
  UPDATE ||
  process.env["ARCTOS_RASTER_BASELINES"] === "compare" ||
  (RECORDED !== null
    ? RECORDED === HERE
    : process.env["RUNNER_ENVIRONMENT"] === "github-hosted");

if (!CAN_JUDGE) {
  console.warn(
    "[raster] image comparison skipped: this machine is not the one the\n" +
      "         reference images were rasterised on.\n" +
      `         here:     ${HERE || "(raster tools unavailable)"}\n` +
      `         baseline: ${RECORDED ?? "(no RASTERISER.txt recorded yet)"}\n` +
      "         Force with ARCTOS_RASTER_BASELINES=compare.",
  );
}

/**
 * The selection: broad enough that a change to any major shape family shows up,
 * small enough that the suite stays quick (each image costs one cairosvg call).
 * A repository diagram and a hard case for every construct group the renderer
 * has an opinion about.
 */
const SELECTION: readonly string[] = [
  "repo-seed-customer-service",
  "repo-prd-sales-with-gateway",
  "repo-parser-mixed-types-subprocess",
  "synth-all-event-types",
  "synth-all-gateway-types",
  "synth-all-task-types",
  "synth-boundary-events",
  "synth-collaboration-pools-lanes",
  "synth-data-objects-and-artifacts",
  "synth-nested-subprocesses",
  "synth-cdata-umlauts-entities",
];

const tools = rasterToolsAvailable();

async function renderToPng(xml: string): Promise<Buffer> {
  const { definitions } = await importXml(xml, { preserveSource: false });
  const result = renderDefinitions(definitions, {
    background: true,
    title: "corpus",
    // Pin everything the picture depends on, so the reference image is a
    // function of the model and the renderer alone.
    fontFamily: "sans-serif",
    fontSize: 12,
    padding: 20,
  });
  return rasterize(toSvgString(result), { width: 900 });
}

/** A tiny synthetic bitmap, so the comparator can be tested without files. */
function bitmap(
  width: number,
  height: number,
  paint: (x: number, y: number) => number,
): Bitmap {
  const data = Buffer.alloc(width * height * 3, 255);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const value = paint(x, y);
      const base = (y * width + x) * 3;
      data[base] = value;
      data[base + 1] = value;
      data[base + 2] = value;
    }
  }
  return { width, height, data };
}

describe("image comparison", () => {
  it("has its tools, or says exactly which one is missing", () => {
    expect(tools.ok, tools.reason ?? "").toBe(true);
  });

  it("forgives a one-pixel antialiasing fringe", () => {
    // A vertical stroke at x=20..23, and the same stroke whose fringe pixels
    // (x=19 and x=24) are shaded differently. That is what a font-hinting or
    // renderer-version change looks like.
    const clean = bitmap(60, 40, (x) => (x >= 20 && x <= 23 ? 0 : 255));
    const fringed = bitmap(60, 40, (x) =>
      x >= 20 && x <= 23 ? 0 : x === 19 || x === 24 ? 90 : 255,
    );
    const result = compareBitmaps(fringed, clean);
    expect(result.differingPixels).toBeGreaterThan(0);
    expect(result.erodedPixels).toBe(0);
    expect(result.ok, result.reason ?? "").toBe(true);
  });

  it("does not forgive an edge that moved two pixels", () => {
    const before = bitmap(60, 40, (x) => (x >= 20 && x <= 23 ? 0 : 255));
    const after = bitmap(60, 40, (x) => (x >= 22 && x <= 25 ? 0 : 255));
    const result = compareBitmaps(after, before);
    expect(result.erodedPixels).toBeGreaterThan(0);
    expect(result.ok).toBe(false);
    expect(result.region?.width ?? 0).toBeGreaterThan(0);
  });

  it("notices a diagram that changed size", () => {
    const result = compareBitmaps(
      bitmap(10, 10, () => 255),
      bitmap(12, 10, () => 255),
    );
    expect(result.ok).toBe(false);
    expect(result.reason).toContain("size changed");
  });

  const corpus = new Map(loadCorpus().map((entry) => [entry.name, entry]));

  for (const name of SELECTION) {
    // [OP-300] skipIf, not an early `return`: a skip is reported as a skip,
    // and a silent pass on a machine that cannot judge is the one outcome
    // worse than a wrong failure.
    it.skipIf(!CAN_JUDGE)(
      `renders ${name} the same as its reference image`,
      async () => {
        if (!tools.ok) return;
        const entry = corpus.get(name);
        expect(entry, `corpus file ${name} is missing`).toBeDefined();
        const png = await renderToPng(entry?.xml ?? "");
        const baselinePath = join(BASELINE_DIR, `${name}.png`);

        if (UPDATE || !existsSync(baselinePath)) {
          mkdirSync(BASELINE_DIR, { recursive: true });
          writeFileSync(baselinePath, png);
          // [OP-300] Record WHICH machine drew them, next to them. Without this
          // the next reader has to guess why a comparison fails, which is the
          // hour this cost on 2026-10-09.
          writeFileSync(RASTERISER_FILE, `${rasterFingerprint()}\n`, "utf8");
          // A freshly written baseline is not evidence of anything; say so.
          console.warn(
            `[raster] wrote reference image ${name}.png — look at it before committing`,
          );
          return;
        }

        const result = compareBitmaps(
          decodePng(png),
          decodePng(readFileSync(baselinePath)),
        );
        if (!result.ok) {
          const failedPath = join(BASELINE_DIR, `${name}.failed.png`);
          writeFileSync(failedPath, png);
          expect.fail(
            `${name}: ${result.reason ?? "images differ"}\n` +
              `  differing pixels: ${result.differingPixels} of ${result.totalPixels}\n` +
              `  after erosion:    ${result.erodedPixels}\n` +
              (result.region
                ? `  region:           x=${result.region.x} y=${result.region.y} ` +
                  `${result.region.width}x${result.region.height}\n`
                : "") +
              `  actual image written to ${failedPath}\n` +
              // [OP-300] Name the rasteriser before blaming the renderer. Every
              // number above can be true while the cause is a different
              // fontconfig, and that is how this test was read wrongly once.
              `  rasterised here:    ${rasterFingerprint()}\n` +
              `  references made on: ${RECORDED ?? "(not recorded)"}\n` +
              "  If those two lines differ, THAT is the finding -- not the\n" +
              "  geometry above. If the change IS intended, look at both images,\n" +
              "  then regenerate with\n" +
              "  UPDATE_BASELINES=1 npx vitest run test/verify/raster.test.ts",
          );
        }
        expect(result.ok).toBe(true);
      },
      120_000,
    );
  }
});
