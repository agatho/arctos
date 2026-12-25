// ============================================================================
// The envelope format of the whistleblower ciphertexts, as a module of its own.
//
// [ARCTOS-FULL-2026-08-31 · Wave 5c · OP-128]
//
// `scripts/reseal-wb-secrets.mjs` has to read and write byte for byte the
// same format as `packages/shared/src/wb-crypto.ts`. An .mjs cannot import
// the TypeScript source, so the rules exist twice — and that is exactly the
// spot where such things drift apart.
//
// That is why the format lives here instead of in the script: as a module it
// can be tested. `packages/shared/tests/wb-crypto-reseal-format.test.ts`
// encrypts with one side and decrypts with the other, in both directions,
// with and without AAD binding. If one side moves, the test fails.
//
// Format (see wb-crypto.ts `encrypt`/`decrypt`):
//   v2:     `v2:<keyId>:<aadBase64Url>:<base64(ivHex:tagHex:ciphertextHex)>`
//   legacy: `base64(ivHex:tagHex:ciphertextHex)` — no key id, no AAD
//
// AES-256-GCM, IV 16 bytes like `wb-crypto.ts` (`randomBytes(16)`), tag 16
// bytes, payload hex-encoded INSIDE the base64 wrapper.
//
// On the IV length, measured rather than claimed: a different length here
// would NOT be the dangerous case — the IV is in the envelope, GCM accepts
// any length, and `createDecipheriv` gets it back from the same string. A
// `WB_IV_BYTES` artificially set to 12 passed green in the cross-check. What
// REALLY breaks is any change to the decomposition: prefix, order of the
// three parts, encoding, AAD section. That is exactly what
// `packages/shared/tests/wb-crypto-reseal-format.test.ts` targets; a `v3:`
// instead of `v2:` makes five checks there fail.
//
// Never outputs plaintext or key material.
// ============================================================================

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const WB_ALGO = "aes-256-gcm";
export const WB_IV_BYTES = 16;
export const WB_HEX_KEY_RE = /^[0-9a-fA-F]{64}$/;

/**
 * Splits a ciphertext into its components.
 *
 * Returns `null` if the value does not look like a ciphertext. The caller
 * counts that separately instead of taking it for a key error — "not
 * readable" and "not a ciphertext at all" are two different findings.
 */
export function parseWbEnvelope(value) {
  if (typeof value !== "string" || value === "") return null;

  const isV2 = value.startsWith("v2:");
  let payload = value;
  let aad;
  let keyId = null;

  if (isV2) {
    const parts = value.split(":");
    if (parts.length < 4) return null;
    keyId = parts[1];
    const aadB64 = parts[2];
    payload = parts.slice(3).join(":");
    if (aadB64) {
      aad = Buffer.from(aadB64, "base64url").toString("utf8");
    }
  }

  let combined;
  try {
    combined = Buffer.from(payload, "base64").toString("utf8");
  } catch {
    return null;
  }
  const [ivHex, tagHex, ciphertext] = combined.split(":");
  if (!ivHex || !tagHex || !ciphertext) return null;
  if (!/^[0-9a-f]+$/i.test(ivHex) || !/^[0-9a-f]+$/i.test(tagHex)) return null;
  if (!/^[0-9a-f]*$/i.test(ciphertext)) return null;

  return { ivHex, tagHex, ciphertext, aad, keyId, legacy: !isV2 };
}

/** Decrypts a split envelope. Throws on a wrong key. */
export function decryptWbEnvelope(key, env) {
  const decipher = createDecipheriv(
    WB_ALGO,
    key,
    Buffer.from(env.ivHex, "hex"),
  );
  if (env.aad !== undefined) decipher.setAAD(Buffer.from(env.aad, "utf8"));
  decipher.setAuthTag(Buffer.from(env.tagHex, "hex"));
  let out = decipher.update(env.ciphertext, "hex", "utf8");
  out += decipher.final("utf8");
  return out;
}

/**
 * Opens the ciphertext or returns `null` — without ever throwing.
 *
 * A re-seal tries two keys; "does not fit" is the normal case there and not
 * an exceptional state.
 */
export function tryDecryptWbEnvelope(key, env) {
  try {
    return decryptWbEnvelope(key, env);
  } catch {
    return null;
  }
}

/**
 * Writes a ciphertext in the v2 format.
 *
 * `aad === undefined` produces an empty AAD section — exactly what
 * `wb-crypto.ts` writes for a call without binding and interprets on reading
 * as "no binding required".
 */
export function encryptWbEnvelope(key, keyId, plaintext, aad) {
  const iv = randomBytes(WB_IV_BYTES);
  const cipher = createCipheriv(WB_ALGO, key, iv);
  if (aad !== undefined) cipher.setAAD(Buffer.from(aad, "utf8"));
  let encrypted = cipher.update(plaintext, "utf8", "hex");
  encrypted += cipher.final("hex");
  const tag = cipher.getAuthTag().toString("hex");
  const payload = Buffer.from(
    `${iv.toString("hex")}:${tag}:${encrypted}`,
  ).toString("base64");
  const aadPart =
    aad === undefined ? "" : Buffer.from(aad, "utf8").toString("base64url");
  return `v2:${keyId}:${aadPart}:${payload}`;
}
