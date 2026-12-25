// [Wave 5b · OP-104] The docs may no longer claim more than the code reports.
//
// Sister file to `no-fabricated-evidence.test.ts`. That suite pins down that
// no job persists a result it did not measure. This one pins down the other
// half of the same promise: that the three status documents do not list as
// done the capabilities that honestly report themselves in the code as
// "not implemented".
//
// Why this is a test and not a paragraph in a file: OP-104 arose because WP9
// made the paths honest and the docs stayed unchanged afterwards. Exactly
// this gap does not close through a one-off correction — it opens up again
// the next time. That is why the list here is derived from the SOURCE CODE
// and checked against the docs, instead of being maintained in both files.
//
// The test fails in three directions:
//   (a) a new path reports "not implemented" and is not in the
//       inventory of `docs/feature-catalog.md`;
//   (b) a path is implemented but remains in the inventory;
//   (c) someone sets one of the affected sprint rows back to a
//       bare tick.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve, dirname, join } from "path";
import { fileURLToPath } from "url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

/**
 * `git` commits every source and doc file with LF endings, but Windows
 * checkouts with `core.autocrlf=true` (the norm for this repo's Windows
 * contributors — see `.gitattributes`) rewrite them to CRLF on disk. Every
 * regex in this file counts characters across line breaks, so a stray `\r`
 * shifts every gap by one and can push a match past its budget. Reading
 * through this normalizer keeps the checks about the committed content,
 * not about which OS last checked it out.
 */
function readTextNormalized(path: string): string {
  return readFileSync(path, "utf8").replace(/\r\n/g, "\n");
}

// ── (1) Derive the inventory from the source code ────────────────────

function walk(dir: string, acc: string[] = []): string[] {
  for (const e of readdirSync(join(REPO, dir), { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name === "coverage") continue;
      walk(join(dir, e.name), acc);
    } else if (e.name.endsWith(".ts")) {
      acc.push(join(dir, e.name));
    }
  }
  return acc;
}

/**
 * The three forms in which this repo says "I measured nothing":
 *
 *  - `throw new NotImplementedEvidenceError(...)` — the job aborts and
 *    writes nothing (`apps/worker/src/lib/job-runtime.ts`).
 *  - HTTP 501 with `error: "Not implemented"` — the route refuses.
 *  - The job marks the record as `failed` and gives the reason
 *    "not implemented in this build".
 */
function discoverRefusals(): Array<{ file: string; kind: string }> {
  const out: Array<{ file: string; kind: string }> = [];
  for (const file of [
    ...walk("apps/worker/src"),
    ...walk("apps/web/src/app/api"),
  ]) {
    const src = readTextNormalized(join(REPO, file));
    const kinds: string[] = [];
    if (/new NotImplementedEvidenceError\(/.test(src)) kinds.push("throw");
    if (/error:\s*"Not implemented"/.test(src) && /status:\s*501/.test(src))
      kinds.push("501");
    if (
      /not implemented in this[\s\S]{0,20}build/.test(src) &&
      /report\.fail|errorMessage|errorLog/.test(src)
    )
      kinds.push("failed");
    if (kinds.length > 0)
      out.push({ file: file.replace(/\\/g, "/"), kind: kinds.join("+") });
  }
  // The definition of the error type itself is not a path that reports
  // anything.
  return out.filter((r) => r.file !== "apps/worker/src/lib/job-runtime.ts");
}

// ── (2) The documents ────────────────────────────────────────────────

const CATALOG = readTextNormalized(join(REPO, "docs/feature-catalog.md"));
const CLAUDE_MD = readTextNormalized(join(REPO, "AGENTS.md"));
const STATUS = readTextNormalized(join(REPO, "docs/STATUS.md"));

/**
 * A Markdown table row in which `key` is a cell of its own.
 *
 * `AGENTS.md` has the sprint range in the first column, `docs/STATUS.md`
 * in the second — that is why all cells are searched instead of fixing
 * on one position.
 */
function tableRow(doc: string, key: string): string | undefined {
  for (const line of doc.split("\n")) {
    if (!line.startsWith("|")) continue;
    const cells = line.split("|").map((c) => c.trim());
    if (cells.includes(key)) return line;
  }
  return undefined;
}

describe("Docs against honest refusals (OP-104)", () => {
  const refusals = discoverRefusals();

  it("finds the refusing source files at all", () => {
    // Safeguard against a silent mistake in the derivation: if the pattern
    // were broken, the suite would run green with an empty list and check
    // exactly nothing. That was one of the eight findings of this audit
    // about gates that could not fire.
    // [OP-417] The floor was 10; implemented features have brought the real
    // count to 9 files. A broken pattern would find none, so 5 still
    // catches it.
    expect(refusals.length).toBeGreaterThanOrEqual(5);
  });

  it("every refusing file is listed in the inventory of docs/feature-catalog.md", () => {
    const missing = refusals
      .map((r) => r.file)
      .filter((f) => !CATALOG.includes(f));
    expect(
      missing,
      `Not in the inventory: ${missing.join(", ")} — the code reports "not ` +
        `implemented", the docs do not list the path.`,
    ).toEqual([]);
  });

  it("the inventory lists no file that no longer refuses", () => {
    // Rows of the inventory table: `| `apps/...` | ... |`
    const listed = [...CATALOG.matchAll(/^\|\s*`(apps\/[^`]+\.ts)`/gm)].map(
      (m) => m[1],
    );
    expect(listed.length, "inventory table not found").toBeGreaterThan(0);
    const known = new Set(refusals.map((r) => r.file));
    const stale = listed.filter((f) => !known.has(f as string));
    expect(
      stale,
      `In the inventory, but no longer refusing: ${stale.join(", ")} — ` +
        `either the capability was built (then the row must go) ` +
        `or the refusal was removed without replacing it.`,
    ).toEqual([]);
  });

  it("the path count stated in the inventory matches the code", () => {
    // 4 HTTP endpoints + 7 cron jobs + 8 module background processes.
    const moduleCrons = readTextNormalized(
      join(REPO, "apps/worker/src/lib/module-aware-cron.ts"),
    );
    const moduleProcesses = [...moduleCrons.matchAll(/:\s*notImplemented\(/g)]
      .length;
    // [OP-368] module-aware-cron.ts counts as its module processes, not as
    // one file -- and since OP-368 it no longer refuses at all.
    const moduleFile = refusals.some(
      (r) => r.file === "apps/worker/src/lib/module-aware-cron.ts",
    )
      ? 1
      : 0;
    const paths = refusals.length - moduleFile + moduleProcesses;

    const stated = CATALOG.match(/<!--\s*OP-104:refusal-paths=(\d+)\s*-->/);
    expect(
      stated,
      "docs/feature-catalog.md has no marker `<!-- OP-104:refusal-paths=N -->`",
    ).not.toBeNull();
    expect(
      Number(stated?.[1]),
      `The code has ${paths} refusing paths (${refusals.length - 1} files ` +
        `plus ${moduleProcesses} module processes); the docs state ${stated?.[1]}.`,
    ).toBe(paths);
  });

  // ── (3) No bare tick on an affected row ────────────────────────────

  const CLAIM_ROWS: Array<{
    doc: string;
    src: string;
    key: string;
    why: string;
  }> = [
    {
      doc: "AGENTS.md",
      src: CLAUDE_MD,
      key: "34–37",
      why: "GRC Agents (MCP) — MCP does not appear in the application code",
    },
    {
      doc: "AGENTS.md",
      src: CLAUDE_MD,
      key: "62–66",
      why: "connector test, health and identity sync answer 501",
    },
    {
      doc: "AGENTS.md",
      src: CLAUDE_MD,
      key: "67–71",
      why: "AI Evidence Review, Predictive Risk and Control Testing refuse",
    },
    {
      doc: "AGENTS.md",
      src: CLAUDE_MD,
      key: "82–86",
      why: "Simulation Engine and marketplace scanner refuse",
    },
    {
      doc: "docs/STATUS.md",
      src: STATUS,
      key: "10–37",
      why: "contains bulk import and the GRC agents",
    },
    {
      doc: "docs/STATUS.md",
      src: STATUS,
      key: "62–66",
      why: "Connectors",
    },
    {
      doc: "docs/STATUS.md",
      src: STATUS,
      key: "67–71",
      why: "AI Evidence Review, Predictive Risk, Control Testing",
    },
    {
      doc: "docs/STATUS.md",
      src: STATUS,
      key: "82–86",
      why: "Simulation Engine, Marketplace",
    },
    {
      doc: "docs/feature-catalog.md",
      src: CATALOG,
      key: "82–86",
      why: "Simulation Engine, Marketplace",
    },
  ];

  for (const row of CLAIM_ROWS) {
    it(`${row.doc}: row "${row.key}" carries no bare tick (${row.why})`, () => {
      const line = tableRow(row.src, row.key);
      expect(line, `row "${row.key}" not found in ${row.doc}`).toBeDefined();
      expect(
        line,
        `${row.doc} lists "${row.key}" as done, although: ${row.why}.`,
      ).toMatch(/⚠️/);
    });
  }
});
