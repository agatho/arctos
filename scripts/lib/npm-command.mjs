// ============================================================================
// [ARCTOS-FULL-2026-08-31 · OP-246] Calling npm, on every platform
// ============================================================================
//
// On Windows there is NO name under which npm runs for
// `execFileSync(…, { shell: false })` — both obvious ones are dead ends, and
// both were re-measured on the owner's machine on 2026-09-09:
//
//   execFileSync("npm",     …)  →  Error: spawnSync npm ENOENT
//   execFileSync("npm.cmd", …)  →  Error: spawnSync npm.cmd EINVAL
//
// The second is the interesting case and the reason the first version of
// this file was wrong: since the countermeasure to CVE-2024-27980, Node
// refuses to start a `.cmd` or `.bat` file without a shell. The common advice
// "use `npm.cmd` on Windows" is therefore outdated, and it fails LOUDLY —
// which is a stroke of luck here.
//
// The approach that works without a shell on both platforms is the same one
// the four runner scripts from OP-234 take: do not look for the launcher,
// look for the JavaScript entry point and run it with the running Node
// binary. npm lives in the Node installation:
//
//   Windows  <node>/node_modules/npm/bin/npm-cli.js
//   POSIX    <node>/../lib/node_modules/npm/bin/npm-cli.js
//
// Both locations measured on 2026-09-09 (Windows: C:\nvm4w\nodejs\…, Linux:
// /opt/node22/lib/…).
//
// `shell: true` would be the shorter answer and the worse one: it passes the
// arguments through a shell, and with that the meaning of `&`, `|` and `^`
// suddenly depends on the content of the arguments.
// ============================================================================

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

function npmCliPath() {
  const nodeDir = dirname(process.execPath);
  const candidates = [
    join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js"),
    join(nodeDir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
  ];
  for (const k of candidates) if (existsSync(k)) return k;
  return null;
}

const NPM_CLI = npmCliPath();

/**
 * Calls npm and returns stdout.
 *
 * The caller gets errors as from `execFileSync` — in particular `e.stdout`
 * is preserved, which both call sites rely on: on a peer warning `npm ls`
 * ends with exit != 0, but still returns complete JSON.
 */
export function runNpm(args, options = {}) {
  if (NPM_CLI) {
    return execFileSync(process.execPath, [NPM_CLI, ...args], options);
  }
  // No npm-cli.js next to the Node installation. On POSIX, `npm` in the PATH
  // is an ordinary program and runs without a shell too; on Windows there is
  // no way left, so better a message that says what is going on than an
  // `ENOENT` that looks like "npm is broken".
  if (process.platform === "win32") {
    throw new Error(
      "npm-cli.js was not found next to the Node installation " +
        `(${dirname(process.execPath)}), and on Windows npm cannot be started ` +
        "without a shell via `npm.cmd` (EINVAL since CVE-2024-27980). " +
        "Run with a Node installation that ships npm.",
    );
  }
  return execFileSync("npm", args, options);
}
