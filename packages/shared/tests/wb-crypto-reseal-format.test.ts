// [ARCTOS-FULL-2026-08-31 · Wave 5c · OP-128]
//
// `scripts/reseal-wb-secrets.mjs` re-encrypts the whistleblower ciphertexts
// under a new `WB_ENCRYPTION_KEY`. It cannot import
// `packages/shared/src/wb-crypto.ts` (an .mjs does not read TypeScript
// source), so the envelope format exists twice: there as
// `scripts/lib/wb-envelope.mjs`, here as `encrypt()`/`decrypt()`.
//
// Two versions of the same format in two places are exactly where a re-seal
// script silently produces garbage: it decrypts correctly with the old key,
// writes something with the new one that the application can no longer
// read — and the plaintext is gone.
//
// This suite encrypts with one side and decrypts with the other, in both
// directions, with and without AAD binding, in the legacy and the v2 format.
// If one side moves, it fails.
//
// Against the state before this wave it fails on import — neither the
// module nor the script existed.

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createCipheriv, randomBytes } from "node:crypto";

const OLD_KEY = "0".repeat(63) + "1";
const NEW_KEY = "0".repeat(63) + "2";

interface WbEnvelope {
  ivHex: string;
  tagHex: string;
  ciphertext: string;
  aad?: string;
  keyId: string | null;
  legacy: boolean;
}

interface EnvelopeModule {
  parseWbEnvelope(value: unknown): WbEnvelope | null;
  decryptWbEnvelope(key: Buffer, env: WbEnvelope): string;
  tryDecryptWbEnvelope(key: Buffer, env: WbEnvelope): string | null;
  encryptWbEnvelope(
    key: Buffer,
    keyId: string,
    plaintext: string,
    aad?: string,
  ): string;
  WB_IV_BYTES: number;
}

/**
 * Load the script module via a computed path: this package's TypeScript
 * compiler does not know `scripts/` (`include: ["src", "tests"]`), and a
 * static import of an .mjs outside the project would be TS2307. The path is
 * the only coupling — if it leads nowhere, the first test fails with
 * ERR_MODULE_NOT_FOUND instead of silently skipping.
 */
async function loadEnvelopeModule(): Promise<EnvelopeModule> {
  const href = new URL("../../../scripts/lib/wb-envelope.mjs", import.meta.url)
    .href;
  return (await import(/* @vite-ignore */ href)) as EnvelopeModule;
}

/** A ciphertext in the LEGACY FORMAT, as wb-crypto.ts wrote it before `v2:`. */
function legacyCiphertext(keyHex: string, plaintext: string): string {
  const iv = randomBytes(16);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(keyHex, "hex"), iv);
  let ct = cipher.update(plaintext, "utf8", "hex");
  ct += cipher.final("hex");
  const tag = cipher.getAuthTag().toString("hex");
  return Buffer.from(`${iv.toString("hex")}:${tag}:${ct}`).toString("base64");
}

let saved: Record<string, string | undefined> = {};
const MANAGED = [
  "WB_ENCRYPTION_KEY",
  "WB_ENCRYPTION_KEY_PREVIOUS",
  "WB_ENCRYPTION_KEY_ID",
  "WB_PSEUDONYM_KEY",
];

beforeEach(() => {
  saved = Object.fromEntries(MANAGED.map((k) => [k, process.env[k]]));
});

afterEach(() => {
  for (const key of MANAGED) {
    const value = saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("re-seal format: the application writes, the script reads", () => {
  it("reads a ciphertext without AAD", async () => {
    const env = await loadEnvelopeModule();
    process.env.WB_ENCRYPTION_KEY = OLD_KEY;
    const { encrypt } = await import("../src/wb-crypto");

    const sealed = encrypt("Meldung ohne Bindung");
    const parsed = env.parseWbEnvelope(sealed);
    expect(parsed, "envelope not readable").not.toBeNull();
    if (!parsed) return;
    expect(parsed.legacy).toBe(false);
    expect(parsed.keyId).toBe("default");
    expect(parsed.aad).toBeUndefined();
    expect(env.decryptWbEnvelope(Buffer.from(OLD_KEY, "hex"), parsed)).toBe(
      "Meldung ohne Bindung",
    );
  });

  it("reads a ciphertext WITH AAD and keeps the binding", async () => {
    const env = await loadEnvelopeModule();
    process.env.WB_ENCRYPTION_KEY = OLD_KEY;
    const { encrypt } = await import("../src/wb-crypto");

    const aad = "wb_case_message:11111111-2222-3333-4444-555555555555";
    const parsed = env.parseWbEnvelope(encrypt("Nachricht", aad));
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    expect(parsed.aad).toBe(aad);
    expect(env.decryptWbEnvelope(Buffer.from(OLD_KEY, "hex"), parsed)).toBe(
      "Nachricht",
    );
  });

  it("reads the legacy format without a prefix", async () => {
    const env = await loadEnvelopeModule();
    const parsed = env.parseWbEnvelope(legacyCiphertext(OLD_KEY, "Bestand"));
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    expect(parsed.legacy).toBe(true);
    expect(parsed.keyId).toBeNull();
    expect(env.decryptWbEnvelope(Buffer.from(OLD_KEY, "hex"), parsed)).toBe(
      "Bestand",
    );
  });

  it("returns null for a wrong key instead of throwing", async () => {
    // The script's idempotency rests on this answer: "does the NEW key
    // open the row?" must be answerable without a failed attempt aborting
    // the run.
    const env = await loadEnvelopeModule();
    process.env.WB_ENCRYPTION_KEY = OLD_KEY;
    const { encrypt } = await import("../src/wb-crypto");

    const parsed = env.parseWbEnvelope(encrypt("geheim"));
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    expect(env.tryDecryptWbEnvelope(Buffer.from(NEW_KEY, "hex"), parsed)).toBe(
      null,
    );
    expect(env.tryDecryptWbEnvelope(Buffer.from(OLD_KEY, "hex"), parsed)).toBe(
      "geheim",
    );
  });

  it("detects values that are not a ciphertext at all", async () => {
    const env = await loadEnvelopeModule();
    for (const value of ["", "Klartext ohne alles", "v2:default", 42, null]) {
      expect(env.parseWbEnvelope(value), String(value)).toBeNull();
    }
  });
});

describe("re-seal format: the script writes, the application reads", () => {
  it("writes an envelope that decrypt() opens", async () => {
    const env = await loadEnvelopeModule();
    const sealed = env.encryptWbEnvelope(
      Buffer.from(NEW_KEY, "hex"),
      "default",
      "Umgeschlüsselt",
    );

    process.env.WB_ENCRYPTION_KEY = NEW_KEY;
    delete process.env.WB_ENCRYPTION_KEY_PREVIOUS;
    const { decrypt } = await import("../src/wb-crypto");
    expect(decrypt(sealed)).toBe("Umgeschlüsselt");
  });

  it("preserves the AAD binding from S07-19.3", async () => {
    const env = await loadEnvelopeModule();
    const aad = "wb_case_message:99999999-8888-7777-6666-555555555555";
    const sealed = env.encryptWbEnvelope(
      Buffer.from(NEW_KEY, "hex"),
      "rot-2026",
      "Gebundene Nachricht",
      aad,
    );

    process.env.WB_ENCRYPTION_KEY = NEW_KEY;
    const { decrypt } = await import("../src/wb-crypto");
    expect(decrypt(sealed, aad)).toBe("Gebundene Nachricht");
    // Bound to a different row: must throw, not open silently.
    expect(() => decrypt(sealed, "wb_case_message:andere")).toThrow(
      /different record/,
    );
  });

  it("carries the key id that WB_ENCRYPTION_KEY_ID sets", async () => {
    const env = await loadEnvelopeModule();
    const sealed = env.encryptWbEnvelope(
      Buffer.from(NEW_KEY, "hex"),
      "rot-2026",
      "x",
    );
    expect(sealed.startsWith("v2:rot-2026:")).toBe(true);
  });
});

// The lock in `scripts/reseal-wb-secrets.mjs` claims two things: that a
// change of WB_ENCRYPTION_KEY drags the IP pseudonyms along with it, and
// that the printed command yields the value that prevents this. Both are
// recalculated here — a lock with advice that is wrong is worse than none.
describe("pseudonym key lock of the re-seal script (OP-128)", () => {
  it("breaks the IP pseudonyms when WB_PSEUDONYM_KEY is not set", async () => {
    const wb = await import("../src/wb-crypto");
    delete process.env.WB_PSEUDONYM_KEY;

    process.env.WB_ENCRYPTION_KEY = OLD_KEY;
    const before = wb.hashIp("203.0.113.7", "org-1");

    process.env.WB_ENCRYPTION_KEY = NEW_KEY;
    const after = wb.hashIp("203.0.113.7", "org-1");

    expect(after).not.toBe(before);
    expect(wb.ipMatchesHash("203.0.113.7", before, "org-1")).toBe(false);
  });

  it("keeps them when WB_PSEUDONYM_KEY is set to the derived value", async () => {
    const { createHmac } = await import("node:crypto");
    const wb = await import("../src/wb-crypto");

    delete process.env.WB_PSEUDONYM_KEY;
    process.env.WB_ENCRYPTION_KEY = OLD_KEY;
    const before = wb.hashIp("203.0.113.7", "org-1");

    // Exactly the expression the script prints in its error message.
    const derived = createHmac("sha256", Buffer.from(OLD_KEY, "hex"))
      .update("wb-pseudonym-v1")
      .digest("hex");

    process.env.WB_ENCRYPTION_KEY = NEW_KEY;
    process.env.WB_PSEUDONYM_KEY = derived;
    expect(wb.hashIp("203.0.113.7", "org-1")).toBe(before);
    expect(wb.ipMatchesHash("203.0.113.7", before, "org-1")).toBe(true);
    delete process.env.WB_PSEUDONYM_KEY;
  });
});

describe("re-seal: the whole procedure", () => {
  it("turns an existing ciphertext into one that is readable without PREVIOUS", async () => {
    const env = await loadEnvelopeModule();

    // 1. Existing data: written under the OLD key, with binding.
    process.env.WB_ENCRYPTION_KEY = OLD_KEY;
    const wb = await import("../src/wb-crypto");
    const aad = "wb_case_message:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const before = wb.encrypt("Vertrauliche Meldung", aad);

    // 2. Re-seal, exactly as the script does it.
    const parsed = env.parseWbEnvelope(before);
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    expect(
      env.tryDecryptWbEnvelope(Buffer.from(NEW_KEY, "hex"), parsed),
      "before the re-seal the new key must not fit",
    ).toBe(null);
    const plaintext = env.tryDecryptWbEnvelope(
      Buffer.from(OLD_KEY, "hex"),
      parsed,
    );
    expect(plaintext).toBe("Vertrauliche Meldung");
    const after = env.encryptWbEnvelope(
      Buffer.from(NEW_KEY, "hex"),
      "default",
      plaintext ?? "",
      parsed.aad,
    );

    // 3. Afterwards the old key is dispensable — that is exactly the
    //    purpose: WB_ENCRYPTION_KEY_PREVIOUS may leave the environment.
    process.env.WB_ENCRYPTION_KEY = NEW_KEY;
    delete process.env.WB_ENCRYPTION_KEY_PREVIOUS;
    expect(wb.decrypt(after, aad)).toBe("Vertrauliche Meldung");

    // 4. And a second run writes nothing more (idempotency).
    const second = env.parseWbEnvelope(after);
    expect(second).not.toBeNull();
    if (!second) return;
    expect(env.tryDecryptWbEnvelope(Buffer.from(NEW_KEY, "hex"), second)).toBe(
      "Vertrauliche Meldung",
    );
  });

  it("lifts a legacy-format ciphertext to v2 without a binding", async () => {
    const env = await loadEnvelopeModule();
    const legacy = legacyCiphertext(OLD_KEY, "Alte Meldung");

    const parsed = env.parseWbEnvelope(legacy);
    expect(parsed).not.toBeNull();
    if (!parsed) return;
    const plaintext = env.tryDecryptWbEnvelope(
      Buffer.from(OLD_KEY, "hex"),
      parsed,
    );
    const after = env.encryptWbEnvelope(
      Buffer.from(NEW_KEY, "hex"),
      "default",
      plaintext ?? "",
      parsed.aad,
    );

    process.env.WB_ENCRYPTION_KEY = NEW_KEY;
    delete process.env.WB_ENCRYPTION_KEY_PREVIOUS;
    const { decrypt } = await import("../src/wb-crypto");
    // Written without binding, so also readable without requiring one.
    expect(decrypt(after)).toBe("Alte Meldung");
  });
});
