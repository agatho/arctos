/**
 * [OP-548] No literal `\n` in a shell command line.
 *
 * `deploy/update-all.sh` re-executes itself when a pull changed it. Since
 * 2026-10-10 that line read `exec bash \n    /opt/arctos/deploy/update-all.sh`:
 * a backslash-n where a line continuation was meant. Bash reads the unquoted
 * `\n` as the word `n`, so the re-exec ran a script called `n`, failed, and
 * stopped the deploy right after the pull — on every deploy that changed
 * update-all.sh itself. `bash -n` does not catch it: the line is valid
 * syntax.
 *
 * This test reads every tracked shell script and fails on a `\n` outside
 * quotes and outside comments. Inside quotes (`printf "a\n"`) it is a
 * deliberate escape and is allowed.
 */
import { execFileSync } from "child_process";
import { readFileSync } from "fs";
import { dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
import { describe, expect, it } from "vitest";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "../../../..");

function shellScripts(): string[] {
  return execFileSync("git", ["-C", REPO, "ls-files", "-z", "*.sh"], {
    encoding: "utf8",
  })
    .split("\0")
    .filter(Boolean);
}

/** Positions of an unquoted, uncommented `\n` on one line, if any. */
function bareBackslashN(line: string): boolean {
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === "\\" && quote === '"') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) return false;
    if (c === "'" || c === '"') {
      quote = c;
      continue;
    }
    if (c === "\\") {
      if (line[i + 1] === "n") return true;
      i++;
    }
  }
  return false;
}

describe("OP-548 shell scripts have no literal \\n in a command", () => {
  it("finds tracked shell scripts", () => {
    expect(shellScripts().length).toBeGreaterThan(10);
  });

  it("no script has an unquoted backslash-n", () => {
    const offenders: string[] = [];
    for (const file of shellScripts()) {
      const lines = readFileSync(join(REPO, file), "utf8").split("\n");
      lines.forEach((line, i) => {
        if (bareBackslashN(line))
          offenders.push(`${file}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it("recognises the defect and allows quoted escapes", () => {
    expect(bareBackslashN("  exec bash \\n    /opt/x.sh")).toBe(true);
    expect(bareBackslashN('printf "a\\n"')).toBe(false);
    expect(bareBackslashN("echo 'a\\n'")).toBe(false);
    expect(bareBackslashN("  exec bash \\")).toBe(false);
    expect(bareBackslashN("# exec bash \\n")).toBe(false);
  });
});
