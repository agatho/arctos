/**
 * The shadow comparison against `bpmn-js` — temporary by design.
 *
 * Two levels:
 *   1. **Import agreement over the corpus.** Load every corpus document into
 *      both engines with no editing at all and compare the models. This is the
 *      cheapest and strictest signal there is: DI is read, not computed, so a
 *      bounds difference here can only be an import defect.
 *   2. **Edit agreement.** Replay generated operation sequences through both
 *      engines and compare the resulting documents.
 *
 * Every difference is classified (`src/verify/shadow.ts`). An unclassified one
 * fails the test — there is no "close enough" here.
 *
 * The whole file disappears with `bpmn-js`; see the header of
 * `src/verify/drivers/bpmnjs.ts` for the four conditions that say when.
 */

import { writeFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { installBpmnJsSupport } from "./jsdom-svg";
import { editableBases, representativeBases } from "./bases";
import {
  BpmnJsDriver,
  isBpmnJsAvailable,
} from "../../src/verify/drivers/bpmnjs";
import { createArctosDriver } from "../../src/verify/drivers/arctos";
import {
  formatDivergences,
  shadowCompare,
  summarize,
  type Divergence,
} from "../../src/verify/shadow";
import { generateSequence } from "../../src/verify/property";
import { Rng } from "../../src/verify/random";
import type { ModelingDriver } from "../../src/verify/driver";

installBpmnJsSupport();

const SEED = Number(process.env["SHADOW_SEED"] ?? 424242);
const SEQUENCES = Number(process.env["SHADOW_SEQUENCES"] ?? 8);
const LENGTH = Number(process.env["SHADOW_LENGTH"] ?? 6);

/**
 * [ARCTOS-FULL-2026-08-31 · OP-020…OP-025] Where the measurement report is
 * written when `SHADOW_REPORT` is set.
 *
 * Why this is needed: until now the histogram only went out via
 * `console.info`, and vitest does not show the output of a *green* test.
 * Whoever had to substantiate the before/after numbers — and that is exactly
 * what the way of working has demanded since the audit — had to write a
 * throwaway file for it. The number in the log and the number in the test
 * bench then drifted apart as soon as someone parameterised the throwaway
 * file differently. Now the same run that turns green or red also writes the
 * report:
 *
 *   SHADOW_SEED=13337 SHADOW_SEQUENCES=100 SHADOW_LENGTH=10 \
 *   SHADOW_REPORT=/tmp/shadow.json npx vitest run test/verify/shadow.test.ts
 *
 * Without the variable nothing changes.
 */
const REPORT = process.env["SHADOW_REPORT"];

function writeReport(
  section: string,
  divergences: readonly Divergence[],
): void {
  if (!REPORT) return;
  const histogram: Record<string, number> = {};
  for (const divergence of divergences) {
    const key = `${divergence.verdict ?? "UNCLASSIFIED"} ${divergence.signature}`;
    histogram[key] = (histogram[key] ?? 0) + 1;
  }
  writeFileSync(
    `${REPORT}.${section}.json`,
    JSON.stringify(
      {
        seed: SEED,
        sequences: SEQUENCES,
        length: LENGTH,
        summary: summarize(divergences),
        histogram,
        divergences: divergences.map((d) => ({
          verdict: d.verdict,
          signature: d.signature,
          detail: d.detail,
        })),
      },
      null,
      2,
    ),
  );
}

let available = false;

async function drivers(): Promise<
  { ours: ModelingDriver; reference: ModelingDriver } | undefined
> {
  const ours = await createArctosDriver();
  const reference = await BpmnJsDriver.create();
  if (!ours || !reference) return undefined;
  return { ours, reference };
}

describe("shadow comparison against bpmn-js (temporary)", () => {
  beforeAll(
    async () => {
      available =
        (await isBpmnJsAvailable()) &&
        (await createArctosDriver()) !== undefined;
    },
    // [OP-301] This hook loads bpmn-js and builds two engine drivers in jsdom.
    // Vitest's default hook timeout is 10 s, which held on a hosted runner and
    // did not on the self-hosted one: on 2026-10-09 it timed out and took the
    // whole suite with it -- reported as a failed SUITE with its three tests
    // marked skipped, while the other 895 tests in this package passed. A hook
    // that is slow is not a hook that is wrong.
    60_000,
  );

  it("has both engines available, or says why not", async () => {
    // Not a skip: when this stops being true it is either the end of the
    // watermark (good, delete the file) or a broken modeling layer (bad, and
    // silence would be the worst possible answer).
    const bpmnJs = await isBpmnJsAvailable();
    const arctos = (await createArctosDriver()) !== undefined;
    if (!bpmnJs) {
      console.warn(
        "[shadow] bpmn-js is gone. If that was deliberate (plan §5.6), delete " +
          "src/verify/shadow.ts, src/verify/drivers/bpmnjs.ts, test/verify/jsdom-svg.ts " +
          "and this file in one commit.",
      );
    }
    if (!arctos) {
      console.warn(
        "[shadow] src/modeling/ could not be loaded; nothing to compare against.",
      );
    }
    expect(bpmnJs || arctos).toBe(true);
  });

  it("imports every corpus document into the same model", async () => {
    if (!available) return;
    const all: Divergence[] = [];
    const unclassified: { file: string; divergences: readonly Divergence[] }[] =
      [];

    for (const entry of editableBases()) {
      const pair = await drivers();
      if (!pair) return;
      try {
        const result = await shadowCompare({
          baseXml: entry.xml,
          ops: [],
          ours: pair.ours,
          reference: pair.reference,
        });
        all.push(...result.divergences);
        if (!result.ok) {
          unclassified.push({
            file: entry.name,
            divergences: result.unclassified,
          });
        }
      } finally {
        pair.ours.destroy();
        pair.reference.destroy();
      }
    }

    console.info(
      `[shadow] import over corpus: ${JSON.stringify(summarize(all))}`,
    );
    writeReport("import", all);
    if (unclassified.length > 0) {
      expect.fail(
        `unclassified divergences on import in ${unclassified.length} file(s):\n` +
          unclassified
            .slice(0, 4)
            .map(
              (entry) =>
                `${entry.file}:\n${formatDivergences(entry.divergences, 8)}`,
            )
            .join("\n\n"),
      );
    }
  }, 300_000);

  it("produces the same document after the same edits", async () => {
    if (!available) return;
    const rng = new Rng(SEED);
    const bases = representativeBases();
    const all: Divergence[] = [];
    const failures: string[] = [];

    for (let run = 0; run < SEQUENCES; run += 1) {
      const base = rng.pick(bases);
      const ops = generateSequence(rng, LENGTH);
      const pair = await drivers();
      if (!pair) return;
      try {
        const result = await shadowCompare({
          baseXml: base.xml,
          ops,
          ours: pair.ours,
          reference: pair.reference,
        });
        all.push(...result.divergences);
        if (!result.ok) {
          failures.push(
            `${base.name}, sequence ${run}:\n${formatDivergences(result.unclassified, 6)}`,
          );
        }
      } finally {
        pair.ours.destroy();
        pair.reference.destroy();
      }
    }

    // The histogram, not just the totals: a report needs to say *which* classes
    // are open, and a single noisy class must not read as many problems.
    const histogram: Record<string, number> = {};
    for (const divergence of all) {
      const key = `${divergence.verdict ?? "UNCLASSIFIED"} ${divergence.signature}`;
      histogram[key] = (histogram[key] ?? 0) + 1;
    }
    console.info(
      `[shadow] ${SEQUENCES} edited sequences: ${JSON.stringify(summarize(all))}\n` +
        Object.entries(histogram)
          .sort((a, b) => b[1] - a[1])
          .map(([key, count]) => `    ${String(count).padStart(4)}  ${key}`)
          .join("\n"),
    );
    writeReport("edit", all);
    if (failures.length > 0) {
      expect.fail(
        `unclassified divergences after editing (${failures.length} of ${SEQUENCES} sequences).\n` +
          "Every difference needs a verdict in DIVERGENCE_RULES (src/verify/shadow.ts) — a " +
          "difference is not evidence that bpmn-js is right.\n\n" +
          failures.slice(0, 3).join("\n\n"),
      );
    }
  }, 600_000);
});
