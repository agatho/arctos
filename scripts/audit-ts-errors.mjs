#!/usr/bin/env node
// audit-ts-errors.mjs
//
// Run tsc --noEmit on apps/web, group errors by code + by dominant
// pattern, write docs/perf/ts-errors-report.md for review.
//
// Heuristic categories:
//   - drizzle-rows: `.rows` on a db.execute() result -- postgres-js
//     returns the array directly, .rows does not exist
//   - null-safety: 18048, 2538 (index with undefined, null checks)
//   - type-mismatch: 2322, 2345, 2352, 2559 (type does not match)
//   - property-missing: 2339 without .rows (genuinely missing props)
//   - implicit-any: 7006

import { spawn } from "node:child_process";
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname.replace(
  /^\/([A-Za-z]:)/,
  "$1",
);
const OUT_DIR = join(ROOT, "docs/perf");
const OUT_MD = join(OUT_DIR, "ts-errors-report.md");

function runTsc() {
  return new Promise((resolve) => {
    const proc = spawn(
      "npx.cmd",
      ["tsc", "--noEmit", "--project", "apps/web/tsconfig.json"],
      {
        cwd: ROOT,
        shell: true,
      },
    );
    let out = "";
    proc.stdout.on("data", (d) => (out += d.toString()));
    proc.stderr.on("data", (d) => (out += d.toString()));
    proc.on("close", () => resolve(out));
  });
}

function parse(output) {
  const errors = [];
  const re = /^(.+?)\((\d+),(\d+)\):\s*error\s+(TS\d+):\s*(.+)$/gm;
  let m;
  while ((m = re.exec(output)) !== null) {
    errors.push({
      file: m[1],
      line: Number(m[2]),
      col: Number(m[3]),
      code: m[4],
      message: m[5],
    });
  }
  return errors;
}

function categorize(e) {
  if (e.code === "TS2339" && /Property 'rows' does not exist/.test(e.message))
    return "drizzle-rows";
  if (e.code === "TS18048" || e.code === "TS2538") return "null-safety";
  if (
    ["TS2322", "TS2345", "TS2352", "TS2559", "TS2551", "TS2353"].includes(
      e.code,
    )
  )
    return "type-mismatch";
  if (e.code === "TS2307") return "missing-module";
  if (e.code === "TS7006") return "implicit-any";
  if (e.code === "TS2554") return "arg-count";
  if (e.code === "TS2339") return "property-missing";
  if (e.code === "TS2769") return "overload-mismatch";
  if (e.code === "TS2367") return "comparison-no-overlap";
  return "other";
}

async function main() {
  console.log("Running tsc (this takes ~30-60s)...");
  const out = await runTsc();
  const errors = parse(out);
  console.log(`Total errors: ${errors.length}`);

  await mkdir(OUT_DIR, { recursive: true });

  const byCat = new Map();
  const byCode = new Map();
  const byFile = new Map();
  for (const e of errors) {
    const cat = categorize(e);
    if (!byCat.has(cat)) byCat.set(cat, []);
    byCat.get(cat).push(e);
    byCode.set(e.code, (byCode.get(e.code) ?? 0) + 1);
    byFile.set(e.file, (byFile.get(e.file) ?? 0) + 1);
  }

  const md = [];
  md.push(`# TypeScript-Errors-Report`);
  md.push(``);
  md.push(`_Generated: ${new Date().toISOString()}_`);
  md.push(``);
  md.push(`**Total: ${errors.length} errors** in ${byFile.size} files.`);
  md.push(``);
  md.push(
    `The build runs anyway (\`ignoreBuildErrors\` is active for apps/web). The errors are therefore development bugs, not build blockers.`,
  );
  md.push(``);

  md.push(`## By category`);
  md.push(``);
  md.push(`| Category | Count | Fix strategy |`);
  md.push(`|---|---|---|`);
  const strat = {
    "drizzle-rows":
      "db.execute() in postgres-js returns the array directly -- remove `.rows`, add a type cast if needed. RISKY: check runtime compatibility.",
    "null-safety": "Add a null guard / optional chaining / default value.",
    "type-mismatch":
      "Align the types (Zod schema vs Drizzle column, enum vs string).",
    "missing-module": "Install the package or widen the import to `unknown`.",
    "implicit-any": "Add an explicit type annotation.",
    "arg-count": "Correct the call signature.",
    "property-missing":
      "The property really does not exist -- review the code.",
    "overload-mismatch":
      "Check the function overload, adjust the argument types if needed.",
    "comparison-no-overlap":
      "`===` between disjoint literal types -- logic bug.",
    other: "Review individually.",
  };
  for (const [cat, items] of [...byCat.entries()].sort(
    (a, b) => b[1].length - a[1].length,
  )) {
    md.push(`| \`${cat}\` | ${items.length} | ${strat[cat] ?? "-"} |`);
  }
  md.push(``);

  md.push(`## By TS code`);
  md.push(``);
  md.push(`| Code | Count |`);
  md.push(`|---|---|`);
  for (const [code, n] of [...byCode.entries()].sort((a, b) => b[1] - a[1])) {
    md.push(`| ${code} | ${n} |`);
  }
  md.push(``);

  md.push(`## Hot spots (files with >=3 errors)`);
  md.push(``);
  md.push(`| File | Count |`);
  md.push(`|---|---|`);
  for (const [f, n] of [...byFile.entries()].sort((a, b) => b[1] - a[1])) {
    if (n < 3) break;
    const rel = f.replace(/\\/g, "/");
    md.push(`| \`${rel}\` | ${n} |`);
  }
  md.push(``);

  md.push(`## Fix priorities`);
  md.push(``);
  md.push(`1. **null-safety** (simple isolated fixes) -- quick wins`);
  md.push(`2. **implicit-any / arg-count / missing-module** -- isolated`);
  md.push(`3. **type-mismatch** -- synchronise Zod and Drizzle (medium)`);
  md.push(
    `4. **drizzle-rows** -- requires runtime validation (ADR-014: possibly a separate ADR for the Drizzle migration)`,
  );
  md.push(``);

  await writeFile(OUT_MD, md.join("\n"));
  console.log(`-> ${OUT_MD}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
