// [OP-506] Ad-hoc API error texts get stable codes, and every code a route
// or the classifier can send has a sentence in both catalogues.
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import deCommon from "../../../messages/de/common.json";
import enCommon from "../../../messages/en/common.json";
import {
  classifyLegacyError,
  LEGACY_ERROR_CODES,
  normaliseErrorResponse,
} from "@/lib/api-errors";
import { apiError } from "@/lib/route-responses";

const SRC = join(__dirname, "..", "..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "__tests__" || name === "node_modules") continue;
      walk(p, out);
    } else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("classifyLegacyError", () => {
  it.each([
    ["Invalid JSON", "json_invalid"],
    ["Invalid JSON body", "json_invalid"],
    [
      "Invalid transition from 'draft' to 'closed'. Allowed: in_review",
      "invalid_transition",
    ],
    ["Cannot transition from 'open' to 'done'", "invalid_transition"],
    ["Invalid status transition", "invalid_transition"],
    ["Module in preview mode — read-only access", "module_read_only"],
    ["Upload rejected: malware detected", "upload_malware"],
    ["File too large (max 50MB)", "file_too_large"],
    ["No file provided", "file_missing"],
    ["Invalid or expired token", "link_invalid"],
    ["This link is invalid, expired or already used", "link_invalid"],
    ["Concurrent sign-off detected — chain head moved", "concurrent_change"],
    ["Link already exists", "already_exists"],
    ["The questionnaire has already been accepted", "already_processed"],
    ["Template is already archived", "already_processed"],
    ["Review is read-only", "record_locked"],
    ["Owner not found in this organization", "related_not_in_org"],
    ["periodEnd must not be before periodStart", "date_range_invalid"],
    ["The deadline must lie in the future", "date_range_invalid"],
    ["Not implemented", "not_implemented"],
    ["Validation failed", "request_invalid"],
    ["Invalid query", "request_invalid"],
    ["Invalid year", "request_invalid"],
    ["id required", "field_required"],
    ["scenarioId is required", "field_required"],
  ])("%s -> %s", (text, code) => {
    expect(classifyLegacyError(text)).toBe(code);
  });

  it("leaves texts it does not know without a code", () => {
    expect(classifyLegacyError("Risk not found")).toBeNull();
    expect(classifyLegacyError("Budget is locked for 2027")).not.toBe(
      "request_invalid",
    );
    expect(classifyLegacyError("Something odd happened")).toBeNull();
  });
});

describe("normaliseErrorResponse with a legacy text", () => {
  it("adds the derived detail code and keeps error, status and code", async () => {
    const res = await normaliseErrorResponse(
      Response.json(
        { error: "Invalid transition from 'a' to 'b'", code: "own_code" },
        { status: 409 },
      ),
      { requestId: "r1" },
    );
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body).toMatchObject({
      error: "Invalid transition from 'a' to 'b'",
      code: "own_code",
      detailCode: "invalid_transition",
    });
  });

  it("never replaces a route's own detail code", async () => {
    const res = await normaliseErrorResponse(
      apiError(409, "already_accepted", "Invalid JSON"),
      { requestId: "r1" },
    );
    expect((await res.json()).detailCode).toBe("already_accepted");
  });
});

describe("apiError", () => {
  it("keeps the error text and extra members and adds the code", async () => {
    const res = apiError(409, "invalid_transition", "Cannot go", {
      params: { from: "a" },
      extra: { code: "invalid_transition", allowed: ["b"] },
    });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      code: "invalid_transition",
      allowed: ["b"],
      error: "Cannot go",
      detailCode: "invalid_transition",
      detailParams: { from: "a" },
    });
  });
});

describe("detail codes are in both catalogues", () => {
  const de = deCommon.apiErrors.details as Record<string, string>;
  const en = enCommon.apiErrors.details as Record<string, string>;

  /** `detailCode: "x"` literals and `apiError(<status>, "x", ...)` calls. */
  function codesInSource(): Map<string, string> {
    const found = new Map<string, string>();
    const patterns = [
      /detailCode:\s*"([a-z0-9_]+)"/g,
      /\bapiError\(\s*\d{3},\s*"([a-z0-9_]+)"/g,
    ];
    for (const file of walk(SRC)) {
      const text = readFileSync(file, "utf8");
      for (const re of patterns) {
        for (const m of text.matchAll(re)) {
          if (m[1] && !found.has(m[1])) found.set(m[1], relative(SRC, file));
        }
      }
    }
    return found;
  }

  it("every code a route sends has a German and an English sentence", () => {
    const missing: string[] = [];
    for (const [code, file] of codesInSource()) {
      if (!de[code] || !en[code]) missing.push(`${code} (${file})`);
    }
    expect(missing).toEqual([]);
  });

  it("every code of the classifier has a German and an English sentence", () => {
    const missing = LEGACY_ERROR_CODES.filter((c) => !de[c] || !en[c]);
    expect(missing).toEqual([]);
  });

  it("the two catalogues carry the same codes", () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(de).sort());
  });
});
