// [OP-526] Every semantic colour utility the components use must have its
// token in globals.css. `text-muted-foreground`, `bg-muted`, `bg-primary`
// and the rest were used in about 300 components without a definition:
// Tailwind emitted them against an undefined variable, muted text rendered
// as body text and bars painted with them were invisible.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.join(__dirname, "../..");
const CSS = fs.readFileSync(path.join(SRC, "styles/globals.css"), "utf8");

const SEMANTIC = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "destructive-foreground",
  "border",
  "input",
  "ring",
];

function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name !== "__tests__") files(p, out);
    } else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

describe("semantic colour tokens", () => {
  it("defines every semantic token a component uses", () => {
    const prefixes =
      "bg|text|border|ring|outline|fill|stroke|from|to|via|divide|placeholder|accent|caret|decoration|shadow";
    const used = new Set<string>();
    const re = new RegExp(
      `(?:^|[\\s"'\`:])(?:${prefixes})-(${SEMANTIC.join("|")})(?=[\\s"'\`/]|$)`,
      "gm",
    );
    for (const f of files(SRC)) {
      for (const m of fs.readFileSync(f, "utf8").matchAll(re)) used.add(m[1]!);
    }
    expect(used.size).toBeGreaterThan(0);
    const missing = [...used].filter(
      (t) => !new RegExp(`--color-${t}:`).test(CSS),
    );
    expect(missing).toEqual([]);
  });
});
