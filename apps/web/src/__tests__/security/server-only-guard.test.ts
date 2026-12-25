// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-081]
//
// `packages/db/src/index.ts` exports the postgres-js pool together with
// `DATABASE_URL`; `packages/auth/src/providers.ts` carries the sign-in path
// together with Entra ID credentials. Both were protected against an import from a
// `"use client"` file only by a comment ("Node.js only").
// The bundler would have built a browser bundle from it — no error, just a
// shim and possibly inlined server constants.
//
// The remedy is the `server-only` marker. This file pins the three halves
// of which its effect consists — and the third is the actual
// reason this test exists:
//
//   1. The marker is in the browser module graph of both files.
//   2. The marker is real (its default entry throws) and Next.js carries
//      the rule that turns it into a build error.
//   3. UNDER NODE nothing happens. The obvious installation —
//      `import "server-only";` — was tried on 2026-09-03 and turned
//      1 suite in packages/db, 4 in packages/auth and 4 in apps/worker red,
//      because the package delivers its throw via the `default` condition and
//      only Next.js sets the `react-server` condition. apps/worker imports
//      `@grc/db` in 137 files. Without (3) the repair would be worse than
//      the finding.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";

const REPO = path.join(__dirname, "../../../../..");
const GUARDED = [
  "packages/db/src/index.ts",
  "packages/auth/src/providers.ts",
] as const;

describe("OP-081 — server guard, bundler half", () => {
  it.each(GUARDED)(
    "%s pulls `server-only` into the browser module graph",
    async (rel) => {
      // Everything foreign stays external; only our own tree and `server-only`
      // are actually resolved. The metafile thus answers exactly one
      // question: is the marker in this module's graph when it is bundled
      // for the browser?
      const result = await build({
        entryPoints: [path.join(REPO, rel)],
        bundle: true,
        write: false,
        platform: "browser",
        format: "esm",
        metafile: true,
        logLevel: "silent",
        plugins: [
          {
            name: "external-except-server-only",
            setup(b) {
              b.onResolve({ filter: /.*/ }, (args) => {
                if (args.kind === "entry-point") return null;
                if (args.path === "server-only") return null;
                if (args.path.startsWith(".") || path.isAbsolute(args.path))
                  return null;
                return { path: args.path, external: true };
              });
            },
          },
        ],
      });
      const inputs = Object.keys(result.metafile.inputs);
      expect(inputs.some((i) => /server-only/.test(i))).toBe(true);
    },
  );

  it("the marker is real — its default entry throws", () => {
    const require_ = createRequire(path.join(REPO, "package.json"));
    const entry = require_.resolve("server-only");
    expect(entry).toMatch(/server-only/);
    // No stub: the file consists of a `throw`.
    expect(readFileSync(entry, "utf8")).toMatch(/^\s*throw new Error\(/);
    // And the `react-server` condition points to an EMPTY file — that is
    // the reason Next.js does not trip on the server.
    const pkg = JSON.parse(
      readFileSync(path.join(path.dirname(entry), "package.json"), "utf8"),
    ) as { exports: Record<string, Record<string, string>> };
    expect(pkg.exports["."]["react-server"]).toBe("./empty.js");
  });

  it("Next.js carries the rule that turns it into a build error", () => {
    const require_ = createRequire(path.join(REPO, "apps/web/package.json"));
    const aliases = readFileSync(
      require_.resolve("next/dist/build/create-compiler-aliases.js"),
      "utf8",
    );
    // Server layers -> empty, all others -> index (the throw).
    expect(aliases).toContain(
      "'server-only$': 'next/dist/compiled/server-only/empty'",
    );
    expect(aliases).toContain(
      "'server-only$': 'next/dist/compiled/server-only/index'",
    );
    const wp = readFileSync(
      require_.resolve("next/dist/build/webpack-config.js"),
      "utf8",
    );
    expect(wp).toContain("next-invalid-import-error-loader");
    expect(wp).toContain(
      "'server-only' cannot be imported from a Client Component module.",
    );
  });

  it("the package is declared and pinned in the lockfile", () => {
    const root = JSON.parse(
      readFileSync(path.join(REPO, "package.json"), "utf8"),
    ) as { dependencies?: Record<string, string> };
    expect(root.dependencies?.["server-only"]).toBeTruthy();
    const lock = JSON.parse(
      readFileSync(path.join(REPO, "package-lock.json"), "utf8"),
    ) as { packages: Record<string, { resolved?: string }> };
    expect(lock.packages["node_modules/server-only"]).toBeTruthy();
  });
});

describe("OP-081 — server guard, Node half", () => {
  // The assurance that rules out the naive installation. If it fails,
  // apps/worker (137 files with `import … from "@grc/db"`), `migrate-all.ts`
  // and every vitest suite of this monorepo are affected as well.
  it("`@grc/db` can be imported under Node", async () => {
    const mod = (await import("@grc/db")) as Record<string, unknown>;
    expect(mod.db).toBeDefined();
  });

  it("`@grc/auth/providers` can be imported under Node", async () => {
    const mod = (await import("@grc/auth/providers")) as Record<
      string,
      unknown
    >;
    expect(typeof mod.pickAttributableOrgId).toBe("function");
  });

  it("the guard does not run into an unhandled rejection", async () => {
    const seen: unknown[] = [];
    const onReject = (r: unknown) => seen.push(r);
    process.on("unhandledRejection", onReject);
    await import("@grc/db");
    // Two ticks: the rejected promise of the dynamic import would be
    // reported as unhandled by this point at the latest.
    await new Promise((r) => setTimeout(r, 50));
    process.off("unhandledRejection", onReject);
    expect(seen).toEqual([]);
  });

  it("both files carry the guard and no static import", () => {
    for (const rel of GUARDED) {
      const src = readFileSync(path.join(REPO, rel), "utf8");
      expect(src).toMatch(/import\("server-only"\)/);
      // Exactly this must NOT be there — see the header comment.
      expect(src).not.toMatch(/^\s*import\s+["']server-only["']\s*;/m);
    }
  });
});
