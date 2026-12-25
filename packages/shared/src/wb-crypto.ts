// Whistleblowing encryption utilities — AES-256-GCM
// Encryption is handled at the API layer; DB stores ciphertext.
//
// ── ARCTOS-FULL-2026-08-31 · WP8 · S07-02 (High), S07-19 (Low) ────────
//
// S07-02: `hashIp()` was an UNSALTED SHA-256 over the IP address. The
// auditor reversed the value from a /24 network with 256 hash operations;
// the whole IPv4 space can be computed on commodity hardware in minutes. The
// value is stored in `wb_report.ip_hash`, whose schema comment claims "NOT
// plaintext". In fact the whistleblower's IP address was stored in plain
// text — attributable to a specific person via DHCP, VPN and proxy logs
// (HinSchG §8).
//
// S07-19, five individual findings on key management:
//   1. one key for all tenants and cases
//   2. no rotation path (unlike SECRET_ENCRYPTION_KEY, where there is
//      SECRET_ENCRYPTION_KEY_PREVIOUS + a re-seal script)
//   3. GCM without AAD — a ciphertext is not bound to its row; anyone with
//      UPDATE rights can copy it from report A to report B and the
//      decryption succeeds unnoticed
//   4. documentation drift: "end-to-end encryption of the case attachments"
//      — neither end-to-end (the server holds the key and decrypts itself)
//      nor attachments (they were not stored at all, S07-20)
//   5. no start-up check: an installation without a key starts, the
//      reporting portal accepts reports and acknowledges them with 500 — the
//      reporting channel mandated by HinSchG §12 is dead without anyone
//      noticing
//
// What this file now provides:
//   * `hashIp()` is an HMAC under WB_PSEUDONYM_KEY (alternatively derived
//     from WB_ENCRYPTION_KEY, so that an existing installation is not left
//     without pseudonymisation) with a tenant discriminator. Reversal is
//     therefore no longer a dictionary over 2^32 addresses but guessing a
//     256-bit key.
//   * `encrypt()/decrypt()` bind the ciphertext to its row via AAD and carry
//     a key identifier; `WB_ENCRYPTION_KEY_PREVIOUS` allows rotation without
//     data loss.
//   * `assertWbCryptoConfigured()` is the start-up check.
//
// Compatibility: ciphertexts in the old format (`base64(iv:tag:ct)`) are
// still decrypted. New ciphertexts carry the prefix `v2:`.
//
// What is NOT solved here and is listed under "Needs from other packages":
// one key PER TENANT (S07-19.1). That is an operations and KMS decision, not
// a code change — the key identifier in the ciphertext is the groundwork for
// it.

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "crypto";

const ALGO = "aes-256-gcm";

function parseKey(raw: string | undefined, varName: string): Buffer | null {
  if (!raw) return null;
  const hex = raw.trim();
  if (hex.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(
      `SECURITY: ${varName} must be a 64-character hex string (32 bytes). ` +
        "Generate with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"",
    );
  }
  return Buffer.from(hex, "hex");
}

function getKey(): Buffer {
  const key = parseKey(process.env.WB_ENCRYPTION_KEY, "WB_ENCRYPTION_KEY");
  if (!key) {
    throw new Error(
      "SECURITY: WB_ENCRYPTION_KEY must be set to a 64-character hex string (32 bytes). " +
        "Generate with: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"",
    );
  }
  return key;
}

function getPreviousKey(): Buffer | null {
  return parseKey(
    process.env.WB_ENCRYPTION_KEY_PREVIOUS,
    "WB_ENCRYPTION_KEY_PREVIOUS",
  );
}

/**
 * Key for pseudonymisation (IP addresses, duplicate detection).
 *
 * Prefers `WB_PSEUDONYM_KEY`. If it is missing, it is derived from
 * `WB_ENCRYPTION_KEY` — with its own domain, so that it is not the same key.
 * There is deliberately NO silent fallback to an unsalted hash: without any
 * key the function throws.
 */
function getPseudonymKey(): Buffer {
  const explicit = parseKey(process.env.WB_PSEUDONYM_KEY, "WB_PSEUDONYM_KEY");
  if (explicit) return explicit;
  return createHmac("sha256", getKey()).update("wb-pseudonym-v1").digest();
}

export function wbKeyId(): string {
  return process.env.WB_ENCRYPTION_KEY_ID?.trim() || "default";
}

/**
 * Start-up check (S07-19.5). Call it before the reporting portal accepts
 * requests. Throws with a message that says what is missing — instead of
 * acknowledging every single report with a 500.
 */
export function assertWbCryptoConfigured(): void {
  getKey();
  getPseudonymKey();
  getPreviousKey(); // only validates the format, if set
}

/** True if the reporting module is cryptographically ready for operation. */
export function isWbCryptoConfigured(): boolean {
  try {
    assertWbCryptoConfigured();
    return true;
  } catch {
    return false;
  }
}

/**
 * Encrypt plaintext using AES-256-GCM.
 *
 * @param aad Additional Authenticated Data — the identity of the record the
 *   ciphertext belongs to (e.g. `wb_case_message:<uuid>`). Without it a
 *   ciphertext can be moved freely between rows (S07-19.3). Optional so that
 *   existing callers keep working; new callers set it.
 * @returns `v2:<keyId>:<aadBase64Url>:<base64(iv:tag:ciphertext)>`
 */
export function encrypt(text: string, aad?: string): string {
  const iv = randomBytes(16);
  const cipher = createCipheriv(ALGO, getKey(), iv);
  if (aad) cipher.setAAD(Buffer.from(aad, "utf8"));
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  const tag = cipher.getAuthTag().toString("hex");
  const combined = `${iv.toString("hex")}:${tag}:${encrypted}`;
  const payload = Buffer.from(combined).toString("base64");
  const aadPart = aad ? Buffer.from(aad, "utf8").toString("base64url") : "";
  return `v2:${wbKeyId()}:${aadPart}:${payload}`;
}

function decryptWith(
  key: Buffer,
  ivHex: string,
  tagHex: string,
  ciphertext: string,
  aad: string | undefined,
): string {
  const decipher = createDecipheriv(ALGO, key, Buffer.from(ivHex, "hex"));
  if (aad) decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  let decrypted = decipher.update(ciphertext, "hex", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

/**
 * Decrypt a string produced by encrypt().
 *
 * Understands both formats and tries the previous key if the current one
 * does not fit — that is the rotation path from S07-19.2.
 * If the ciphertext is bound to a different row than the one it is requested
 * for, the function throws instead of silently decrypting.
 */
export function decrypt(encrypted: string, aad?: string): string {
  let payload = encrypted;
  let boundAad = aad;

  if (encrypted.startsWith("v2:")) {
    const parts = encrypted.split(":");
    if (parts.length < 4) {
      throw new Error("Invalid encrypted format");
    }
    const aadB64 = parts[2]!;
    payload = parts.slice(3).join(":");
    if (aadB64) {
      boundAad = Buffer.from(aadB64, "base64url").toString("utf8");
      if (aad && aad !== boundAad) {
        throw new Error(
          "Ciphertext is bound to a different record (AAD mismatch)",
        );
      }
    } else {
      boundAad = undefined;
    }
  } else {
    // Old format: there is no AAD in the ciphertext, so none may be
    // demanded either — otherwise every existing report becomes unreadable.
    boundAad = undefined;
  }

  const combined = Buffer.from(payload, "base64").toString("utf8");
  const [ivHex, tagHex, ciphertext] = combined.split(":");
  if (!ivHex || !tagHex || !ciphertext) {
    throw new Error("Invalid encrypted format");
  }

  try {
    return decryptWith(getKey(), ivHex, tagHex, ciphertext, boundAad);
  } catch (err) {
    const prev = getPreviousKey();
    if (!prev) throw err;
    return decryptWith(prev, ivHex, tagHex, ciphertext, boundAad);
  }
}

/**
 * Pseudonymise an IP address for duplicate detection.
 *
 * S07-02: previously `sha256(ip)` — unsalted and therefore reversible over
 * the whole IPv4 space. Now HMAC-SHA256 under a key that is not in the
 * database, with a tenant discriminator: the same sender remains
 * recognisable as a repeat within one organisation (the business purpose),
 * but cannot be linked across tenants and cannot be traced back to the
 * address.
 *
 * Returns: 64 hex characters — fits unchanged into `wb_report.ip_hash`.
 */
export function hashIp(ip: string, orgId?: string): string {
  return createHmac("sha256", getPseudonymKey())
    .update(`wb-ip|${orgId ?? "global"}|${ip}`)
    .digest("hex");
}

/**
 * Checks whether an IP address belongs to a stored pseudonym — the only
 * legitimate way to resolve such a pseudonym, and only possible with the
 * key.
 */
export function ipMatchesHash(
  ip: string,
  hash: string,
  orgId?: string,
): boolean {
  const expected = Buffer.from(hashIp(ip, orgId), "hex");
  let actual: Buffer;
  try {
    actual = Buffer.from(hash, "hex");
  } catch {
    return false;
  }
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * Generate a 128-character alphanumeric mailbox token.
 *
 * Values ≥ 248 are discarded so that the modulo reduction to 62 characters
 * is not biased.
 */
export function generateMailboxToken(): string {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const limit = Math.floor(256 / chars.length) * chars.length; // 248
  let token = "";
  while (token.length < 128) {
    const bytes = randomBytes(128);
    for (let i = 0; i < bytes.length && token.length < 128; i++) {
      const b = bytes[i]!;
      if (b >= limit) continue;
      token += chars[b % chars.length];
    }
  }
  return token;
}
