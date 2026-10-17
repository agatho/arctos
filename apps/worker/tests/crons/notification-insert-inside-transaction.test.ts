/**
 * [OP-297] A notification insert inside a transaction must reuse that
 * transaction.
 *
 * `insertNotification` writes on `opts.tx` when it is given and otherwise opens
 * its own transaction on a second pooled connection. Inside a transaction that
 * has already written to an audited table, the second form self-deadlocks:
 * `audit_trigger()` takes `pg_advisory_xact_lock('audit_chain:' || scope)`
 * (migration 0343) and holds it until commit, so the outer transaction holds
 * the lock on connection A while the notification insert waits for it on
 * connection B -- and A is waiting on B in JavaScript, not in PostgreSQL, so
 * the deadlock detector never sees it. A sits in `idle in transaction`
 * indefinitely, and every audited write in that tenant queues behind it.
 *
 * Measured in production on 2026-10-09: one such pair in
 * `risk-acceptance-expiry` held the audit chain for 1 day 02:35, stalled eight
 * further writers, and blocked migration 0481 for 13.5 hours -- which is how it
 * was finally noticed, as a deploy that appeared to hang.
 *
 * This test derives the rule from the source rather than restating it, so a new
 * cron written in the broken shape fails here instead of in production a day
 * later.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

const SRC_ROOTS = [
  join(__dirname, "../../src"),
  join(__dirname, "../../../web/src"),
];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) {
      if (entry === "node_modules" || entry === "tests") continue;
      walk(p, out);
    } else if (entry.endsWith(".ts") && !entry.endsWith(".test.ts")) {
      out.push(p);
    }
  }
  return out;
}

/**
 * Report every `insertNotification(s)` call that sits lexically inside a
 * `.transaction(async ...)` callback without passing `tx` in its options.
 *
 * Depth is counted over both braces and parentheses, which is enough to tell
 * "inside this callback" from "after it" for the call shapes in this codebase.
 */
function offendingCalls(file: string): string[] {
  const lines = readFileSync(file, "utf8").split("\n");
  const found: string[] = [];
  let depth = 0;
  let txDepth = -1;

  lines.forEach((line, i) => {
    if (txDepth < 0 && /\.transaction\(\s*async/.test(line)) txDepth = depth;

    if (txDepth >= 0 && /\binsertNotifications?\(/.test(line)) {
      const window = lines.slice(i, i + 45).join("\n");
      const end = window.indexOf(");");
      const call = end > 0 ? window.slice(0, end + 2) : window;
      // Accept `tx: tx` and the idiomatic shorthand `tx` alike, in any
      // position of the options object -- hence the `[,:}]` terminator.
      if (!/\btx\s*[,:}]/.test(call)) {
        found.push(`${file}:${i + 1}`);
      }
    }

    const opens = (line.match(/[{(]/g) ?? []).length;
    const closes = (line.match(/[})]/g) ?? []).length;
    depth += opens - closes;
    if (txDepth >= 0 && depth <= txDepth) txDepth = -1;
  });

  return found;
}

describe("[OP-297] notification inserts inside a transaction", () => {
  const files = SRC_ROOTS.flatMap((root) => walk(root)).filter((f) =>
    /insertNotifications?\(/.test(readFileSync(f, "utf8")),
  );

  it("finds the call sites it is meant to police", () => {
    // Guards the guard: if the scan matches nothing, it proves nothing. The
    // figure measured on 2026-10-09 was 45 non-test files.
    expect(files.length).toBeGreaterThan(20);
  });

  it("every call inside a transaction passes that transaction", () => {
    const offenders = files.flatMap(offendingCalls);
    expect(
      offenders,
      `insertNotification called inside a transaction without 'tx'. ` +
        `Pass 'tx' so the insert runs on the SAME connection -- otherwise the ` +
        `audit-chain advisory lock from migration 0343 deadlocks the two ` +
        `connections against each other and PostgreSQL cannot detect it. ` +
        `Offending call sites:\n  ${offenders.join("\n  ")}`,
    ).toEqual([]);
  });
});
