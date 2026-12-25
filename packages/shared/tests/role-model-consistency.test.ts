// #WP3-S02-14 — the role model has exactly ONE source of truth.
//
// Finding: DB enum `user_role` = 9 values, TypeScript union = 20 values,
// `withAuth(...)` guards = 17 values. 113 guard slots across 79 route files
// were not assignable because their role value was missing from the enum
// (`POST /users/{id}/roles` with `{"role":"ciso"}` → 22P02). Practical
// consequence: least privilege could not be implemented — whoever needed
// ISMS approvals had to be given `admin`, which amplified the effect of
// S02-02 and S02-03.
//
// This test holds the three sides together:
//   1. TS list  ←→ migration 0410 (which creates the DB enum idempotently)
//   2. TS list  ←→ every role that appears in `withAuth(...)` in the route tree
//   3. TS list  ←→ the roles the HinSchG isolation checks for
//
// Drift is thus a test failure instead of a production outage.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import { USER_ROLES, isUserRole } from "../src/types/platform";

const REPO_ROOT = join(__dirname, "../../..");
const MIGRATION = join(
  REPO_ROOT,
  "packages/db/drizzle/0410_user_role_enum_single_source.sql",
);
const API_ROOT = join(REPO_ROOT, "apps/web/src/app/api");

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) walk(p, acc);
    else if (entry === "route.ts") acc.push(p);
  }
  return acc;
}

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

describe("S02-14 — one source of truth for the role model", () => {
  it("the TS list is non-empty, unique and exactly 20 roles", () => {
    expect(new Set(USER_ROLES).size).toBe(USER_ROLES.length);
    expect(USER_ROLES.length).toBe(20);
  });

  it("migration 0410 declares exactly the roles of the TS list", () => {
    const sql = readFileSync(MIGRATION, "utf8");
    const declared = new Set(
      [...sql.matchAll(/ADD VALUE IF NOT EXISTS '([a-z_]+)'/g)].map(
        (m) => m[1],
      ),
    );
    const ts = new Set<string>(USER_ROLES);

    const missingInMigration = [...ts].filter((r) => !declared.has(r));
    const extraInMigration = [...declared].filter(
      (r) => r !== undefined && !ts.has(r),
    );

    expect(missingInMigration).toEqual([]);
    expect(extraInMigration).toEqual([]);
  });

  it("every role used in a withAuth(...) guard exists in the role model", () => {
    const used = new Set<string>();
    for (const file of walk(API_ROOT)) {
      const src = stripComments(readFileSync(file, "utf8"));
      for (const m of src.matchAll(/withAuth\(([^)]*)\)/g)) {
        for (const r of (m[1] ?? "").matchAll(/"([a-z_]+)"/g)) {
          used.add(r[1] ?? "");
        }
      }
    }
    // The audit counted 17 distinct guard roles, 8 of which were not
    // assignable. Every one of them must now resolve.
    const unknown = [...used].filter((r) => !isUserRole(r));
    expect(unknown).toEqual([]);
    expect(used.size).toBeGreaterThanOrEqual(15);
  });

  it("the roles the audit flagged as unassignable are part of the model", () => {
    // S02-14: ciso, esg_manager, compliance_officer, esg_contributor,
    // ombudsperson (S07-22), quality_manager (S06-12), contract_manager,
    // bcm_manager — 113 guard slots that could not be granted.
    for (const role of [
      "ciso",
      "esg_manager",
      "compliance_officer",
      "esg_contributor",
      "ombudsperson",
      "quality_manager",
      "contract_manager",
      "bcm_manager",
    ]) {
      expect(isUserRole(role)).toBe(true);
    }
  });

  it("the HinSchG isolation roles are part of the model", () => {
    expect(isUserRole("whistleblowing_officer")).toBe(true);
    expect(isUserRole("ombudsperson")).toBe(true);
  });

  it("rejects values outside the model", () => {
    expect(isUserRole("superadmin")).toBe(false);
    expect(isUserRole("")).toBe(false);
    expect(isUserRole(undefined)).toBe(false);
  });
});
