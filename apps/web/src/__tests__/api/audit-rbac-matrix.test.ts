// Audit Overhaul: RBAC matrix for new audit-mgmt endpoints.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(
  __dirname,
  "..",
  "..",
  "app",
  "api",
  "v1",
  "audit-mgmt",
  "audits",
);

interface RouteSpec {
  path: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  expectedRoles: string[];
}

const MATRIX: RouteSpec[] = [
  {
    path: "[id]/transitions/blockers/route.ts",
    method: "GET",
    expectedRoles: [],
  },
  { path: "[id]/sign-off/route.ts", method: "GET", expectedRoles: [] },
  // #WP3-S02-06 (High): was `expectedRoles: []` — the hash-chain-anchored
  // sign-off ran with `withAuth()` without roles, and `signerRole` was
  // taken from the client unchecked. A `viewer` could thereby create an
  // immutable row that claims a management approval.
  {
    path: "[id]/sign-off/route.ts",
    method: "POST",
    expectedRoles: [
      "admin",
      "auditor",
      "external_auditor",
      "compliance_officer",
      "quality_manager",
      "process_owner",
      "control_owner",
      "risk_manager",
      "ciso",
      "department_head",
    ],
  },
  { path: "[id]/racm/route.ts", method: "GET", expectedRoles: [] },
  { path: "[id]/scope-aggregation/route.ts", method: "GET", expectedRoles: [] },
  {
    path: "[id]/audit-pack/route.ts",
    method: "POST",
    expectedRoles: [
      "admin",
      "auditor",
      "compliance_officer",
      "quality_manager",
    ],
  },
  {
    path: "[id]/ai/generate-checklist/route.ts",
    method: "POST",
    expectedRoles: ["admin", "auditor", "compliance_officer"],
  },
  {
    path: "[id]/ai/suggest-findings/route.ts",
    method: "POST",
    expectedRoles: ["admin", "auditor", "compliance_officer"],
  },
  // [OP-498] Framework import and manual checklist items: audit staff only.
  {
    path: "[id]/checklists/import/route.ts",
    method: "GET",
    expectedRoles: ["admin", "auditor"],
  },
  {
    path: "[id]/checklists/import/route.ts",
    method: "POST",
    expectedRoles: ["admin", "auditor"],
  },
  {
    path: "[id]/checklists/[checklistId]/items/route.ts",
    method: "POST",
    expectedRoles: ["admin", "auditor"],
  },
];

function extractRoles(src: string, method: string): string[] | null {
  const re = new RegExp(
    // [E2E-TRIAGE-2026-09-02] Also match the wrapped export form
    // `export const GET = withErrorHandler(async function GET(` — the route
    // handlers adopted `withErrorHandler` so `withAuth` can bind the org-pinned
    // connection at all (see api.ts:184). The RBAC assertion below is unchanged;
    // only the shape of the declaration this extractor has to recognise is.
    `export\\s+(?:async\\s+function|const)\\s+${method}\\s*(?:=\\s*withErrorHandler\\s*\\(\\s*async\\s+function\\s+${method}\\s*)?\\(([\\s\\S]*?)withAuth\\s*\\(([^)]*)\\)`,
    "m",
  );
  const m = src.match(re);
  if (!m) return null;
  const args = m[2].trim();
  if (!args) return [];
  return args
    .split(",")
    .map((s) => s.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
}

describe("Audit-Mgmt endpoint RBAC matrix", () => {
  for (const spec of MATRIX) {
    it(`${spec.method} ${spec.path}: roles = [${spec.expectedRoles.join(",") || "any-authenticated"}]`, () => {
      const src = readFileSync(join(ROOT, spec.path), "utf8");
      const roles = extractRoles(src, spec.method);
      expect(
        roles,
        `withAuth call for ${spec.method} not found`,
      ).not.toBeNull();
      expect(new Set(roles!), `${spec.method} ${spec.path}`).toEqual(
        new Set(spec.expectedRoles),
      );
    });
  }
});
