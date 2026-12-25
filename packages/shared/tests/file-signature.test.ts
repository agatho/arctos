// [ARCTOS-FULL-2026-08-31 / Wave 4c · OP-069] Magic-byte check of uploads.
//
// Why this file
// -------------
// `packages/shared/src/lib/file-signature.ts` is the answer to #S04-06: the
// MIME check on upload trusted the `Content-Type` sent by the client, so
// arbitrary content could be stored as `application/pdf` and later served
// again with exactly that `Content-Type`. The module header describes the
// countermeasure in detail.
//
// Measured on 2026-09-03: of the four functions of this module NONE was
// covered, and in the whole repository there was not a single test file that
// touched it — although it is wired into two live places
// (`api/v1/documents/[id]/upload/route.ts` and
// `lib/import-export/file-parser.ts`). A security control whose effect has
// never been measured is a claim.
//
// What is therefore tested is the promise, not the implementation:
//   * the SNIFFED type decides, not the declared one;
//   * executable content is rejected, whatever the allowlist says;
//   * a ZIP container only counts as what the caller has allowed;
//   * "unknown" is a rejection without `allowUnknownForText`.

import { describe, it, expect } from "vitest";
import {
  sniffFileType,
  looksLikeText,
  verifyUploadSignature,
  MAGIC_BYTE_SIGNATURES,
  ALWAYS_FORBIDDEN_MIMES,
} from "../src/lib/file-signature";

/** Creates a buffer from bytes plus some padding after them. */
function bytes(head: number[], fill = 64): Uint8Array {
  const b = new Uint8Array(head.length + fill);
  b.set(head, 0);
  b.fill(0x41, head.length); // 'A'
  return b;
}

const PDF = bytes([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
const ZIP = bytes([0x50, 0x4b, 0x03, 0x04]);
const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ELF = bytes([0x7f, 0x45, 0x4c, 0x46]);
const PE = bytes([0x4d, 0x5a, 0x90, 0x00]);
const SHELL = new TextEncoder().encode("#!/bin/sh\nrm -rf /\n");
const CSV = new TextEncoder().encode("id;titel;status\n1;Risiko A;offen\n");

const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// ---------------------------------------------------------------------------
describe("sniffFileType", () => {
  it("detects PDF, ZIP and PNG by their leading bytes", () => {
    expect(sniffFileType(PDF)?.mime).toBe("application/pdf");
    expect(sniffFileType(ZIP)?.mime).toBe("application/zip");
    expect(sniffFileType(PNG)?.mime).toBe("image/png");
  });

  it("detects WEBP despite the four placeholder bytes in the signature", () => {
    // RIFF <4-byte length> WEBP — the length is arbitrary; without wildcard
    // handling not a single WEBP would be recognised.
    const webp = bytes([
      0x52, 0x49, 0x46, 0x46, 0x2a, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    expect(sniffFileType(webp)?.mime).toBe("image/webp");
  });

  it("does not detect a RIFF that is NOT a WEBP as WEBP", () => {
    // RIFF....WAVE — the same first four bytes, a different container. One
    // wildcard too many, and this file would get through as an image.
    const wav = bytes([
      0x52, 0x49, 0x46, 0x46, 0x2a, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45,
    ]);
    expect(sniffFileType(wav)).toBeNull();
  });

  it("returns null for content without a signature (CSV, text, XML)", () => {
    expect(sniffFileType(CSV)).toBeNull();
    expect(sniffFileType(new TextEncoder().encode("<svg/>"))).toBeNull();
  });

  it("returns null for a buffer shorter than the signature", () => {
    // A truncated "%PD" is not a PDF; without the length check the comparison
    // here would run past the end of the buffer.
    expect(sniffFileType(new Uint8Array([0x25, 0x50, 0x44]))).toBeNull();
    expect(sniffFileType(new Uint8Array([]))).toBeNull();
  });

  it("recognises every signature of the table again — the table is consistent", () => {
    // Protects against the creeping failure mode "a short signature is placed
    // before a longer one and shadows it": every signature must map itself
    // back onto the same MIME type.
    for (const sig of MAGIC_BYTE_SIGNATURES) {
      const probe = bytes(sig.bytes.map((b) => b ?? 0x00));
      const hit = sniffFileType(probe);
      expect(
        hit,
        `signature ${sig.label} was not recognised at all`,
      ).not.toBeNull();
      expect(hit!.mime, `signature ${sig.label} is shadowed`).toBe(sig.mime);
    }
  });
});

// ---------------------------------------------------------------------------
describe("looksLikeText", () => {
  it("treats CSV and UTF-8 with umlauts as text", () => {
    expect(looksLikeText(CSV)).toBe(true);
    expect(looksLikeText(new TextEncoder().encode("Grüße, Ärger, Öl"))).toBe(
      true,
    );
  });

  it("treats anything with a NUL byte as binary", () => {
    expect(looksLikeText(new Uint8Array([0x41, 0x00, 0x42]))).toBe(false);
  });

  it("treats a binary stream without NUL as binary", () => {
    const bin = new Uint8Array(200);
    for (let i = 0; i < bin.length; i++) bin[i] = 0x01 + (i % 7);
    expect(looksLikeText(bin)).toBe(false);
  });

  it("looks only at the sample at the start", () => {
    // The call's signature promises `sampleSize`; without effect the promise
    // would be false. Text head + binary tail, sample only over the head.
    const buf = new Uint8Array(200);
    buf.fill(0x41, 0, 100);
    buf.fill(0x01, 100);
    expect(looksLikeText(buf, 100)).toBe(true);
    expect(looksLikeText(buf, 200)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe("verifyUploadSignature — the sniffed type decides", () => {
  it("rejects a PNG posing as a PDF — exactly finding S04-06", () => {
    const res = verifyUploadSignature(PNG, {
      allowedMimes: ["application/pdf"],
      declaredMime: "application/pdf",
    });
    expect(res.ok).toBe(false);
    expect(res.detectedMime).toBe("image/png");
    expect(res.reason).toMatch(/not in the allowed list/);
  });

  it("on success returns the sniffed type for storage, not the declared one", () => {
    const res = verifyUploadSignature(PNG, {
      allowedMimes: ["image/png"],
      declaredMime: "application/pdf", // a lie
    });
    expect(res.ok).toBe(true);
    expect(res.detectedMime).toBe("image/png");
  });

  it.each([
    ["ELF binary", ELF],
    ["Windows PE", PE],
    ["shell script", SHELL],
  ])("rejects %s even if its type is on the allowlist", (_n, buf) => {
    const sniffed = sniffFileType(buf)!;
    expect(ALWAYS_FORBIDDEN_MIMES.has(sniffed.mime)).toBe(true);
    const res = verifyUploadSignature(buf, {
      // The caller explicitly allows the type — the hard block must still
      // apply, otherwise it would not be one.
      allowedMimes: [sniffed.mime, "application/pdf"],
      declaredMime: "application/pdf",
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/Executable content detected/);
  });

  it("accepts a ZIP container as xlsx when the caller allows xlsx", () => {
    const res = verifyUploadSignature(ZIP, {
      allowedMimes: [XLSX],
      declaredMime: XLSX,
    });
    expect(res.ok).toBe(true);
    expect(res.detectedMime).toBe(XLSX);
  });

  it("rejects the same ZIP container when only PDF is allowed", () => {
    const res = verifyUploadSignature(ZIP, {
      allowedMimes: ["application/pdf"],
      declaredMime: XLSX,
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/ZIP container/);
  });

  it("rejects a ZIP whose declared type is OOXML but not allowed", () => {
    const res = verifyUploadSignature(ZIP, {
      allowedMimes: ["image/png"],
      declaredMime: XLSX,
    });
    expect(res.ok).toBe(false);
  });

  it("accepts a ZIP as ZIP when application/zip itself is allowed", () => {
    const res = verifyUploadSignature(ZIP, {
      allowedMimes: ["application/zip"],
      declaredMime: "",
    });
    expect(res.ok).toBe(true);
    expect(res.detectedMime).toBe("application/zip");
  });

  it("rejects unknown content without allowUnknownForText", () => {
    const res = verifyUploadSignature(CSV, {
      allowedMimes: ["text/csv"],
      declaredMime: "text/csv",
    });
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/no recognisable file signature/);
  });

  it("lets CSV through with allowUnknownForText and keeps the allowed declared type", () => {
    const res = verifyUploadSignature(CSV, {
      allowedMimes: ["text/csv"],
      declaredMime: "text/csv",
      allowUnknownForText: true,
    });
    expect(res.ok).toBe(true);
    expect(res.detectedMime).toBe("text/csv");
  });

  it("falls back to text/plain with allowUnknownForText when the declared type is not allowed", () => {
    // Otherwise a disallowed, freely chosen Content-Type would still make its
    // way into the database via the text path.
    const res = verifyUploadSignature(CSV, {
      allowedMimes: ["text/csv"],
      declaredMime: "application/pdf",
      allowUnknownForText: true,
    });
    expect(res.ok).toBe(true);
    expect(res.detectedMime).toBe("text/plain");
  });

  it("rejects binary content without a signature even with allowUnknownForText", () => {
    const bin = new Uint8Array(200);
    for (let i = 0; i < bin.length; i++) bin[i] = 0x01 + (i % 7);
    const res = verifyUploadSignature(bin, {
      allowedMimes: ["text/csv"],
      allowUnknownForText: true,
    });
    expect(res.ok).toBe(false);
  });

  it("rejects a shell script on the text path too — it has a signature", () => {
    // `#!` is a recognised signature, so the check does NOT run into the
    // unknown branch but into the hard block. Without the signature a script
    // would be plain text and would get through.
    const res = verifyUploadSignature(SHELL, {
      allowedMimes: ["text/csv"],
      declaredMime: "text/csv",
      allowUnknownForText: true,
    });
    expect(res.ok).toBe(false);
    expect(res.detectedMime).toBe("text/x-shellscript");
  });
});
