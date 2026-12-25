/**
 * Minimal ASN.1 DER encoder.
 *
 * Written from scratch rather than pulled from a library because the only
 * thing we need it for is building a single RFC 3161 TimeStampReq and
 * parsing the few fields of TimeStampResp that matter for verification.
 * The surface area of @peculiar/asn1-schema (or the pkijs family) is
 * enormous by comparison and pulls ~500 KB of dependencies.
 *
 * Supported encodings (just what we need):
 *  - INTEGER (non-negative, arbitrary length)
 *  - BOOLEAN
 *  - OCTET STRING
 *  - NULL
 *  - OBJECT IDENTIFIER
 *  - SEQUENCE
 *
 * Tag classes: universal only. No implicit/explicit tags needed for
 * our TimeStampReq.
 */

const TAG = {
  INTEGER: 0x02,
  BIT_STRING: 0x03,
  OCTET_STRING: 0x04,
  NULL: 0x05,
  OID: 0x06,
  SEQUENCE: 0x30,
  BOOLEAN: 0x01,
} as const;

/** Encode a length field (short form < 128, long form otherwise). */
function encodeLength(length: number): Buffer {
  if (length < 0x80) return Buffer.from([length]);
  const bytes: number[] = [];
  let n = length;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

/** Wrap a raw payload with a tag + length prefix. */
function tlv(tag: number, value: Buffer): Buffer {
  return Buffer.concat([Buffer.from([tag]), encodeLength(value.length), value]);
}

export function encodeInteger(value: number | bigint | Buffer): Buffer {
  let bytes: Buffer;
  if (Buffer.isBuffer(value)) {
    bytes = value;
  } else {
    // Encode non-negative integer as big-endian, minimum length, with a
    // leading 0x00 if the top bit would otherwise be set (so it stays
    // interpretable as positive).
    const big = typeof value === "bigint" ? value : BigInt(value);
    // [OP-065] `tmp[0] & 0x80` was an error under `noUncheckedIndexedAccess`,
    // and behind it lay a real one: for a NEGATIVE value the loop
    // `while (n > 0n)` does not run even once, `tmp` stays empty,
    // `undefined & 0x80` yields 0 — and the output was an INTEGER with
    // content length 0. That is not an "imprecise" value, that is invalid
    // DER, and it would only have been noticed by the counterparty. The
    // comment directly above has always said "non-negative integer"; now the
    // code enforces that too, instead of presupposing it.
    if (big < 0n) {
      throw new Error(
        `encodeInteger expects a non-negative value, got ${big.toString()}`,
      );
    }
    if (big === 0n) return tlv(TAG.INTEGER, Buffer.from([0]));
    // The most significant byte is carried along while generating instead of
    // being looked up afterwards via `tmp[0]`: the last loop iteration stores
    // it, and so it needs neither an index access nor an assumption about the
    // length of `tmp`.
    const tmp: number[] = [];
    let n = big;
    let msb = 0;
    while (n > 0n) {
      msb = Number(n & 0xffn);
      tmp.unshift(msb);
      n >>= 8n;
    }
    if (msb & 0x80) tmp.unshift(0);
    bytes = Buffer.from(tmp);
  }
  return tlv(TAG.INTEGER, bytes);
}

export function encodeOctetString(value: Buffer): Buffer {
  return tlv(TAG.OCTET_STRING, value);
}

export function encodeNull(): Buffer {
  return Buffer.from([TAG.NULL, 0x00]);
}

export function encodeBoolean(value: boolean): Buffer {
  return tlv(TAG.BOOLEAN, Buffer.from([value ? 0xff : 0x00]));
}

/** Encode an OID from its dotted-decimal string form. */
export function encodeOid(oid: string): Buffer {
  const parts = oid.split(".").map((p) => parseInt(p, 10));
  // [OP-065] `parts[0] * 40 + parts[1]` sat behind a length check that the
  // compiler could not connect to the index access. The destructuring
  // replaces the length check with the same statement in a form the
  // compiler can follow — no additional branch.
  // In addition, arcs are checked to be whole and non-negative: `parseInt`
  // returns `NaN` for "2.16.x", and `NaN * 40 + …` is `NaN` again —
  // `Buffer.from([NaN])` silently writes a 0x00 from it. A wrong OID would
  // thus have produced a syntactically valid but semantically wrong
  // identifier.
  const [firstArc, secondArc, ...rest] = parts;
  if (firstArc === undefined || secondArc === undefined) {
    throw new Error("OID must have at least two components");
  }
  if (parts.some((p) => !Number.isInteger(p) || p < 0)) {
    throw new Error(`OID contains a non-numeric component: ${oid}`);
  }

  const first = firstArc * 40 + secondArc;
  const bytes: number[] = [first];

  for (const part of rest) {
    if (part < 128) {
      bytes.push(part);
      continue;
    }
    const encoded: number[] = [];
    let n = part;
    while (n > 0) {
      encoded.unshift(n & 0x7f);
      n >>= 7;
    }
    // Set high bit on all bytes except the last.
    // [OP-065] `encoded[i] |= 0x80` reads and writes via the index; `map` is
    // handed the value and knows no `undefined`.
    const last = encoded.length - 1;
    bytes.push(...encoded.map((b, i) => (i < last ? b | 0x80 : b)));
  }

  return tlv(TAG.OID, Buffer.from(bytes));
}

export function encodeSequence(...children: Buffer[]): Buffer {
  return tlv(TAG.SEQUENCE, Buffer.concat(children));
}

/**
 * Convenience: AlgorithmIdentifier ::= SEQUENCE { algorithm OID, parameters ANY }.
 * For SHA-256 the parameters are NULL per RFC 5754.
 */
export function encodeAlgorithmIdentifier(
  oid: string,
  parametersNull = true,
): Buffer {
  return encodeSequence(
    encodeOid(oid),
    ...(parametersNull ? [encodeNull()] : []),
  );
}

/** SHA-256 OID per RFC 5754 / NIST */
export const OID_SHA256 = "2.16.840.1.101.3.4.2.1";

// ──────────────────────────────────────────────────────────────
// Minimal DER parser — just enough to extract what we need from
// a TimeStampResp.
// ──────────────────────────────────────────────────────────────

export interface DerNode {
  tag: number;
  value: Buffer;
  /** Offset in the original buffer where this node ends (exclusive) */
  end: number;
}

/**
 * Parse one TLV from `buf` starting at `offset`. Returns tag+value+endOffset.
 *
 * [OP-065] This parser had NO bounds checking, and for a parser of foreign
 * bytes that is not a cosmetic flaw. It reads the response of an RFC 3161
 * time-stamping authority (`freetsa.ts`) — i.e. bytes from whoever
 * terminates the TLS connection. `noUncheckedIndexedAccess` made three paths
 * visible on which it silently returned nonsense instead of an error:
 *
 *  1. **Truncated node.** `buf[offset]` beyond the buffer is `undefined`;
 *     `tag` was declared as `number` and in truth carried `undefined`.
 *     `lenByte < 0x80` is false with `undefined`, so the code ran into the
 *     long-form branch, `undefined & 0x7f` yielded 0 and thus length 0 — an
 *     empty node with `tag: undefined`, which every tag comparison at the
 *     caller would have treated as "does not match", instead of rejecting
 *     the response as mangled.
 *
 *  2. **Negative length.** `length = (length << 8) | …` computes in signed
 *     32 bit. Four length bytes with the top bit set (`84 FF …`) produced a
 *     NEGATIVE length, and thus an `end` that lies BEFORE the node's own
 *     start. In `readChildren`, `off = child.end` is set — so the offset ran
 *     backwards, and the loop worked its way back out of the negative in
 *     steps of two: up to ~8 million iterations, pushing just as many nodes
 *     into an array. A malicious TSA response of a few bytes is enough for
 *     that.
 *
 *  3. **Length beyond the end of the buffer.** `subarray` silently
 *     truncates, yet `end` points past the buffer. The caller received a
 *     value that was too short without being told — in a `messageImprint`
 *     comparison, exactly the kind of difference one does not want to guess
 *     at.
 *
 * All three now end in an exception. That is the right outcome: `freetsa.ts`
 * catches every error on this path and turns it into a
 * `TimestampValidationError` — the timestamp then counts as not provided,
 * and that is exactly what it is.
 */
export function readNode(buf: Buffer, offset = 0): DerNode {
  const tag = buf[offset];
  const lenByte = buf[offset + 1];
  if (tag === undefined || lenByte === undefined) {
    throw new Error(
      `DER: truncated node at offset ${offset} (buffer is ${buf.length} bytes)`,
    );
  }

  let lenBytes = 0;
  let length: number;

  if (lenByte < 0x80) {
    length = lenByte;
  } else {
    lenBytes = lenByte & 0x7f;
    // 0x80 on its own is BER's "indefinite length"; DER does not know it.
    // More than four length bytes would be > 4 GiB and not representable in
    // this context anyway.
    if (lenBytes === 0 || lenBytes > 4) {
      throw new Error(
        `DER: unsupported length encoding (0x${lenByte.toString(16)}) at offset ${offset}`,
      );
    }
    length = 0;
    for (let i = 0; i < lenBytes; i++) {
      const b = buf[offset + 2 + i];
      if (b === undefined) {
        throw new Error(
          `DER: truncated length field at offset ${offset} (buffer is ${buf.length} bytes)`,
        );
      }
      // Multiplication instead of `<< 8`: the shift operator computes in
      // signed 32 bit and turned four length bytes into a negative length
      // (see point 2 above). This way `length` stays ≥ 0.
      length = length * 256 + b;
    }
  }

  const valueStart = offset + 2 + lenBytes;
  const valueEnd = valueStart + length;
  if (valueEnd > buf.length) {
    throw new Error(
      `DER: node at offset ${offset} declares ${length} content bytes but only ${buf.length - valueStart} are present`,
    );
  }
  return {
    tag,
    value: buf.subarray(valueStart, valueEnd),
    end: valueEnd,
  };
}

/**
 * Parse the children of a SEQUENCE / SET node.
 *
 * The loop sets `off = child.end` and therefore only makes progress as long
 * as `end > off` holds. Since the bounds check in {@link readNode} that is
 * provable: `length` is ≥ 0 there and `end = off + 2 + lenBytes + length`,
 * i.e. at least `off + 2`. Before, `length` could become negative — see
 * point 2 in the header of `readNode`.
 */
export function readChildren(node: DerNode): DerNode[] {
  const out: DerNode[] = [];
  let off = 0;
  while (off < node.value.length) {
    const child = readNode(node.value, off);
    out.push(child);
    off = child.end;
  }
  return out;
}
