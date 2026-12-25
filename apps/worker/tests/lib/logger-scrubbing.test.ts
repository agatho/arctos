// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-152]
//
// Until Wave 4b the worker had no scrubbing logger. It had 85 `console.*`
// calls and, in `cron-instrument.ts`, a second NDJSON writer of its own that
// matched the format but filtered nothing.
//
// This file checks both paths — the logger and the cron writer — against
// the same promise from ADR-017: whatever leaves the process is scrubbed.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { log } from "../../src/lib/logger";
import {
  withCronInstrumentation,
  emitCronEvent,
} from "../../src/lib/cron-instrument";

const realStdout = process.stdout.write.bind(process.stdout);
const realStderr = process.stderr.write.bind(process.stderr);
let stdout = "";
let stderr = "";

beforeEach(() => {
  stdout = "";
  stderr = "";
  process.stdout.write = ((c: string | Uint8Array) => {
    stdout += c.toString();
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((c: string | Uint8Array) => {
    stderr += c.toString();
    return true;
  }) as typeof process.stderr.write;
});

afterEach(() => {
  process.stdout.write = realStdout;
  process.stderr.write = realStderr;
});

/** Replica of what `postgres` throws on 23505. */
class PostgresErrorLike extends Error {
  code = "23505";
  detail = "Key (email)=(anna.mueller@kunde-ag.de) already exists.";
  table_name = "dd_session";
}

describe("OP-152 · apps/worker · the logger", () => {
  it("writes the expected NDJSON format with service=arctos-worker", () => {
    log.info("[cron:probe] los");
    const line = JSON.parse(stdout.trim());
    expect(line).toMatchObject({
      level: "info",
      service: "arctos-worker",
      message: "[cron:probe] los",
    });
    expect(typeof line.ts).toBe("string");
  });

  it("keeps the supplier email out of the log — the dd-expiry case", () => {
    // Before, verbatim from `crons/dd-expiry.ts`:
    //   console.log(`[cron:dd-expiry] Expired session ${session.id} ` +
    //               `(vendor: ${session.vendorId}, email: ${session.supplierEmail})`)
    // A plain-text address in a line that, according to ADR-017, goes to an
    // external recipient.
    log.info("[cron:dd-expiry] Expired session", {
      ddSessionId: "s-1",
      vendorId: "v-1",
      supplierEmail: "anna.mueller@kunde-ag.de",
    });
    expect(stdout).not.toContain("anna.mueller@kunde-ag.de");
    expect(JSON.parse(stdout.trim()).supplierEmail).toBe("a***@kunde-ag.de");
    // The correlation remains, as far as it is not itself named like a
    // secret: `vendorId` stays, `ddSessionId` comes under `session_id` and
    // is redacted. That is NOT an accidental hit of the deny list but its
    // wording — and the list is not softened so that a log line looks
    // nicer. The price is recorded here instead of being made invisible by
    // an evasive field name.
    // Siehe docs/UMSETZUNG-WELLE-4B-2.md §4.
    const line = JSON.parse(stdout.trim());
    expect(line.vendorId).toBe("v-1");
    expect(line.ddSessionId).toBe("[redacted]");
  });

  it("drops `PostgresError.detail` — the row value in plain text", () => {
    // `console.error("…", err)` prints all own properties of the error
    // object. Measured against grc_v4b on 2026-09-03, it contained
    //   detail: 'Key (email)=(anna.mueller@kunde-ag.de) already exists.'
    log.error("[cron:dd-expiry] Failed to expire session", {
      ddSessionId: "s-1",
      err: new PostgresErrorLike(
        "duplicate key value violates unique constraint",
      ),
    });
    expect(stderr).not.toContain("anna.mueller@kunde-ag.de");
    expect(stderr).not.toContain("Key (email)");
    // The diagnosis remains: name and message of the error.
    expect(stderr).toContain("duplicate key value violates unique constraint");
    expect(JSON.parse(stderr.trim()).err.name).toBe("Error");
  });
});

describe("OP-152 · apps/worker · cron-instrument", () => {
  it("scrubs the `result` field of the finish line", async () => {
    const wrapped = withCronInstrumentation("probe-job", async () => ({
      processed: 3,
      recipientEmail: "lieferant@zulieferer.example",
      apiKey: "sk-abcdefghijklmnopqrstuvwx",
    }));
    await wrapped();
    expect(stdout).not.toContain("sk-abcdefghijklmnopqrstuvwx");
    expect(stdout).not.toContain("lieferant@zulieferer.example");
    const finish = JSON.parse(stdout.trim().split("\n")[1] as string);
    expect(finish.result).toMatchObject({
      processed: 3,
      recipientEmail: "l***@zulieferer.example",
      apiKey: "[redacted]",
    });
  });

  it("scrubs the error message of the error line", async () => {
    const wrapped = withCronInstrumentation("probe-fail", async () => {
      throw new Error(
        "connect failed: postgresql://grc:geheim@db:5432/grc unreachable",
      );
    });
    await expect(wrapped()).rejects.toThrow();
    expect(stderr).not.toContain("geheim");
    expect(JSON.parse(stderr.trim()).message).toBe("[redacted]");
  });

  it("also scrubs the events reported by job-runtime.ts", () => {
    // [WP9 · S10-11] `emitCronEvent` is the path for errors caught in the
    // handler's own loop body; until Wave 4b it likewise went out
    // unfiltered.
    emitCronEvent("error", {
      cron: "probe",
      phase: "item-error",
      email: "kunde@example.org",
      accessToken: "abc",
    });
    const line = JSON.parse(stderr.trim());
    expect(line.email).toBe("k***@example.org");
    expect(line.accessToken).toBe("[redacted]");
    expect(line).toMatchObject({ cron: "probe", phase: "item-error" });
  });

  it("leaves the counters in the cron results intact", async () => {
    // These three field names were wrongly redacted by the substring deny
    // list (`pass`, `sSn`, `token`), visibly so in the real result lines of
    // continuous-audit-runner and programme-progress-snapshot.
    const wrapped = withCronInstrumentation("probe-counters", async () => ({
      passed: 4,
      journeysSnapshot: 3,
      author: "u1",
    }));
    await wrapped();
    const finish = JSON.parse(stdout.trim().split("\n")[1] as string);
    expect(finish.result).toEqual({
      passed: 4,
      journeysSnapshot: 3,
      author: "u1",
    });
  });
});
