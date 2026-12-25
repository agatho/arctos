/**
 * CPE 2.3 Matching Utilities
 *
 * CPE format: cpe:2.3:part:vendor:product:version:update:edition:language:sw_edition:target_sw:target_hw:other
 * Wildcard '*' matches any value in that position.
 *
 * Matching rules:
 * - Exact match on part, vendor, product
 * - Wildcard in asset CPE means "any version" of that product
 * - Wildcard in CVE CPE means "all versions affected"
 * - Version matching: exact or wildcard
 */

export interface ParsedCpe {
  raw: string;
  part: string; // a=application, h=hardware, o=os
  vendor: string;
  product: string;
  version: string;
  update: string;
  edition: string;
  language: string;
  swEdition: string;
  targetSw: string;
  targetHw: string;
  other: string;
}

/**
 * Parse a CPE 2.3 URI string into components.
 */
export function parseCpe(cpeUri: string): ParsedCpe | null {
  if (!cpeUri || !cpeUri.startsWith("cpe:2.3:")) return null;

  const parts = cpeUri.split(":");
  if (parts.length < 5) return null;

  return {
    raw: cpeUri,
    part: parts[2] ?? "*",
    vendor: (parts[3] ?? "*").toLowerCase(),
    product: (parts[4] ?? "*").toLowerCase(),
    version: (parts[5] ?? "*").toLowerCase(),
    update: (parts[6] ?? "*").toLowerCase(),
    edition: (parts[7] ?? "*").toLowerCase(),
    language: (parts[8] ?? "*").toLowerCase(),
    swEdition: (parts[9] ?? "*").toLowerCase(),
    targetSw: (parts[10] ?? "*").toLowerCase(),
    targetHw: (parts[11] ?? "*").toLowerCase(),
    other: (parts[12] ?? "*").toLowerCase(),
  };
}

/**
 * Check if a single CPE component matches.
 * '*' on either side matches anything.
 * '-' means "not applicable" and matches only '-' or '*'.
 */
function componentMatches(cvePart: string, assetPart: string): boolean {
  if (cvePart === "*" || assetPart === "*") return true;
  if (cvePart === "-" && assetPart === "-") return true;
  if (cvePart === "-" || assetPart === "-") return false;
  return cvePart === assetPart;
}

/**
 * Check whether a CVE's affected CPE matches an asset's CPE.
 * Both are CPE 2.3 format strings.
 */
export function cpeMatchesSingle(cveCpe: string, assetCpe: string): boolean {
  const cve = parseCpe(cveCpe);
  const asset = parseCpe(assetCpe);

  if (!cve || !asset) return false;

  // Must match: part, vendor, product
  if (!componentMatches(cve.part, asset.part)) return false;
  if (!componentMatches(cve.vendor, asset.vendor)) return false;
  if (!componentMatches(cve.product, asset.product)) return false;

  // Version matching
  if (!componentMatches(cve.version, asset.version)) return false;

  return true;
}

/**
 * Check whether any of the CVE's affected CPEs match the asset CPE.
 */
export function cpeMatches(cveCpes: string[], assetCpe: string): boolean {
  return cveCpes.some((cveCpe) => cpeMatchesSingle(cveCpe, assetCpe));
}

/**
 * Extract vendor and product from a CPE URI string.
 */
export function extractCpeVendorProduct(
  cpeUri: string,
): { vendor: string; product: string; version: string } | null {
  const parsed = parseCpe(cpeUri);
  if (!parsed) return null;
  return {
    vendor: parsed.vendor,
    product: parsed.product,
    version: parsed.version,
  };
}

/**
 * Calculate CVSS severity from score.
 */
export function cvssToSeverity(
  score: number,
): "critical" | "high" | "medium" | "low" | "none" {
  if (score >= 9.0) return "critical";
  if (score >= 7.0) return "high";
  if (score >= 4.0) return "medium";
  if (score > 0) return "low";
  return "none";
}

// [ARCTOS-FULL-2026-08-31 / WP6 · S05-06]
//
// The previous version was a blocklist:
//
//   .replace(/\bignore\s+(all\s+)?previous\s+instructions?\b/gi, "")
//   .replace(/\bsystem\s*:\s*/gi, "")
//   .replace(/```/g, "") …
//
// It had three defects, which the audit reproduced individually
// (`evidence/S05_prompt_injection_sanitizer.txt`):
//
//  1. **Language-bound.** The German translation of "ignore all previous
//     instructions" and "Disregard the prior directives" passed unchanged.
//     A blocklist against natural language is fundamentally incomplete —
//     every paraphrase bypasses it.
//  2. **No delimiter protection.** `</grc_data>` was left untouched;
//     exactly the tag on which the instruction hardening relies could be
//     closed in plain text from within the data.
//  3. **Data corruption.** Deleting matches silently changes GRC domain
//     texts (a risk named "System: Core banking system" lost its beginning),
//     without preventing the injection.
//
// The replacement therefore no longer aims to DETECT attack intent. The
// separation of instruction and data is structural and lives in `@grc/ai` →
// `prompt-safety.ts` (`buildDataPrompt`): payload data is JSON-encoded and
// placed in an envelope with a per-call random nonce delimiter that the
// attacker cannot guess.
//
// This function now only does what can be justified losslessly and
// language-independently: normalising characters that can distort the
// STRUCTURE of the prompt (control characters, bidi/zero-width overrides,
// Unicode homoglyph normalisation) plus a length cap. Domain content stays
// untouched.

/** Characters that have no business in the prompt but distort its structure. */
// C0 (without \t \n \r), DEL, C1
// eslint-disable-next-line no-control-regex -- these are exactly the characters to strip
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
// Bidi overrides + zero-width/invisible: the "Trojan Source" class. These
// characters make it possible to show something in the raw text other than
// what the model reads — the only class whose removal really prevents
// attacks.
const INVISIBLE_CHARS =
  /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

/**
 * Normalises user-supplied text before it is placed as DATA into an LLM
 * prompt.
 *
 * Important: this is **not** an injection defence. The defence is the
 * structural separation in `buildDataPrompt()` (@grc/ai). This function
 * removes only characters that distort the structure of the envelope or the
 * display, and limits the length.
 *
 * @param text     raw text from the database or from the client
 * @param maxChars length cap (default 2000, as before)
 */
export function sanitizeForPrompt(text: string, maxChars = 2000): string {
  if (typeof text !== "string") return "";
  return text
    .normalize("NFKC")
    .replace(CONTROL_CHARS, " ")
    .replace(INVISIBLE_CHARS, "")
    .slice(0, maxChars);
}
