// [ARCTOS-FULL-2026-08-31 / Wave 4b, Strand 6 · OP-065]
// The minimal DER parser from `src/lib/asn1-der.ts` — bounds checks.
//
// Why this file
// -------------
// This parser reads the response of an RFC 3161 time-stamping authority
// (`src/lib/freetsa.ts`), i.e. bytes from whoever terminates the TLS
// connection — and, during periodic re-verification, also `audit_anchor.proof`
// from the database. Until 2026-09-03 it had NOT A SINGLE bounds check.
// `noUncheckedIndexedAccess` made that visible: `buf[offset]` beyond the
// buffer is `undefined`, and JavaScript silently turns that into a 0 in a
// bitwise expression.
//
// Measured on 2026-09-03 against 01d0e4cc:
//
//   readNode(Buffer.alloc(0))                  → { tag: undefined, len: 0, end: 2 }
//   readNode([0x30])                           → { tag: 48, len: 0, end: 2 }
//   readNode([0x04, 0x10, 0x01])               → declares 16 content bytes,
//                                                returns 1, end: 18 (past the buffer)
//   readNode([0x30,0x84,0xff,0xff,0xff,0xf0])  → { len: 0, end: -10 }
//   readNode([0x30,0x80,0x01,0x02])            → BER "indefinite length",
//                                                read as length 0
//
// And the most serious case, also measured: `readChildren` on a node whose
// content is the six bytes `30 84 ff 00 00 00`. The length computation
// `length = (length << 8) | byte` overflows in SIGNED 32 bit, the first child
// reports `end: -16777210`, and `off = child.end` sets the offset BEFORE the
// start. From there the loop runs upwards again in steps of two — and hits
// exactly 0, because -16777210 is even. There it reads the same node again
// and jumps back to -16777210: an infinite loop that pushes one node into an
// array in every iteration. The measurement run ended with exit 137 (killed
// by the kernel for lack of memory); with a cap instead of the array it
// counted 50,000,000 iterations in 1.9 s with no end in sight. Six bytes are
// enough to kill the worker process.
//
// All cases now end in an exception. That is the right outcome:
// `freetsa.ts` catches every error on this path and turns it into a
// `TimestampValidationError` — the timestamp then counts as not provided, and
// that is exactly what it is.

import { describe, it, expect } from "vitest";
import {
  readNode,
  readChildren,
  encodeInteger,
  encodeOid,
  encodeSequence,
  encodeOctetString,
  OID_SHA256,
} from "../src/lib/asn1-der";

describe("readNode — bounds checks instead of silent zeros", () => {
  it("rejects an empty buffer instead of returning tag: undefined", () => {
    expect(() => readNode(Buffer.alloc(0), 0)).toThrow(/truncated node/i);
  });

  it("rejects a node without a length byte", () => {
    expect(() => readNode(Buffer.from([0x30]), 0)).toThrow(/truncated node/i);
  });

  it("rejects a content length that extends past the end of the buffer", () => {
    // Before: `subarray` silently truncated — the caller got 1 instead of 16
    // bytes without being told. In a `messageImprint` comparison that is
    // exactly the kind of difference one does not want to guess at.
    expect(() => readNode(Buffer.from([0x04, 0x10, 0x01]), 0)).toThrow(
      /declares 16 content bytes but only 1/,
    );
  });

  it("rejects a length field whose length bytes are themselves missing", () => {
    expect(() => readNode(Buffer.from([0x30, 0x82, 0x01]), 0)).toThrow(
      /truncated length field/i,
    );
  });

  it('rejects the BER form "indefinite length" (0x80)', () => {
    // DER does not know it. Before, it was read as length 0 — the content
    // disappeared without comment.
    expect(() => readNode(Buffer.from([0x30, 0x80, 0x01, 0x02]), 0)).toThrow(
      /unsupported length encoding/i,
    );
  });

  it("rejects more than four length bytes", () => {
    const buf = Buffer.concat([
      Buffer.from([0x30, 0x85]),
      Buffer.alloc(5, 0x01),
    ]);
    expect(() => readNode(buf, 0)).toThrow(/unsupported length encoding/i);
  });

  it("computes four length bytes unsigned — no more negative length", () => {
    // `0x84 ff ff ff f0` produced the int32 number -16 via `<< 8` and thus
    // `end: -10`, i.e. an end BEFORE the start. Now the length is
    // 4,294,967,280 and is rejected as "extends past the buffer".
    const buf = Buffer.from([0x30, 0x84, 0xff, 0xff, 0xff, 0xf0]);
    let end: number | null = null;
    try {
      end = readNode(buf, 0).end;
    } catch {
      end = null;
    }
    expect(end).not.toBe(-10);
    expect(() => readNode(buf, 0)).toThrow(/content bytes but only/);
  });

  it("reads a well-formed node unchanged", () => {
    const der = encodeOctetString(Buffer.from("hallo", "utf8"));
    const node = readNode(der, 0);
    expect(node.tag).toBe(0x04);
    expect(node.value.toString("utf8")).toBe("hallo");
    expect(node.end).toBe(der.length);
  });

  it("reads a long-form length (0x81/0x82) correctly", () => {
    for (const n of [200, 1000, 70000]) {
      const der = encodeOctetString(Buffer.alloc(n, 0x2a));
      const node = readNode(der, 0);
      expect(node.value.length).toBe(n);
      expect(node.end).toBe(der.length);
    }
  });
});

describe("readChildren — always makes progress", () => {
  it("does not hang on a negative child length", () => {
    // CAUTION: Against the state at 01d0e4cc this test does NOT terminate.
    // The loop ran forever (see the header of this file: exit 137, 50 million
    // iterations without end). It is thus also the proof that the old state
    // did not pass it — it would have taken the test run down with it.
    const inner = Buffer.from([0x30, 0x84, 0xff, 0x00, 0x00, 0x00]);
    const node = { tag: 0x30, value: inner, end: inner.length };
    const t0 = Date.now();
    expect(() => readChildren(node)).toThrow();
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it("splits a well-formed SEQUENCE into its children", () => {
    const der = encodeSequence(
      encodeInteger(1),
      encodeOid(OID_SHA256),
      encodeOctetString(Buffer.from([0xaa, 0xbb])),
    );
    const children = readChildren(readNode(der, 0));
    expect(children.map((k) => k.tag)).toEqual([0x02, 0x06, 0x04]);
    expect(children[2]?.value.toString("hex")).toBe("aabb");
  });
});

describe("encodeInteger — non-negative values only", () => {
  it("rejects a negative value instead of producing an empty INTEGER", () => {
    // Measured on 2026-09-03 against 01d0e4cc: `encodeInteger(-1)` returned
    // `0200` — tag INTEGER, length 0, no content. That is not an imprecise
    // value, that is invalid DER, and it would only have been noticed by the
    // counterparty. The comment in the code has always said "non-negative".
    expect(() => encodeInteger(-1)).toThrow(/non-negative/i);
    expect(() => encodeInteger(-12345n)).toThrow(/non-negative/i);
  });

  it("encodes 0, small and large values as before", () => {
    expect(encodeInteger(0).toString("hex")).toBe("020100");
    expect(encodeInteger(1).toString("hex")).toBe("020101");
    // Leading 0x00, so that the value stays positive.
    expect(encodeInteger(0x80).toString("hex")).toBe("0202" + "0080");
    expect(encodeInteger(0x1234n).toString("hex")).toBe("0202" + "1234");
  });
});

describe("encodeOid — numeric arcs", () => {
  it("rejects an OID with a non-numeric arc", () => {
    // Measured on 2026-09-03 against 01d0e4cc: `encodeOid("2.a.1")` returned
    // `060201` — `parseInt("a")` is `NaN`, `NaN * 40 + NaN` is `NaN`, and
    // `Buffer.from([NaN])` silently writes a 0x00 from it. The output was a
    // syntactically valid but semantically wrong identifier.
    expect(() => encodeOid("2.a.1")).toThrow(/non-numeric/i);
    expect(() => encodeOid("1.2..3")).toThrow(/non-numeric/i);
    expect(() => encodeOid("2")).toThrow(/at least two components/i);
  });

  it("encodes the SHA-256 OID unchanged", () => {
    // 2.16.840.1.101.3.4.2.1 — RFC 5754.
    expect(encodeOid(OID_SHA256).toString("hex")).toBe(
      "0609" + "608648016503040201",
    );
  });
});
