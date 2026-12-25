// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-152]
//
// Field scrubbing is the condition under which ADR-017 allows external log
// shipping. WP10 built it and wrote: "The rules are testable via
// `__scrubForTest`." Measured on 2026-09-03: `__scrubForTest` occurred
// EXACTLY ONCE in the whole repository — in its own export line. There was
// not a single test.
//
// This file is the test bench for it. It checks three things separately:
//
//   1. What MUST be redacted is redacted (the promise from ADR-017).
//   2. What must NOT be redacted stays — until Wave 4b the deny lists matched
//      as plain substrings and thereby took `passed`, `journeysSnapshot`,
//      `author`, `capacity` along with them.
//   3. The logger writes one line, in the order and on the stream that the
//      log receiver relies on.
import { describe, it, expect, afterEach } from "vitest";
import {
  scrubLogFields,
  serialiseLogLine,
  createLogger,
  REDACTED,
} from "../src/logger";

describe("OP-152 · field scrubbing — what must be redacted", () => {
  it("redacts keys that name a secret", () => {
    const out = scrubLogFields({
      password: "hunter2",
      passwd: "hunter2",
      passphrase: "hunter2",
      accessToken: "abc",
      refreshTokens: ["a", "b"],
      apiKey: "k",
      "x-api-key": "k",
      api_key: "k",
      sessionId: "s",
      privateKey: "k",
      signature: "sig",
      otp: "123456",
      mfaCode: "123456",
      pin: "1234",
      iban: "DE02120300000000202051",
      bic: "BYLADEM1001",
      ssn: "078-05-1120",
      taxId: "DE123456789",
      authorization: "Bearer x",
      cookie: "sid=1",
      credentials: { user: "a" },
      secret: "s",
    });
    for (const [key, value] of Object.entries(out)) {
      expect(value, `${key} was not redacted`).toBe(REDACTED);
    }
  });

  it("redacts the raw-data containers as a WHOLE key", () => {
    const out = scrubLogFields({
      body: { a: 1 },
      payload: { a: 1 },
      raw: "…",
      input: "…",
      request: {},
      response: {},
      params: {},
      changes: {},
      metadata: {},
    });
    for (const value of Object.values(out)) expect(value).toBe(REDACTED);
  });

  it("shortens email addresses to `e***@domain.tld` and redacts other PII", () => {
    const out = scrubLogFields({
      email: "anna.mueller@kunde-ag.de",
      supplierEmail: "lieferant@zulieferer.example",
      name: "Anna Müller",
      firstName: "Anna",
      lastName: "Müller",
      phone: "+49 30 123456",
      street: "Hauptstr. 1",
      city: "Berlin",
      birthdate: "1980-01-01",
    });
    expect(out.email).toBe("a***@kunde-ag.de");
    expect(out.supplierEmail).toBe("l***@zulieferer.example");
    expect(out.name).toBe(REDACTED);
    expect(out.firstName).toBe(REDACTED);
    expect(out.lastName).toBe(REDACTED);
    expect(out.phone).toBe(REDACTED);
    expect(out.street).toBe(REDACTED);
    expect(out.city).toBe(REDACTED);
    expect(out.birthdate).toBe(REDACTED);
  });

  it("detects secrets by VALUE, regardless of the key name", () => {
    const out = scrubLogFields({
      note: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc",
      hint: "sk-abcdefghijklmnopqrstuvwx",
      detail: "postgresql://grc:geheim@db:5432/grc",
      anything: "a".repeat(0) + "0123456789abcdef".repeat(4),
      pem: "-----BEGIN RSA PRIVATE KEY-----",
    });
    for (const [key, value] of Object.entries(out)) {
      expect(value, `${key} was not detected by its value`).toBe(REDACTED);
    }
  });

  it("reduces error objects to name/message/stack — the PostgresError case", () => {
    // Replica of what `postgres` throws. `console.error("…", err)` prints all
    // own properties, including `detail` — and that holds the colliding row
    // value in plain text. Measured against grc_v4b on 2026-09-03:
    //   detail: 'Key (email)=(anna.mueller@kunde-ag.de) already exists.'
    class PostgresError extends Error {
      code = "23505";
      detail = "Key (email)=(anna.mueller@kunde-ag.de) already exists.";
      table_name = "user";
    }
    const err = new PostgresError(
      'duplicate key value violates unique constraint "user_email_key"',
    );
    const out = scrubLogFields({ err }) as { err: Record<string, unknown> };
    expect(Object.keys(out.err).sort()).toEqual(["message", "name", "stack"]);
    expect(JSON.stringify(out)).not.toContain("anna.mueller@kunde-ag.de");
    expect(out.err.message).toContain("duplicate key value");
  });

  it("limits depth, array length and string length", () => {
    // MAX_DEPTH = 4, counted from the first field level: `a`=0 … `e`=4.
    const deep = { a: { b: { c: { d: { e: { f: "too deep" } } } } } };
    expect(JSON.stringify(scrubLogFields(deep))).toContain("[depth-limit]");
    expect(JSON.stringify(scrubLogFields(deep))).not.toContain("too deep");

    const long = scrubLogFields({
      list: Array.from({ length: 60 }, (_, i) => i),
    });
    expect((long.list as unknown[]).length).toBe(51);
    expect((long.list as unknown[])[50]).toBe("…[10 weitere]");

    const big = scrubLogFields({ text: "x".repeat(600) });
    expect(String(big.text)).toMatch(/…\[600\]$/);
  });
});

describe("OP-152 · field scrubbing — what must NOT be redacted", () => {
  // These cases are the reason for switching from substrings to word
  // boundaries. All eight were redacted before Wave 4b; the first three were
  // visible live in the worker's cron result lines.
  const harmless: Record<string, unknown> = {
    passed: true, //            "pass"  — continuous-audit-runner
    journeysSnapshot: 3, //     "sSn"   — programme-progress-snapshot
    author: "u1", //            "auth"
    authorId: "u1", //          "auth"
    bypassRls: false, //        "pass"
    mapping: "m", //            "pin"
    compass: "c", //            "pass"
    spinner: "s", //            "pin"
    capacity: 100, //           "city"  (PII list)
    gzipped: true, //           "zip"   (PII list)
    responseTimeMs: 12, //      raw-data container only as a WHOLE key
    vendorName: "Acme AG", //   `name` already applied only exactly in WP10
    sourceName: "EUR-Lex",
  };

  it("keeps field names that contain a deny word only as a substring", () => {
    const out = scrubLogFields(harmless);
    for (const key of Object.keys(harmless)) {
      expect(out[key], `${key} was wrongly redacted`).toEqual(harmless[key]);
    }
  });

  it("leaves the correlation fields untouched", () => {
    const fields = {
      requestId: "r1",
      orgId: "o1",
      userId: "u1",
      cron: "dd-expiry",
      phase: "finish",
      durationMs: 12,
      status: 200,
      count: 7,
    };
    expect(scrubLogFields(fields)).toEqual(fields);
  });
});

describe("OP-152 · output format", () => {
  const realStdout = process.stdout.write.bind(process.stdout);
  const realStderr = process.stderr.write.bind(process.stderr);
  afterEach(() => {
    process.stdout.write = realStdout;
    process.stderr.write = realStderr;
    delete process.env.ARCTOS_LOG_LEVEL;
    delete process.env.ARCTOS_SERVICE;
  });

  function capture(fn: () => void) {
    let out = "";
    let err = "";
    process.stdout.write = ((c: string) => {
      out += c;
      return true;
    }) as typeof process.stdout.write;
    process.stderr.write = ((c: string) => {
      err += c;
      return true;
    }) as typeof process.stderr.write;
    fn();
    return { out, err };
  }

  it("writes an NDJSON line with ts/level/service/message first", () => {
    const log = createLogger("arctos-test");
    const { out } = capture(() => log.info("hallo", { orgId: "o1" }));
    expect(out.endsWith("\n")).toBe(true);
    const parsed = JSON.parse(out.trim());
    expect(Object.keys(parsed).slice(0, 4)).toEqual([
      "ts",
      "level",
      "service",
      "message",
    ]);
    expect(parsed).toMatchObject({
      level: "info",
      service: "arctos-test",
      message: "hallo",
      orgId: "o1",
    });
  });

  it("routes error/fatal to stderr so that stdout stays parseable", () => {
    const log = createLogger("arctos-test");
    const { out, err } = capture(() => {
      log.info("i");
      log.warn("w");
      log.error("e");
      log.fatal("f");
    });
    expect(out.trim().split("\n")).toHaveLength(2);
    expect(err.trim().split("\n")).toHaveLength(2);
  });

  it("honours ARCTOS_LOG_LEVEL", () => {
    process.env.ARCTOS_LOG_LEVEL = "warn";
    const log = createLogger("arctos-test");
    const { out, err } = capture(() => {
      log.debug("verschluckt");
      log.info("verschluckt");
      log.warn("sichtbar");
      log.error("sichtbar");
    });
    // `warn` goes to stdout, only error/fatal to stderr.
    expect(out.trim().split("\n")).toHaveLength(1);
    expect(out).toContain('"level":"warn"');
    expect(out).not.toContain("verschluckt");
    expect(err.trim().split("\n")).toHaveLength(1);
  });

  it("scrubs even when the field only appears in the line", () => {
    const log = createLogger("arctos-test");
    const { err } = capture(() =>
      log.error("speichern fehlgeschlagen", {
        body: { email: "kunde@example.org", password: "hunter2" },
      }),
    );
    expect(err).not.toContain("hunter2");
    expect(err).not.toContain("kunde@example.org");
    expect(JSON.parse(err.trim()).body).toBe(REDACTED);
  });

  it("keeps to the hard line-length cap", () => {
    const log = createLogger("arctos-test");
    const { out } = capture(() =>
      log.info(
        "gross",
        Object.fromEntries(
          Array.from({ length: 200 }, (_, i) => [`f${i}`, "y".repeat(500)]),
        ),
      ),
    );
    expect(out.length).toBeLessThanOrEqual(16 * 1024 + 1);
    expect(out).toContain('"truncated":');
  });

  it("falls back to console when process.stdout.write is missing (Edge runtime)", () => {
    // `middleware.ts` runs in the edge runtime; `process.stdout` does not
    // exist there. Before OP-152 that was the reason why `rate-limit.ts`
    // wrote to `console.error`, bypassing the logger.
    const log = createLogger("arctos-edge");
    const descriptor = Object.getOwnPropertyDescriptor(process, "stdout");
    const lines: string[] = [];
    const realLog = console.log;
    try {
      Object.defineProperty(process, "stdout", {
        value: undefined,
        configurable: true,
      });
      console.log = (line: string) => void lines.push(line);
      log.info("edge", { orgId: "o1" });
    } finally {
      console.log = realLog;
      if (descriptor) Object.defineProperty(process, "stdout", descriptor);
    }
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] as string)).toMatchObject({
      service: "arctos-edge",
      message: "edge",
      orgId: "o1",
    });
  });

  it("returns an honest fallback line instead of throwing", () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    const line = serialiseLogLine(
      { ts: "t", level: "info", service: "s", ...circular },
      { ts: "t", level: "info", service: "s" },
    );
    expect(JSON.parse(line)).toMatchObject({
      logError: "fields not serialisable",
    });
  });
});
