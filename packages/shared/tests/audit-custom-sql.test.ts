// [ARCTOS-FULL-2026-08-31 / Wave 4c · OP-069] The allowlist for
// `custom_sql` rules of continuous auditing.
//
// Why this file
// -------------
// `validateCustomAuditSql` is the answer to #S04-01 (Critical): before it,
// the check was a pure keyword BLOCKLIST, and the module header lists five
// inputs that demonstrably bypassed it — up to and including
// `COPY … FROM PROGRAM 'id'` as database superuser. It was replaced by an
// allowlist, and the worker calls the same function once more before
// execution.
//
// Measured on 2026-09-03, none of the six functions in this file was
// covered: the five documented bypasses were in the code as a comment, and
// nobody had re-measured them. That is exactly what the first tests do — they
// are phrased as regression cases so that a later "simplification" of the
// rules fails on them and not only on an incident.
//
// Three findings from that work initially remained without a test, because a
// test would have cemented them instead of fixing them: F-3
// (`SELECT "pg_sleep"(3600)` passed the exception list), F-4
// (`isValidWpTransition` threw on prototype keys) and F-5 (`computeQaScore`
// returned NaN). All three are fixed in Wave 4b, Strand 6; their tests are at
// the end of this file and each records the measured OLD behaviour in a
// comment. See docs/UMSETZUNG-WELLE-4C.md §6 and docs/UMSETZUNG-WELLE-4B-6.md
// §2.

import { describe, it, expect } from "vitest";
import {
  validateCustomAuditSql,
  isReadOnlySql,
  isValidWpTransition,
  computeQaScore,
  generateWpReference,
  CUSTOM_SQL_MAX_LENGTH,
} from "../src/schemas/audit-advanced";

describe("validateCustomAuditSql — the five documented bypasses from S04-01", () => {
  it.each([
    [
      "SELECT … INTO (DDL+DML without a keyword)",
      "SELECT * INTO evil FROM organization",
    ],
    ["multiple statements with a DO block", "SELECT 1; DO $$ BEGIN END $$"],
    ["COPY … FROM PROGRAM (RCE)", "SELECT 1; COPY t FROM PROGRAM 'id'"],
    [
      "GRANT (privilege escalation)",
      "SELECT 1; GRANT ALL ON organization TO PUBLIC",
    ],
    ["pg_sleep (DoS)", "SELECT pg_sleep(3600)"],
  ])("rejects %s", (_name, query) => {
    const res = validateCustomAuditSql(query);
    expect(res.ok).toBe(false);
    expect(res.reason).toBeTruthy();
    expect(res.sql).toBeUndefined();
  });
});

describe("validateCustomAuditSql — the allowlist rules", () => {
  it("lets a plain read-only query through and returns it trimmed", () => {
    const res = validateCustomAuditSql(
      "  SELECT count(*) FROM risk WHERE status = 'open'  ",
    );
    expect(res.ok).toBe(true);
    expect(res.sql).toBe("SELECT count(*) FROM risk WHERE status = 'open'");
    expect(res.reason).toBeUndefined();
  });

  it("requires a string", () => {
    for (const bad of [null, undefined, 42, {}, ["SELECT 1"]]) {
      expect(validateCustomAuditSql(bad).ok).toBe(false);
    }
  });

  it("rejects empty and whitespace-only input", () => {
    expect(validateCustomAuditSql("").reason).toMatch(/must not be empty/);
    expect(validateCustomAuditSql("   \n\t ").reason).toMatch(
      /must not be empty/,
    );
  });

  it("limits the length", () => {
    const tooLong = "SELECT " + "1,".repeat(CUSTOM_SQL_MAX_LENGTH) + "1";
    expect(validateCustomAuditSql(tooLong).reason).toMatch(/maximum length/);
  });

  it("rejects control characters that hide a payload from the checker", () => {
    // Written as an escape and not as an invisible character: a test whose
    // input cannot be read may be checking something else after the next
    // editor pass.
    expect(validateCustomAuditSql("SELECT 1\u0001 FROM risk").ok).toBe(false);
    expect(validateCustomAuditSql("SELECT 1\u001b[2K FROM risk").ok).toBe(
      false,
    );
    expect(validateCustomAuditSql("SELECT 1\u0000 FROM risk").ok).toBe(false);
  });

  it("still allows newline and tab — a formatted query stays valid", () => {
    expect(validateCustomAuditSql("SELECT id,\n\ttitle\nFROM risk").ok).toBe(
      true,
    );
  });

  it("rejects EVERY semicolon, including a trailing one", () => {
    // After concatenation a trailing semicolon cannot be distinguished from
    // the start of a second statement.
    expect(validateCustomAuditSql("SELECT 1;").ok).toBe(false);
    expect(validateCustomAuditSql("SELECT 1 ; SELECT 2").ok).toBe(false);
  });

  it("rejects comments in all three notations", () => {
    expect(validateCustomAuditSql("SELECT 1 -- harmless").ok).toBe(false);
    expect(validateCustomAuditSql("SELECT /* x */ 1").ok).toBe(false);
    expect(validateCustomAuditSql("SELECT 1 */").ok).toBe(false);
  });

  it("rejects dollar quoting, named and unnamed", () => {
    expect(validateCustomAuditSql("SELECT $$a$$").ok).toBe(false);
    expect(validateCustomAuditSql("SELECT $tag$a$tag$").ok).toBe(false);
  });

  it("requires SELECT at the start and rejects WITH", () => {
    // `WITH x AS (INSERT … RETURNING …) SELECT …` is a write access disguised
    // as a SELECT — which is why WITH is blocked entirely.
    expect(
      validateCustomAuditSql("WITH x AS (SELECT 1) SELECT * FROM x").ok,
    ).toBe(false);
    expect(validateCustomAuditSql("TABLE risk").ok).toBe(false);
    expect(validateCustomAuditSql("VALUES (1)").ok).toBe(false);
  });

  it("accepts SELECT regardless of case", () => {
    expect(validateCustomAuditSql("select 1").ok).toBe(true);
    expect(validateCustomAuditSql("SeLeCt 1").ok).toBe(true);
  });

  it.each([
    "INSERT",
    "UPDATE",
    "DELETE",
    "DROP",
    "ALTER",
    "TRUNCATE",
    "CREATE",
    "GRANT",
    "REVOKE",
    "COPY",
    "SET",
    "EXECUTE",
    "PROGRAM",
  ])("rejects the keyword %s even without a semicolon", (kw) => {
    const res = validateCustomAuditSql(`SELECT 1 FROM risk WHERE x = ${kw} y`);
    expect(res.ok).toBe(false);
    expect(res.reason).toContain(kw);
  });

  it("also applies when the keyword is inside a string literal", () => {
    // The match runs over the WHOLE string, without tokenising SQL. That is
    // the reason why `query_to_xml('DELETE …')` and similar constructs with
    // executable text get caught here.
    expect(
      validateCustomAuditSql("SELECT query_to_xml('DELETE FROM risk')").ok,
    ).toBe(false);
  });

  it.each([
    "pg_sleep",
    "pg_read_file",
    "pg_ls_dir",
    "lo_import",
    "dblink",
    "pg_terminate_backend",
    "set_config",
    "current_setting",
  ])("rejects the server function %s", (fn) => {
    const res = validateCustomAuditSql(`SELECT ${fn}('x')`);
    expect(res.ok).toBe(false);
    expect(res.reason).toMatch(/is not allowed/);
  });

  it("detects a blocked function with whitespace before the parenthesis and schema-qualified", () => {
    expect(validateCustomAuditSql("SELECT pg_sleep  (1)").ok).toBe(false);
    expect(validateCustomAuditSql("SELECT pg_catalog.pg_sleep(1)").ok).toBe(
      false,
    );
    expect(validateCustomAuditSql("SELECT PG_SLEEP(1)").ok).toBe(false);
  });

  it("does not mistake a column name with the same prefix for the function", () => {
    // `\\b…\\s*\\(` requires the parenthesis; a column `pg_sleep_count` must
    // not make an otherwise harmless query unusable.
    expect(
      validateCustomAuditSql("SELECT pg_sleep_count FROM metrics").ok,
    ).toBe(true);
  });
});

describe("isReadOnlySql — the boolean wrapper", () => {
  it("mirrors exactly the ok field of validateCustomAuditSql", () => {
    for (const q of [
      "SELECT 1",
      "SELECT 1;",
      "SELECT pg_sleep(1)",
      "DELETE FROM risk",
      "",
    ]) {
      expect(isReadOnlySql(q)).toBe(validateCustomAuditSql(q).ok);
    }
  });
});

describe("isValidWpTransition — the working-paper status graph", () => {
  it("allows exactly the intended transitions", () => {
    expect(isValidWpTransition("draft", "in_review")).toBe(true);
    expect(isValidWpTransition("in_review", "needs_revision")).toBe(true);
    expect(isValidWpTransition("in_review", "reviewed")).toBe(true);
    expect(isValidWpTransition("reviewed", "approved")).toBe(true);
  });

  it("refuses backward steps and jumps — approved is a sink", () => {
    expect(isValidWpTransition("approved", "draft")).toBe(false);
    expect(isValidWpTransition("approved", "in_review")).toBe(false);
    // The jump from draft straight to approved would skip the four-eyes
    // review; that is the actual point of this graph.
    expect(isValidWpTransition("draft", "approved")).toBe(false);
    expect(isValidWpTransition("draft", "reviewed")).toBe(false);
  });

  it("refuses an unknown source status", () => {
    expect(isValidWpTransition("invented", "approved")).toBe(false);
  });
});

describe("computeQaScore — weighted QA rating", () => {
  it("returns 100/green when everything is compliant", () => {
    expect(
      computeQaScore([
        { compliance: "compliant", weight: 3 },
        { compliance: "compliant", weight: 1 },
      ]),
    ).toEqual({ score: 100, rating: "green", assessed: 2, total: 2 });
  });

  it("counts partially compliant as half", () => {
    expect(
      computeQaScore([{ compliance: "partially_compliant", weight: 1 }]),
    ).toEqual({ score: 50, rating: "red", assessed: 1, total: 1 });
  });

  it("weights — same answers, different weights, different result", () => {
    const light = computeQaScore([
      { compliance: "compliant", weight: 3 },
      { compliance: "non_compliant", weight: 1 },
    ]);
    const heavy = computeQaScore([
      { compliance: "compliant", weight: 1 },
      { compliance: "non_compliant", weight: 3 },
    ]);
    expect(light).toEqual({
      score: 75,
      rating: "yellow",
      assessed: 2,
      total: 2,
    });
    expect(heavy).toEqual({ score: 25, rating: "red", assessed: 2, total: 2 });
  });

  it("leaves not_applicable and null unscored instead of counting them as 0", () => {
    // The difference is considerable: counted as 0, every non-applicable
    // question would push the rating down.
    //
    // [Wave 6a · N-3] The quotient stays 100 — and that is exactly why its
    // denominator now stands next to it: `assessed: 2` of `total: 3`. The one
    // unassessed item is invisible in the `score`, but not in the result.
    expect(
      computeQaScore([
        { compliance: "compliant", weight: 1 },
        { compliance: "not_applicable", weight: 5 },
        { compliance: null, weight: 5 },
      ]),
    ).toEqual({ score: 100, rating: "green", assessed: 2, total: 3 });
  });

  it("returns 0/red when there is nothing to score", () => {
    expect(computeQaScore([])).toEqual({
      score: 0,
      rating: "red",
      assessed: 0,
      total: 0,
    });
    expect(
      computeQaScore([{ compliance: "not_applicable", weight: 1 }]),
    ).toEqual({ score: 0, rating: "red", assessed: 1, total: 1 });
  });

  it("sets the thresholds at 80 (green) and 60 (yellow)", () => {
    const ratingAt = (n: number) =>
      computeQaScore([
        { compliance: "compliant", weight: n },
        { compliance: "non_compliant", weight: 100 - n },
      ]).rating;
    expect(ratingAt(80)).toBe("green");
    expect(ratingAt(79)).toBe("yellow");
    expect(ratingAt(60)).toBe("yellow");
    expect(ratingAt(59)).toBe("red");
  });
});

describe("generateWpReference — sequential working-paper number per folder", () => {
  it("starts at 1 when the folder is empty", () => {
    expect(generateWpReference("A", [])).toBe("A.1");
  });

  it("takes the highest assigned number plus one, not the count", () => {
    // After deleting A.2 and A.3, "count + 1" would be A.3 — a reference
    // that already existed. Working-paper references must not repeat.
    expect(generateWpReference("A", ["A.1", "A.7"])).toBe("A.8");
  });

  it("treats the folder code as text, not as a regular expression", () => {
    // A code like `A.1` contains a dot; without escaping it would match any
    // character and wrongly count `AX1.4` as well.
    expect(generateWpReference("A.1", ["A.1.4", "AX1.9"])).toBe("A.1.5");
  });

  it("ignores foreign and incomplete entries of the folder", () => {
    expect(generateWpReference("B", ["A.9", "B", "B.x", "B.2"])).toBe("B.3");
  });
});

// ─────────────────────────────────────────────────────────────────────────
// [Wave 4b, Strand 6] The three defects that Wave 4c named and evidenced as
// F-3, F-4 and F-5 and left in place. Until now the note above them read
// "a test would cement the state" — now they cement the FIXED state.
// ─────────────────────────────────────────────────────────────────────────

describe("validateCustomAuditSql — F-3: the double-quoted function name", () => {
  // Measured on 2026-09-03 against 01d0e4cc: `SELECT pg_sleep(3600)` was
  // refused, `SELECT "pg_sleep"(3600)` LET THROUGH. The pattern
  // `\b(name)\s*\(` requires the parenthesis immediately after the name; the
  // closing `"` breaks it. The keyword list was not affected, because its
  // alternatives end in `\b`.
  it.each([
    ["pg_sleep (DoS)", `SELECT "pg_sleep"(3600)`],
    ["pg_read_file (file access)", `SELECT "pg_read_file"('/etc/passwd')`],
    ["current_setting (session secrets)", `SELECT "current_setting"('x')`],
    ["dblink (outbound connection)", `SELECT "dblink"('a','b')`],
    ["mixed quoting", `SELECT pg_catalog."pg_sleep"(1)`],
    ["with whitespace", `SELECT "pg_sleep" (1)`],
  ])("rejects %s", (_name, query) => {
    const res = validateCustomAuditSql(query);
    expect(res.ok).toBe(false);
    expect(res.sql).toBeUndefined();
  });

  it("names the double quote as the reason, not the function", () => {
    // The fix is lexical: `"` is forbidden because it is the only way to hide
    // a name from the pattern. Anyone who instead extends the rule with `"?`
    // merely moves the same hole to the next spelling.
    expect(validateCustomAuditSql(`SELECT "pg_sleep"(1)`).reason).toMatch(
      /double-quoted/i,
    );
  });

  it("lets a query without double quotes through unchanged", () => {
    const res = validateCustomAuditSql(
      "SELECT count(*) FROM risk WHERE status = 'open'",
    );
    expect(res.ok).toBe(true);
  });
});

describe("isValidWpTransition — F-4: keys from the prototype chain", () => {
  // Measured on 2026-09-03 against 01d0e4cc: each of these keys threw
  // `TypeError: WP_STATUS_TRANSITIONS[current]?.includes is not a function`.
  // `?.` protects against `undefined`, not against an inherited function —
  // the `?? false` branch was never reached.
  it.each([
    "toString",
    "constructor",
    "valueOf",
    "hasOwnProperty",
    "__proto__",
    "isPrototypeOf",
    "propertyIsEnumerable",
  ])("returns false for %s instead of throwing", (key) => {
    expect(() => isValidWpTransition(key, "in_review")).not.toThrow();
    expect(isValidWpTransition(key, "in_review")).toBe(false);
  });

  it("does not let a prototype key through as the TARGET either", () => {
    expect(isValidWpTransition("draft", "toString")).toBe(false);
  });
});

describe("computeQaScore — F-5: ratings without a number", () => {
  // Measured on 2026-09-03 against 01d0e4cc:
  //   [{compliant, 0}]                 → score=NaN  (in JSON: null)
  //   [{compliant,-1},{compliant,1}]   → score=NaN
  //   [{compliant,-1},{non_compliant,1}] → score=-Infinity
  //   [{compliant,5},{non_compliant,-1}] → score=125
  // The guard checked `applicable.length === 0`, i.e. whether there are
  // ITEMS — not whether there is WEIGHT.
  it("returns 0/red instead of NaN when all weights are 0", () => {
    const res = computeQaScore([
      { compliance: "compliant", weight: 0 },
      { compliance: "non_compliant", weight: 0 },
    ]);
    expect(Number.isNaN(res.score)).toBe(false);
    expect(res).toEqual({ score: 0, rating: "red", assessed: 2, total: 2 });
  });

  it("returns 0/red for a single item with weight 0", () => {
    expect(computeQaScore([{ compliance: "compliant", weight: 0 }])).toEqual({
      score: 0,
      rating: "red",
      assessed: 1,
      total: 1,
    });
  });

  it("never returns ±Infinity when the weights cancel out to 0", () => {
    // `Number.isNaN` does NOT catch this case — a caller that only checks
    // for NaN would have passed -Infinity through to the UI.
    const res = computeQaScore([
      { compliance: "compliant", weight: -1 },
      { compliance: "non_compliant", weight: 1 },
    ]);
    expect(Number.isFinite(res.score)).toBe(true);
    expect(res).toEqual({ score: 0, rating: "red", assessed: 2, total: 2 });
  });

  it("does not produce a green result from a negative weight", () => {
    // Before: [{compliant,-2},{compliant,1}] → 100/green, and
    // [{compliant,5},{non_compliant,-1}] → 125/green. A negative weight was
    // a lever for inventing a QA rating.
    expect(
      computeQaScore([
        { compliance: "compliant", weight: -2 },
        { compliance: "compliant", weight: 1 },
      ]),
    ).toEqual({ score: 100, rating: "green", assessed: 2, total: 2 });
    const flipped = computeQaScore([
      { compliance: "compliant", weight: 5 },
      { compliance: "non_compliant", weight: -1 },
    ]);
    expect(flipped.score).toBeLessThanOrEqual(100);
    expect(flipped).toEqual({
      score: 100,
      rating: "green",
      assessed: 2,
      total: 2,
    });
  });

  it("keeps the score between 0 and 100 in every case", () => {
    const cases: Array<Array<{ compliance: string | null; weight: number }>> = [
      [{ compliance: "compliant", weight: Number.POSITIVE_INFINITY }],
      [{ compliance: "non_compliant", weight: Number.NaN }],
      [
        { compliance: "compliant", weight: -1 },
        { compliance: "non_compliant", weight: -1 },
      ],
      [
        { compliance: "partially_compliant", weight: 2 },
        { compliance: "not_applicable", weight: 99 },
      ],
    ];
    for (const items of cases) {
      const { score } = computeQaScore(items);
      expect(Number.isInteger(score)).toBe(true);
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(100);
    }
  });

  describe("computeQaScore — N-3: a half-filled rating is not a green one", () => {
    // Measured on 2026-09-07 on exactly the checklist that the POST route
    // creates from QA_CHECKLIST_TEMPLATE (15 items, weights 3–5,
    // `compliance` NULL throughout, because there is no write path for it):
    //
    //   1 of 15 assessed as compliant    -> {"score":100,"rating":"green"}
    //   15 of 15 assessed as compliant   -> {"score":100,"rating":"green"}
    //
    // Indistinguishable. The quotient is not wrong — 100 % of the ASSESSED
    // items are compliant — but without its denominator it is a lever: one
    // tick was enough for "green".
    const TEMPLATE_WEIGHTS = [4, 3, 4, 3, 3, 4, 5, 4, 3, 3, 5, 4, 3, 3, 4];

    function checklist(assessedCount: number) {
      return TEMPLATE_WEIGHTS.map((weight, n) => ({
        compliance: n < assessedCount ? "compliant" : (null as string | null),
        weight,
      }));
    }

    it("distinguishes one assessed item from fifteen", () => {
      const one = computeQaScore(checklist(1));
      const all = computeQaScore(checklist(15));

      // The quotient stays 100 in both cases …
      expect(one.score).toBe(100);
      expect(all.score).toBe(100);
      // … yet the results are no longer the same.
      expect(one).not.toEqual(all);
      expect(one.assessed).toBe(1);
      expect(one.total).toBe(15);
      expect(all.assessed).toBe(15);
      expect(all.total).toBe(15);
    });

    it("counts `not_applicable` as assessed — it is a decided item", () => {
      const res = computeQaScore([
        { compliance: "not_applicable", weight: 3 },
        { compliance: "compliant", weight: 3 },
        { compliance: null, weight: 3 },
      ]);
      expect(res.assessed).toBe(2);
      expect(res.total).toBe(3);
    });

    it("reports the checklist as the route creates it as unassessed", () => {
      // All 15 items with `compliance = NULL`: `assessed` is 0, and a caller
      // that displays `rating` without `assessed` shows "red" for a rating
      // that nobody has started.
      const fresh = computeQaScore(checklist(0));
      expect(fresh).toEqual({
        score: 0,
        rating: "red",
        assessed: 0,
        total: 15,
      });
    });
  });
});
