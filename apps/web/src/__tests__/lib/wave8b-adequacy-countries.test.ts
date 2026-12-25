/**
 * [ARCTOS-FULL-2026-08-31 / Wave 8b · OP-201]
 *
 * Wave 6a found and removed the second copy of `ADEQUACY_COUNTRIES`
 * (shadowed, never reached, and also wrong with the non-ISO code "UK"). The
 * comment at that location
 * (`packages/shared/src/types/eam-advanced.ts`) named a THIRD copy
 * and explicitly left it untouched: inline in
 * `apps/web/src/app/api/v1/tprm/sub-processors/route.ts`.
 *
 * Re-measured on 2026-09-09 against `66de0a95`:
 *
 *   shared (15): AD AR CA CH FO GB GG IL IM JE JP KR NZ US UY
 *   route  (14): AD AR CA CH FO GB GG IL IM JE JP KR NZ    UY
 *   Difference: US
 *
 * The CORRECT list is the one in `packages/shared`. It matches exactly
 * the Commission's adequacy decisions under Art. 45 GDPR that are in
 * force — Andorra, Argentina, Canada (commercial sector),
 * Faroe Islands, Guernsey, Isle of Man, Israel, Japan, Jersey, New Zealand,
 * Republic of Korea, Switzerland, United Kingdom, Uruguay and the USA
 * (EU-US Data Privacy Framework, 10.07.2023). The list in the route is
 * the same MINUS the USA, i.e. the state before July 2023.
 *
 * The consequence is not cosmetic: `route.ts` writes `isEuAdequate` and
 * `requiresTia` into `vendor_sub_processor` from this list. A
 * sub-processor with `hostingCountry = "US"` gets
 * `isAdequateCountry: false` and `requiresTia: true` there — while
 * `assessTransferRisk("US")` from the same repository answers
 * "hasAdequacy: true". THE SAME facts, TWO answers, depending on which path
 * the user takes.
 *
 * FIXED on 2026-09-09 (Wave 8c). The route no longer carries its own lists;
 * it imports `ADEQUACY_COUNTRIES` and `EU_EEA_COUNTRIES` from
 * `@grc/shared` — the same place from which it already takes its schema
 * anyway. For this, `EU_EEA_COUNTRIES` moved next to the adequacy list in
 * `dpms-tia.ts`: both answer the same question and have to be
 * maintained together.
 *
 * This test previously pinned the UNFIXED state (two
 * declarations, difference exactly {US}). It now guards the opposite:
 * exactly ONE declaration in the whole repository, complete per Art. 45
 * GDPR. It thus fails as soon as someone creates a copy again — and
 * measured, it also fails against `66de0a95`, where there were two.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";

const REPO = path.join(__dirname, "../../../../..");

/** The adequacy decisions under Art. 45 GDPR that are in force. */
const ADEQUACY_ART_45 = [
  "AD", // Andorra
  "AR", // Argentina
  "CA", // Canada (commercial sector)
  "CH", // Switzerland
  "FO", // Faroe Islands
  "GB", // United Kingdom
  "GG", // Guernsey
  "IL", // Israel
  "IM", // Isle of Man
  "JE", // Jersey
  "JP", // Japan (private sector)
  "KR", // Republic of Korea
  "NZ", // New Zealand
  "US", // USA (EU-US Data Privacy Framework, 10.07.2023)
  "UY", // Uruguay
];

const CANONICAL = "packages/shared/src/state-machines/dpms-tia.ts";
const TPRM_ROUTE = "apps/web/src/app/api/v1/tprm/sub-processors/route.ts";

const SEARCH_ROOTS = [
  "apps/web/src",
  "apps/worker/src",
  "packages/shared/src",
  "packages/db/src",
  "packages/auth/src",
  "packages/ai/src",
];

function sourceFiles(dir: string, acc: string[] = []): string[] {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir)) {
    const p = path.join(dir, entry);
    if (statSync(p).isDirectory()) sourceFiles(p, acc);
    else if (/\.tsx?$/.test(p)) acc.push(p);
  }
  return acc;
}

function allOccurrences(): string[] {
  const hits: string[] = [];
  for (const root of SEARCH_ROOTS) {
    for (const f of sourceFiles(path.join(REPO, root))) {
      if (/\bADEQUACY_COUNTRIES\s*=/.test(readFileSync(f, "utf8")))
        hits.push(path.relative(REPO, f).split(path.sep).join("/"));
    }
  }
  return hits.sort();
}

function codesFrom(rel: string, name = "ADEQUACY_COUNTRIES"): string[] {
  const src = readFileSync(path.join(REPO, rel), "utf8");
  const m = src.match(
    new RegExp(`${name}\\s*=\\s*(?:new Set\\()?\\[([\\s\\S]*?)\\]`),
  );
  if (!m) throw new Error(`no list ${name} in ${rel}`);
  return [...m[1].matchAll(/"([A-Z]{2})"/g)].map((x) => x[1]).sort();
}

describe("Wave 8b — OP-201: the adequacy list", () => {
  it("the canonical list is the GDPR list, complete", () => {
    expect(codesFrom(CANONICAL)).toEqual([...ADEQUACY_ART_45].sort());
  });

  it("is declared exactly ONCE in the whole repository", () => {
    // Against 66de0a95 there were two. If someone creates a copy again — inline
    // in a route, in a package, wherever — this case fails. That is exactly
    // how the diverging third version came about in the first place.
    expect(allOccurrences()).toEqual([CANONICAL]);
  });

  it("the TPRM route no longer keeps its own lists but imports them", () => {
    const src = readFileSync(path.join(REPO, TPRM_ROUTE), "utf8");
    expect(src).not.toMatch(/ADEQUACY_COUNTRIES\s*=/);
    expect(src).not.toMatch(/EU_EEA_COUNTRIES\s*=/);
    expect(src).toMatch(
      /import\s*\{[\s\S]*ADEQUACY_COUNTRIES[\s\S]*\}\s*from\s*"@grc\/shared"/,
    );
    expect(src).toMatch(
      /import\s*\{[\s\S]*EU_EEA_COUNTRIES[\s\S]*\}\s*from\s*"@grc\/shared"/,
    );
  });

  it("the USA are in the list the route now uses", () => {
    // The actual finding, and the assurance that keeps it from
    // coming back: the diverging version was the list before the
    // EU-US Data Privacy Framework of 10.07.2023.
    expect(codesFrom(CANONICAL)).toContain("US");
  });

  it("all codes are ISO 3166-1 alpha-2", () => {
    // Wave 6a recognised the shadowed copy by "UK" — not an ISO code, and
    // therefore never matched by any country code from the database.
    for (const rel of allOccurrences())
      for (const c of codesFrom(rel)) expect(c).toMatch(/^[A-Z]{2}$/);
    expect(codesFrom(CANONICAL)).not.toContain("UK");
  });
});
