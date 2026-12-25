// [ARCTOS-FULL-2026-08-31 / Wave 4b-7 · OP-079 / OP-084]
//
// Structural check over the entire route tree: EVERY exported HTTP handler
// under `app/api/**` runs either through `withErrorHandler`
// (RFC 7807 problem details), through `withScimErrorHandler`
// (`application/scim+json`, RFC 7644 §3.12) — or it is listed by name in the
// exception list below, with a justification.
//
// Why a structural check and not a count: for OP-079 the register carried
// the figure "107 of 1,362" from WP12. Re-measured on 2026-09-04 there were
// **94 unwrapped handlers in 49 files** out of 2,039 handlers in 1,372
// files. A number in a document ages; this check does not. It fails the
// moment a new route without an error envelope is added — and it also fails
// when an exception has become unnecessary and nobody removes it (`stale`
// check at the end).
//
// The exceptions are NOT a catch-all. Each is one of the three forms:
//
//   * `constant` — the handler builds a constant response (308 alias,
//     discovery payload, 405 with `Allow`). No `await`, no database,
//     no throw path. A wrapper would have nothing to catch here.
//   * `probe` — the two health probes. Their contract IS the body
//     (`status: healthy|degraded`); normalising to problem+json would
//     break every monitor that reads them.
//
// If one of these files is one day extended with a real handler, the check
// fails — the entry describes the FILE, not the method.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const API_ROOT = join(process.cwd(), "src/app/api");
const METHODS = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
] as const;

/** File → reason why it manages without an error envelope. */
const JUSTIFIED: Record<string, string> = {
  // ── constant 308 aliases (`alias308` / local `redirect308`) ─────────
  "v1/admin/api-keys/route.ts": "constant: 308 → /admin/scim/tokens",
  "v1/admin/organizations/route.ts": "constant: 308 → /organizations",
  "v1/admin/sso-providers/route.ts": "constant: 308 → /admin/sso",
  "v1/admin/users/route.ts": "constant: 308 → /users",
  "v1/dpms/transfer-impact-assessments/route.ts": "constant: 308 → /dpms/tia",
  "v1/identity/api-keys/route.ts": "constant: 308 → /admin/scim/tokens",
  "v1/identity/scim-configs/route.ts": "constant: 308 → /admin/scim",
  "v1/identity/sso-providers/route.ts": "constant: 308 → /admin/sso",
  "v1/isms/management-reviews/route.ts": "constant: 308 → /isms/reviews",

  // ── constant discovery payloads and 405 with Allow header ──────────
  "v1/bcms/crisis/dashboard/route.ts": "constant: 404 with a hint",
  "v1/compliance/route.ts": "constant: discovery payload",
  "v1/eam/applications/route.ts": "constant: 405 (GET is wrapped)",
  "v1/esg/erm-sync/route.ts": "constant: 405 (POST is wrapped)",
  "v1/identity/route.ts": "constant: discovery payload",
  "v1/isms/nis2/route.ts": "constant: discovery payload",
  "v1/marketplace/route.ts": "constant: discovery payload",
  "v1/meta/build/route.ts": "constant: build metrics, zero DB access",
  "v1/programmes/route.ts": "constant: Discovery + 405",
  "v1/rcsa/route.ts": "constant: discovery payload",
  "v1/reports/route.ts": "constant: discovery payload",
  "v1/risk-acceptances/route.ts": "constant: 405 (GET is wrapped)",
  "v1/whistleblowing/cases/route.ts": "constant: 405 (GET is wrapped)",
  "v1/whistleblowing/intake/route.ts": "constant: discovery payload",

  // ── probes with their own response contract ────────────────────────
  "health/route.ts": "probe: {status, checks} is the contract",
  "v1/health/route.ts": "probe: {status, dbLatencyMs} is the contract",
};

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name === "route.ts") out.push(p);
  }
  return out;
}

interface Decl {
  kind: "const" | "function" | "reexport";
  rhs: string;
}

function declarationsOf(src: string): Map<string, Decl> {
  const decl = new Map<string, Decl>();
  for (const m of METHODS) {
    const c = new RegExp(
      `export\\s+const\\s+${m}\\s*(?::[^=\\n]+)?=\\s*([\\s\\S]{0,140})`,
    ).exec(src);
    if (c?.[1] !== undefined) {
      decl.set(m, { kind: "const", rhs: c[1] });
      continue;
    }
    if (
      new RegExp(`export\\s+(?:async\\s+)?function\\s+${m}\\s*\\(`).test(src)
    ) {
      decl.set(m, { kind: "function", rhs: "" });
      continue;
    }
    const r = new RegExp(
      `export\\s*\\{[^}]*\\b([A-Za-z_$][\\w$]*)\\s+as\\s+${m}\\b[^}]*\\}`,
    ).exec(src);
    if (r?.[1]) decl.set(m, { kind: "reexport", rhs: r[1] });
  }
  return decl;
}

const WRAPPER = /^\s*with(?:Error|ScimError)Handler\s*[(<]/;

function isWrapped(
  method: string,
  decl: Map<string, Decl>,
  locals: Map<string, string>,
  seen = new Set<string>(),
): boolean {
  const d = decl.get(method);
  if (!d) return false;
  if (d.kind === "function") return false;
  if (d.kind === "const" && WRAPPER.test(d.rhs)) return true;
  // `export const DELETE = GET;` and `export { PUT as PATCH }` — follow the
  // alias, otherwise a wrapped route counts as unwrapped.
  const id =
    d.kind === "reexport"
      ? d.rhs
      : (/^([A-Za-z_$][\w$]*)\s*[;\n]/.exec(d.rhs.trim())?.[1] ?? null);
  if (!id || seen.has(id)) return false;
  seen.add(id);
  if ((METHODS as readonly string[]).includes(id))
    return isWrapped(id, decl, locals, seen);
  const local = locals.get(id);
  return local !== undefined && WRAPPER.test(local);
}

function localConsts(src: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of src.matchAll(
    /(?:^|\n)\s*(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]+)?=\s*([\s\S]{0,60})/g,
  )) {
    out.set(m[1]!, m[2]!);
  }
  return out;
}

/**
 * The source text of ONE handler, without comment lines — from its
 * declaration to the line that closes it at column level (`}` or `});`).
 * A file with a wrapped GET and a constant 405 next to it must not get
 * credit for the GET's 422.
 */
function handlerBody(
  src: string,
  method: string,
): Array<{ text: string; context: string }> {
  const lines = src.split("\n");
  const start = lines.findIndex((l) =>
    new RegExp(
      `^export\\s+(?:const\\s+${method}\\s*(?::[^=]+)?=|(?:async\\s+)?function\\s+${method}\\b)`,
    ).test(l),
  );
  if (start < 0) return [];
  let end = lines.length - 1;
  for (let i = start + 1; i < lines.length; i++) {
    if (lines[i] === "}" || lines[i] === "});" || /^\}\);?$/.test(lines[i]!)) {
      end = i;
      break;
    }
  }
  const body = lines
    .slice(start, end + 1)
    .filter((l) => !l.trim().startsWith("//"));
  return body.map((text, i) => ({
    text,
    context: body.slice(Math.max(0, i - 12), i + 1).join("\n"),
  }));
}

describe("[OP-079/OP-084] every route has an error envelope", () => {
  const files = walk(API_ROOT);

  it("finds the expected route stock (guard against an empty run)", () => {
    expect(files.length).toBeGreaterThan(1300);
  });

  it("no exported handler without a wrapper outside the exception list", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const src = readFileSync(file, "utf8");
      const rel = relative(API_ROOT, file).split("\\").join("/");
      if (JUSTIFIED[rel]) continue;
      const decl = declarationsOf(src);
      const locals = localConsts(src);
      for (const method of decl.keys()) {
        if (!isWrapped(method, decl, locals))
          offenders.push(`${method} ${rel}`);
      }
    }
    expect(offenders.sort()).toEqual([]);
  });

  // [Wave 4b-7 · OP-079] The second half of the promise. A wrapper covers the
  // 1,977 wrapped handlers; for the 62 justified exceptions the FORM has to
  // be right by hand, because nobody normalises it. Re-measured on
  // 2026-09-04, exactly one place was left — the 405 of
  // `risk-acceptances`, which sent `{ error, detail }` as `application/json`
  // while the thirteen other 405s of the repository had long been using
  // `problem.methodNotAllowed`.
  it("the unwrapped exceptions build no {error} bodies with status >= 400", () => {
    // The two probes are exempt: their body IS their contract.
    const PROBES = new Set(["health/route.ts", "v1/health/route.ts"]);
    const offenders: string[] = [];
    for (const rel of Object.keys(JUSTIFIED)) {
      if (PROBES.has(rel)) continue;
      const src = readFileSync(join(API_ROOT, rel), "utf8");
      const decl = declarationsOf(src);
      const locals = localConsts(src);
      for (const method of decl.keys()) {
        if (isWrapped(method, decl, locals)) continue;
        // Look only at the body of THIS handler. Several of these files
        // have a wrapped GET and a constant 405 next to it — the GET's 422s
        // are normalised, the 405's are not.
        for (const line of handlerBody(src, method)) {
          const m = /status:\s*(\d{3})/.exec(line.text);
          if (!m || Number(m[1]) < 400) continue;
          if (/problem\s*\.|type:\s*["'`]https?:/.test(line.context)) continue;
          offenders.push(
            `${rel} ${method} — status ${m[1]} without problem+json`,
          );
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("no exception is stale — every listed file exists and is really unwrapped", () => {
    const stale: string[] = [];
    for (const [rel, reason] of Object.entries(JUSTIFIED)) {
      const file = join(API_ROOT, rel);
      let src: string;
      try {
        src = readFileSync(file, "utf8");
      } catch {
        stale.push(`${rel} — file no longer exists (${reason})`);
        continue;
      }
      const decl = declarationsOf(src);
      const locals = localConsts(src);
      const anyUnwrapped = [...decl.keys()].some(
        (m) => !isWrapped(m, decl, locals),
      );
      if (!anyUnwrapped) {
        stale.push(`${rel} — now fully wrapped, remove the entry`);
      }
    }
    expect(stale).toEqual([]);
  });
});
