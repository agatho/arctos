// Platform-neutral entry point for `next build`.
//
// [ARCTOS-FULL-2026-08-31 · Addendum to O-E]
// The build script was `NODE_OPTIONS='--max-old-space-size=4096' next build`.
// The leading variable assignment is POSIX shell syntax; on Windows npm runs
// scripts through `cmd.exe`, and there it is not a valid command
// ("'NODE_OPTIONS' is not recognized as an internal or external command").
// The production build was therefore impossible on Windows.
//
// The heap limit has to be fixed when the Node process starts, so it cannot
// be set afterwards via process.env. That is why this script starts `next`
// as a child process with the flag. `require.resolve` finds the binary
// regardless of whether npm put it in `apps/web/node_modules` or in the
// hoisted root tree.
//
// Deliberately without `cross-env`: another production dependency for an
// assignment that twelve lines of standard library take care of would be
// the worse trade in a project with SBOM and licence obligations.

import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

let nextBin;
try {
  nextBin = require.resolve("next/dist/bin/next");
} catch (error) {
  console.error(
    "[build] `next` could not be resolved. Was `npm ci` run?\n" +
      "Note: if NODE_ENV=production is set in the environment, npm omits the\n" +
      "devDependencies and `next` is missing. Then run `npm ci --include=dev`.",
  );
  console.error(error);
  process.exit(1);
}

const heapMb = process.env.ARCTOS_BUILD_HEAP_MB ?? "4096";
const args = [
  `--max-old-space-size=${heapMb}`,
  nextBin,
  "build",
  ...process.argv.slice(2),
];

const result = spawnSync(process.execPath, args, { stdio: "inherit" });

if (result.error) {
  console.error("[build] next could not be started:", result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
