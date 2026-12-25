import { createHash } from "crypto";
import { describe, expect, it } from "vitest";
import {
  MAX_PACKAGE_BYTES,
  scanMarketplacePackage,
} from "../src/lib/marketplace-package-scan";
import { SsrfBlockedError } from "../src/lib/url-safety-server";

const PKG = Buffer.from("plugin package bytes");
const SHA = createHash("sha256").update(PKG).digest("hex");
const URL_OK = "https://packages.example.com/plugin-1.0.0.tgz";

const serve = (body: Uint8Array | null, status = 200) =>
  (async () => new Response(body, { status })) as never;
const clean = async () => ({ status: "clean" as const });
const version = (over: Partial<Record<string, unknown>> = {}) =>
  ({
    packageUrl: URL_OK,
    packageSize: PKG.byteLength,
    checksumSha256: SHA,
    ...over,
  }) as never;

describe("OP-427 marketplace package scan", () => {
  it("passes a package whose size and checksum match and that ClamAV finds clean", async () => {
    const r = await scanMarketplacePackage(version(), {
      fetchImpl: serve(PKG),
      scan: clean,
    });
    expect(r.status).toBe("passed");
    expect(r.engine).toBe("builtin-integrity+clamav");
    expect(r.findings).toEqual([]);
  });

  it("fails a version without a package URL, without downloading anything", async () => {
    let called = false;
    const r = await scanMarketplacePackage(version({ packageUrl: null }), {
      fetchImpl: (async () => {
        called = true;
        return new Response(PKG);
      }) as never,
      scan: clean,
    });
    expect(r.status).toBe("failed");
    expect(r.findings[0]!.code).toBe("no_package");
    expect(called).toBe(false);
  });

  it("fails on a checksum mismatch", async () => {
    const r = await scanMarketplacePackage(version(), {
      fetchImpl: serve(Buffer.from("tampered package")),
      scan: clean,
    });
    expect(r.status).toBe("failed");
    expect(r.findings.map((f) => f.code)).toEqual([
      "size_mismatch",
      "checksum_mismatch",
    ]);
    expect(r.counts.critical).toBe(1);
  });

  it("fails without a declared checksum", async () => {
    const r = await scanMarketplacePackage(version({ checksumSha256: null }), {
      fetchImpl: serve(PKG),
      scan: clean,
    });
    expect(r.status).toBe("failed");
    expect(r.findings.map((f) => f.code)).toEqual(["no_checksum"]);
  });

  it("fails on malware", async () => {
    const r = await scanMarketplacePackage(version(), {
      fetchImpl: serve(PKG),
      scan: async () => ({
        status: "infected",
        signature: "Eicar-Test-Signature",
      }),
    });
    expect(r.status).toBe("failed");
    expect(r.findings[0]!.message).toContain("Eicar-Test-Signature");
  });

  it("warns when ClamAV is not configured and not required", async () => {
    const r = await scanMarketplacePackage(version(), {
      fetchImpl: serve(PKG),
      scan: async () => ({ status: "skipped" }),
      clamAvRequired: false,
    });
    expect(r.status).toBe("warning");
    expect(r.engine).toBe("builtin-integrity");
  });

  it("fails when ClamAV is required but not configured, or errors in fail-closed mode", async () => {
    const skipped = await scanMarketplacePackage(version(), {
      fetchImpl: serve(PKG),
      scan: async () => ({ status: "skipped" }),
      clamAvRequired: true,
    });
    expect(skipped.status).toBe("failed");
    const errored = await scanMarketplacePackage(version(), {
      fetchImpl: serve(PKG),
      scan: async () => ({ status: "error", error: "ECONNREFUSED" }),
      clamAvFailClosed: true,
    });
    expect(errored.status).toBe("failed");
  });

  it("fails on a refused URL, a failed download and an oversized package", async () => {
    const refused = await scanMarketplacePackage(version(), {
      fetchImpl: (async () => {
        throw new SsrfBlockedError("private address");
      }) as never,
      scan: clean,
    });
    expect(refused.findings[0]).toMatchObject({
      code: "url_refused",
      severity: "critical",
    });
    const notFound = await scanMarketplacePackage(version(), {
      fetchImpl: serve(null, 404),
      scan: clean,
    });
    expect(notFound.findings[0]!.code).toBe("download_failed");
    const big = await scanMarketplacePackage(version(), {
      fetchImpl: serve(new Uint8Array(MAX_PACKAGE_BYTES + 1)),
      scan: clean,
    });
    expect(big.findings[0]!.code).toBe("package_too_large");
    expect(big.status).toBe("failed");
  });
});
