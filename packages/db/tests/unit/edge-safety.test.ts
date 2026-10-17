// [OP-290 · 2026-10-08] The gate that keeps Node built-ins out of the edge
// bundle, tested against its own failure mode.
//
// `apps/web/src/middleware.ts` runs in the edge runtime. It imported
// `authConfig` from the `@grc/auth` INDEX, and the index re-exports Node-only
// modules on purpose; OP-284 added `./account-token`, which does
// `import { randomBytes, createHash } from "node:crypto"` at top level. The
// middleware then threw on module EVALUATION, and a middleware that throws
// there answers every matched request with a 500 — the whole application was
// unreachable in any production build, login included.
//
// Three signals said otherwise: `next dev` evaluates middleware in Node,
// `next build` compiles the edge bundle without evaluating it, and the E2E job
// reported "Start web server failed", which reads like runner flake. So the
// value of `scripts/check-edge-safety.mjs` rests entirely on it actually
// firing — which is what these assertions are for. The defect is reconstructed
// as a fixture tree rather than asserted against a package list, because a
// package list goes stale and the shape of the defect does not.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  isBuiltin,
  importsOf,
  resolveSpec,
  findBuiltinChain,
} from "../../../../scripts/check-edge-safety.mjs";

const REPO = path.join(__dirname, "../../../..");

/**
 * The OP-290 shape, in miniature: an entry point that reaches a Node built-in
 * only through a barrel file, exactly as the middleware reached `node:crypto`
 * through `@grc/auth`'s index.
 */
let dir: string;

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "arctos-edge-"));
  mkdirSync(dir, { recursive: true });

  writeFileSync(
    path.join(dir, "node-only.ts"),
    'import { randomBytes } from "node:crypto";\nexport const t = () => randomBytes(8);\n',
  );
  writeFileSync(
    path.join(dir, "edge-safe.ts"),
    'import type { Session } from "next-auth";\nexport const cfg: Session | null = null;\n',
  );
  // The barrel: edge-safe AND Node-only behind one specifier.
  writeFileSync(
    path.join(dir, "barrel.ts"),
    'export { cfg } from "./edge-safe";\nexport { t } from "./node-only";\n',
  );
  writeFileSync(
    path.join(dir, "entry-via-barrel.ts"),
    'import { cfg } from "./barrel";\nexport default cfg;\n',
  );
  writeFileSync(
    path.join(dir, "entry-direct.ts"),
    'import { cfg } from "./edge-safe";\nexport default cfg;\n',
  );
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the gate fires on the defect it was written for", () => {
  it("reports a built-in reached through a barrel file", () => {
    const hit = findBuiltinChain(path.join(dir, "entry-via-barrel.ts"));

    expect(hit).not.toBeNull();
    expect(hit!.spec).toBe("node:crypto");
  });

  it("reports the whole CHAIN, not just the offending file", () => {
    // The chain was the expensive part to work out by hand. A gate that named
    // only `node:crypto` would leave the next reader where I started.
    const hit = findBuiltinChain(path.join(dir, "entry-via-barrel.ts"));
    const names = hit!.chain.map((f: string) => path.basename(f));

    expect(names).toEqual(["entry-via-barrel.ts", "barrel.ts", "node-only.ts"]);
  });

  it("clears the same tree once the entry imports the narrow module", () => {
    // This is the fix, in miniature: same files, same built-in on disk, but
    // nothing on the entry point's import path reaches it.
    expect(findBuiltinChain(path.join(dir, "entry-direct.ts"))).toBeNull();
  });
});

describe("what counts as a built-in", () => {
  it("catches the prefixed and the bare form alike", () => {
    // `node:crypto` and `crypto` are the same hazard; only the first is what
    // this repository happens to write.
    expect(isBuiltin("node:crypto")).toBe(true);
    expect(isBuiltin("crypto")).toBe(true);
    expect(isBuiltin("node:fs/promises")).toBe(true);
  });

  it("does not flag the edge-safe imports the middleware legitimately uses", () => {
    for (const spec of [
      "next/server",
      "next/headers",
      "next-auth",
      "@grc/shared",
      "@grc/auth/config",
    ]) {
      expect(isBuiltin(spec), spec).toBe(false);
    }
  });
});

describe("type-only imports are erased, so they cannot drag a module in", () => {
  it("skips `import type` and keeps value imports", () => {
    const specs = importsOf(path.join(dir, "edge-safe.ts"));

    // `import type { Session } from "next-auth"` is gone before bundling.
    // Treating it as a real edge would redden the gate on every file that
    // imports a type from a Node-only module — a false positive that would
    // get the gate switched off.
    expect(specs).not.toContain("next-auth");
  });

  it("keeps a plain value import", () => {
    expect(importsOf(path.join(dir, "node-only.ts"))).toContain("node:crypto");
  });
});

describe("workspace subpaths resolve through the exports map", () => {
  it("resolves @grc/auth/config to the file the exports map names", () => {
    // Without this the walker would silently stop at every `@grc/*` import and
    // the gate would pass by not looking.
    const f = resolveSpec("@grc/auth/config", path.join(REPO, "x.ts"));

    expect(f).not.toBeNull();
    expect(f!.replace(/\\/g, "/")).toContain("packages/auth/src/config.ts");
  });

  it("resolves the bare package to its index", () => {
    const f = resolveSpec("@grc/auth", path.join(REPO, "x.ts"));

    expect(f!.replace(/\\/g, "/")).toContain("packages/auth/src/index.ts");
  });
});

describe("the live repository holds the property", () => {
  it("the middleware reaches no Node built-in", () => {
    // The assertion the deployment depends on. If this reddens, every request
    // to a production build answers 500.
    const entry = path.join(REPO, "apps", "web", "src", "middleware.ts");

    expect(findBuiltinChain(entry)).toBeNull();
  });

  it("and @grc/auth's index still does, which is why the middleware must not import it", () => {
    // Not a defect — the index is documented as carrying Node-only exports.
    // Asserting it keeps this test honest: the fix is the middleware's import,
    // not a claim that the index became edge-safe.
    const hit = findBuiltinChain(
      path.join(REPO, "packages", "auth", "src", "index.ts"),
    );

    expect(hit).not.toBeNull();
  });
});
