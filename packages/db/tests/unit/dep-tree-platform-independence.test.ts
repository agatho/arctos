// [OP-289 · 2026-10-08] The licence manifest and the SBOMs must describe the
// PRODUCT, not the machine that generated them.
//
// `scripts/lib/dep-tree.mjs` is the shared base for `generate-sbom.mjs`,
// `generate-notice.mjs` and `license-gate.mjs`. It used to read only
// `npm ls` — the INSTALLED tree. Packages carrying an `os` or `cpu`
// constraint install only on matching hosts, so every artefact described
// whoever ran the generator: 219 such packages in this lockfile, 90 of them
// production, 35 carrying LGPL-3.0-or-later or MPL-2.0 attribution duties.
//
// ARCTOS ships as a Linux container. The committed manifest had been generated
// on Windows, documented `lightningcss-win32-x64-msvc`, and omitted every
// Linux binary the image actually contains. CI could not see it because the
// licence gate sits behind `npm audit` in the `security` job, and that step
// failed for weeks, short-circuiting the five checks after it.
//
// These assertions are about the PROPERTY, not about a package list, because a
// package list goes stale and a property does not. They are deliberately
// cheap: no install, no network, no generator run — just the helper against
// the lockfile that is checked in beside them.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(__dirname, "../../../..");

type LockEntry = {
  version?: string;
  license?: string;
  dev?: boolean;
  os?: string[];
  cpu?: string[];
};

const lock = JSON.parse(
  readFileSync(path.join(ROOT, "package-lock.json"), "utf8"),
) as { packages: Record<string, LockEntry> };

/** Every platform-constrained package the lockfile pins, host-independently. */
const platformEntries = Object.entries(lock.packages)
  .filter(([p]) => p.startsWith("node_modules/"))
  .filter(([, m]) => (m.os || m.cpu) && m.version);

describe("the lockfile is a complete, host-independent source", () => {
  it("pins platform-constrained packages for every platform at once", () => {
    // If this ever reached zero the helper would have nothing to read and the
    // host-dependence would be back without any other test noticing.
    expect(platformEntries.length).toBeGreaterThan(100);
  });

  it("carries a licence identifier for effectively all of them", () => {
    // The fix depends on this: a package not installed on this host has no
    // package.json to read, so the lockfile's `license` field is the only
    // source. Measured 2026-10-08: 1 098 of 1 115 entries carry one.
    const withLicence = platformEntries.filter(([, m]) => m.license);

    expect(withLicence.length / platformEntries.length).toBeGreaterThan(0.95);
  });

  it("includes the Linux binaries the shipped container contains", () => {
    // The four CI named when the licence gate finally ran. Two were introduced
    // by the sharp 0.35.5 bump; two had been missing silently for much longer.
    const names = platformEntries.map(([p]) =>
      p.slice(p.lastIndexOf("node_modules/") + "node_modules/".length),
    );

    for (const required of [
      "@img/sharp-libvips-linux-x64",
      "@img/sharp-libvips-linuxmusl-x64",
      "lightningcss-linux-x64-gnu",
      "lightningcss-linux-x64-musl",
    ]) {
      expect(names, required).toContain(required);
    }
  });

  it("still carries attribution-requiring licences among them", () => {
    // The reason this matters at all. If every platform package were MIT the
    // omission would be untidy rather than a compliance defect.
    const attribution = platformEntries.filter(([, m]) =>
      /LGPL|MPL|CC-BY/.test(m.license ?? ""),
    );

    expect(attribution.length).toBeGreaterThan(10);
  });
});

describe("the committed manifest covers the shipped platforms", () => {
  const manifest = readFileSync(
    path.join(ROOT, "THIRD-PARTY-LICENSES.md"),
    "utf8",
  );

  it("names every attribution-requiring platform package", () => {
    // This is what `license-gate.mjs` checks, asserted here against the
    // LOCKFILE rather than against whatever this host installed — so it holds
    // on a developer's Windows machine and on a Linux runner alike, which the
    // gate itself cannot claim.
    const missing = platformEntries
      .filter(([, m]) => !m.dev)
      .filter(([, m]) => /LGPL|MPL|CC-BY/.test(m.license ?? ""))
      .map(([p]) =>
        p.slice(p.lastIndexOf("node_modules/") + "node_modules/".length),
      )
      .filter((name) => !manifest.includes(name));

    expect(missing).toEqual([]);
  });

  it("covers all six platform families, not just the generator's own", () => {
    // Before the fix a Windows-generated manifest named win32 and nothing
    // else. Any single family dropping to zero means host-dependence is back.
    for (const family of [
      "linux",
      "linuxmusl",
      "darwin",
      "win32",
      "android",
      "freebsd",
    ]) {
      const hits = manifest
        .split("\n")
        .filter((l) => l.startsWith("### ") && l.includes(family));

      expect(hits.length, family).toBeGreaterThan(0);
    }
  });
});
