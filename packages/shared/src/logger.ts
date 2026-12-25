// Structured logger with field scrubbing — one source for all processes.
//
// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-152]
//
// Background: WP10 (S13-15) built the field scrubbing that ADR-017 makes a
// PREREQUISITE for external log shipping — but exclusively in
// `apps/web/src/lib/logger.ts`. The worker cannot import that file
// (`@grc/worker` does not depend on `@grc/web`, and it should stay that way);
// it therefore had no scrubbing logger at all, but 85 `console.*` calls and,
// in `cron-instrument.ts`, a second NDJSON writer of its own with no
// scrubbing whatsoever.
//
// This file is the shared implementation. It deliberately lives in
// `packages/shared` and is reachable via the subpath `@grc/shared/logger`,
// NOT via the barrel file `index.ts`:
//
//   * `apps/web/src/lib/rate-limit.ts` is imported by `middleware.ts` and
//     therefore runs in the EDGE runtime. Importing the barrel file would pull
//     `node:crypto` (secret-crypto), `fast-xml-parser` and half the BPMN tree
//     into the edge bundle.
//   * This module therefore has NO imports. Apart from `process.env`,
//     `process.stdout`/`process.stderr` (both optional) and `JSON` it uses
//     nothing.
//
// Output format: one JSON line per event (NDJSON), so that the Docker log
// driver picks it up without a sidecar.
//
//   {"ts":"2026-09-03T…","level":"info","service":"arctos-worker","message":…}
//
// Levels following RFC-5424: trace=0, debug=10, info=20, warn=30, error=40,
// fatal=50. Threshold via `ARCTOS_LOG_LEVEL` (default "info").

export type LogLevel = "trace" | "debug" | "info" | "warn" | "error" | "fatal";

const LEVEL_RANK: Record<LogLevel, number> = {
  trace: 0,
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  fatal: 50,
};

export interface LogFields {
  requestId?: string;
  userId?: string;
  orgId?: string;
  [k: string]: unknown;
}

// ============================================================================
// Field scrubbing  [ARCTOS-FULL-2026-08-31 / WP10 · S13-15, Wave 4b · OP-152]
//
// ADR-017:62 made scrubbing a PREREQUISITE for handing logs to an external
// provider at all:
//
//   "Logs end up at Grafana Cloud — no sensitive data may be logged
//    (PII, secret tokens, audit content). The structured logger
//    takes care of field scrubbing."
//
// What happens:
//   * Keys whose NAME suggests a secret or a personal attribute are replaced
//     with "[redacted]".
//   * Email addresses are shortened to `e***@domain.tld` (the domain stays,
//     because it carries the diagnostic value) — the same rule that WP9
//     introduced in `EmailService` (S10-24).
//   * Values that LOOK like a token (JWT, `sk-…`, long hex/Base64 strings)
//     are masked regardless of the key name.
//   * Nesting is limited to MAX_DEPTH, the serialised line to
//     MAX_LINE_BYTES. A request body therefore does not end up in the log in
//     full even if someone passes it under a harmless name.
//   * `Error` instances are reduced to `{name, message, stack}`. That is the
//     reason an error object belongs in a FIELD and not in the message:
//     `console.error("…", pgErr)` prints all own properties of the
//     `PostgresError` — among them
//     `detail: 'Key (email)=(anna.mueller@…) already exists.'`, i.e. a row
//     value in plain text. Via this field it disappears.
//
// Deliberately NOT scrubbed: `requestId`, `orgId`, `userId`, `cron`, `phase`,
// `durationMs`, `status`, `count` — they carry the correlation and are the
// reason this logger exists. `userId`/`orgId` are opaque UUIDs; the fact
// that they ARE relatable to persons is accounted for in the log retention
// (docs/ADR-017, §Retention).
// ============================================================================

export const REDACTED = "[redacted]";
const MAX_DEPTH = 4;
const MAX_ARRAY = 50;
const MAX_STRING = 512;
const MAX_LINE_BYTES = 16 * 1024;

// ── Key names: on WORD BOUNDARIES, not on substrings ───────────────────────
//
// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-152] The deny lists from WP10
// checked with `/…|pass(word|wd|phrase)?|token|ssn|pin|…/i.test(key)`, i.e.
// as a plain substring anywhere in the key name. Measured against real field
// names in this repository, that matches:
//
//   passed            → "pass"    (result field of continuous-audit-runner)
//   journeysSnapshot  → "sSn"     (programme-progress-snapshot)
//   author / authorId → "auth"
//   bypassRls         → "pass"
//   mapping / spinner → "pin"
//   compass           → "pass"
//   capacity          → "city"    (PII list)
//   gzipped           → "zip"     (PII list)
//
// The defect was invisible because the scrubbing had NOT A SINGLE test until
// Wave 4b and because `apps/web` hardly uses these field names. When the
// worker was connected, it became visible as three redacted counters in the
// cron result lines.
//
// The keys are therefore first normalised (camelCase → `_`) and then checked
// at word boundaries. This takes nothing away from the scrubbing: every key
// that NAMES a secret still matches — `password`, `accessToken`, `apiKey`,
// `x-api-key`, `sessionId`, `SSN`. Only the accidental hits drop out.

/** `journeysSnapshot` → `journeys_snapshot`, `X-API-Key` → `x_api_key`. */
function normaliseKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/[-.\s]+/g, "_")
    .toLowerCase();
}

function boundaryRe(alternatives: string[]): RegExp {
  return new RegExp(`(?:^|_)(?:${alternatives.join("|")})(?:_|$)`);
}

/**
 * Key names whose VALUE never belongs in the log — checked at word
 * boundaries. `_` is the only word boundary here, because `normaliseKey`
 * maps everything onto it; `api_key` and `apikey` are therefore both covered.
 */
const DENY_KEY = boundaryRe([
  "pass(word|wd|phrase)",
  "pass",
  "secret",
  "secrets",
  "token",
  "tokens",
  "credential",
  "credentials",
  "api_?key",
  "apikey",
  "auth",
  "authorization",
  "cookie",
  "cookies",
  "session_?id",
  "sessionid",
  "private_?key",
  "privatekey",
  "signature",
  "otp",
  "mfa_?code",
  "pin",
  "iban",
  "bic",
  "ssn",
  "tax_?id",
]);

/**
 * Raw-data containers: the classic way a whole request body slips into the
 * log. These apply ONLY as a whole key — a field `responseTimeMs` is not a
 * raw-data container.
 */
const DENY_KEY_EXACT = new Set([
  "body",
  "payload",
  "raw",
  "input",
  "request",
  "response",
  "params",
  "changes",
  "metadata",
]);

/**
 * Key names whose value is personal data and must be shortened.
 *
 * `name` is deliberately NOT here but in `PII_KEY_EXACT`: the WP10 list
 * carried it as `^name$`, i.e. only as a whole key. A `vendorName` or
 * `sourceName` is the name of an organisation or a supervisory source, not a
 * natural person; `firstName`/`lastName`/`fullName` are covered separately
 * below.
 */
const PII_KEY = boundaryRe([
  "e_?mail",
  "emails",
  "full_?name",
  "fullname",
  "first_?name",
  "firstname",
  "last_?name",
  "lastname",
  "phone",
  "mobile",
  "address",
  "street",
  "city",
  "zip",
  "postal",
  "birth",
  "birthday",
  "birthdate",
  "dob",
]);

const PII_KEY_EXACT = new Set(["name"]);

function isDeniedKey(key: string): boolean {
  const norm = normaliseKey(key);
  return DENY_KEY_EXACT.has(norm) || DENY_KEY.test(norm);
}

function isPiiKey(key: string): boolean {
  const norm = normaliseKey(key);
  return PII_KEY_EXACT.has(norm) || PII_KEY.test(norm);
}

/** Values that look like a secret regardless of the key name. */
const SECRET_VALUE = new RegExp(
  [
    "eyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\.", // JWT
    "\\bsk-[A-Za-z0-9_-]{16,}", // OpenAI/Anthropic
    "\\bghp_[A-Za-z0-9]{20,}",
    "\\bglpat-[A-Za-z0-9_-]{16,}",
    "-----BEGIN [A-Z ]*PRIVATE KEY-----",
    "\\b[0-9a-fA-F]{64,}\\b", // 32-byte hex keys and longer
    "postgres(ql)?://[^:]+:[^@]+@", // connection string with password
  ].join("|"),
);

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function maskEmail(value: string): string {
  const at = value.indexOf("@");
  if (at < 1) return REDACTED;
  return `${value[0]}***${value.slice(at)}`;
}

function scrubValue(value: unknown, depth: number): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") {
    if (EMAIL_RE.test(value)) return maskEmail(value);
    if (SECRET_VALUE.test(value)) return REDACTED;
    return value.length > MAX_STRING
      ? `${value.slice(0, MAX_STRING)}…[${value.length}]`
      : value;
  }
  if (
    typeof value === "number" ||
    typeof value === "boolean" ||
    typeof value === "bigint"
  ) {
    return typeof value === "bigint" ? value.toString() : value;
  }
  if (value instanceof Error) {
    // Stacks may stay — they contain code paths, not payload data.
    // Everything ELSE on an error object is dropped here, and that is exactly
    // the point: `PostgresError.detail` carries the colliding row value.
    return {
      name: value.name,
      message: scrubValue(value.message, depth + 1),
      stack: value.stack,
    };
  }
  if (value instanceof Date) return value.toISOString();
  if (depth >= MAX_DEPTH) return "[depth-limit]";
  if (Array.isArray(value)) {
    const out = value.slice(0, MAX_ARRAY).map((v) => scrubValue(v, depth + 1));
    if (value.length > MAX_ARRAY)
      out.push(`…[${value.length - MAX_ARRAY} weitere]`);
    return out;
  }
  if (typeof value === "object") {
    return scrubLogFields(value as Record<string, unknown>, depth + 1);
  }
  // Functions, symbols: nothing that belongs in a log.
  return `[${typeof value}]`;
}

/**
 * Applies the deny/PII/value rules to a fields object. Exported so that the
 * rules are testable and `cron-instrument.ts` uses the same ones.
 */
export function scrubLogFields(
  fields: Record<string, unknown>,
  depth = 0,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (isDeniedKey(key)) {
      out[key] = REDACTED;
      continue;
    }
    if (isPiiKey(key) && typeof value === "string") {
      out[key] = EMAIL_RE.test(value) ? maskEmail(value) : REDACTED;
      continue;
    }
    out[key] = scrubValue(value, depth);
  }
  return out;
}

/**
 * Serialises a finished entry into exactly one NDJSON line and enforces the
 * hard upper limit per line.
 *
 * #S13-15: without this limit a single field can blow up the log shipper and
 * the disk quota — and a complete request body can end up in the log.
 */
export function serialiseLogLine(
  entry: Record<string, unknown>,
  fallback: Record<string, unknown>,
): string {
  let line: string;
  try {
    line = JSON.stringify(entry);
  } catch {
    // Circular structure: better an honest substitute line than an error
    // thrown out of the logger.
    line = JSON.stringify({ ...fallback, logError: "fields not serialisable" });
  }
  if (line.length > MAX_LINE_BYTES) {
    line =
      line.slice(0, MAX_LINE_BYTES - 32).replace(/[",{[]*$/, "") +
      `","truncated":${line.length}}`;
  }
  return line;
}

/**
 * Writes a finished line.
 *
 * `process.stdout.write` does NOT exist in the Next.js edge runtime — there
 * `console` is the only way out. Before OP-152 that was the explicit reason
 * why `rate-limit.ts` (via `middleware.ts` in the edge runtime) did NOT use
 * the logger and instead passed a hand-built JSON line to `console.error` —
 * bypassing the scrubbing. The fallback here makes the same file
 * scrubbing-capable without changing the runtime.
 */
function writeLine(line: string, toStderr: boolean): void {
  const proc = (
    globalThis as {
      process?: {
        stdout?: { write?: unknown };
        stderr?: { write?: unknown };
      };
    }
  ).process;
  const stream = toStderr ? proc?.stderr : proc?.stdout;
  if (stream && typeof stream.write === "function") {
    (stream as { write: (chunk: string) => void }).write(line + "\n");
    return;
  }
  // `console` is the only output path in the edge runtime; the line is
  // already scrubbed at this point. A SINGLE directive, on one line directly
  // above the code: an `eslint-disable-next-line` wrapped over two lines
  // points at the second comment line and is reported as unused by
  // `reportUnusedDisableDirectives`.
  // eslint-disable-next-line no-console -- see above
  const sink = toStderr ? console.error : console.log;
  sink(line);
}

export interface Logger {
  trace(message: string, fields?: LogFields): void;
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  fatal(message: string, fields?: LogFields): void;
  withContext(context: LogFields): Omit<Logger, "withContext">;
}

/**
 * Creates a logger for a service.
 *
 * @param defaultService Value for the `service` field when `ARCTOS_SERVICE`
 *                       is not set ("arctos-web", "arctos-worker").
 */
export function createLogger(defaultService: string): Logger {
  const emit = (level: LogLevel, message: string, fields: LogFields = {}) => {
    const active =
      LEVEL_RANK[
        (process.env.ARCTOS_LOG_LEVEL as LogLevel | undefined) ?? "info"
      ] ?? 20;
    if (LEVEL_RANK[level] < active) return;
    const ts = new Date().toISOString();
    const service = process.env.ARCTOS_SERVICE ?? defaultService;
    const safeMessage =
      typeof message === "string" && message.length > MAX_STRING
        ? `${message.slice(0, MAX_STRING)}…`
        : message;
    const entry = {
      ts,
      level,
      service,
      message: safeMessage,
      ...scrubLogFields(fields as Record<string, unknown>),
    };
    const line = serialiseLogLine(entry, {
      ts,
      level,
      service,
      message: safeMessage,
    });
    // Stderr only for error/fatal, so that stdout stays parseable.
    writeLine(line, level === "error" || level === "fatal");
  };

  const bound = (context: LogFields) => ({
    trace: (m: string, f?: LogFields) => emit("trace", m, { ...context, ...f }),
    debug: (m: string, f?: LogFields) => emit("debug", m, { ...context, ...f }),
    info: (m: string, f?: LogFields) => emit("info", m, { ...context, ...f }),
    warn: (m: string, f?: LogFields) => emit("warn", m, { ...context, ...f }),
    error: (m: string, f?: LogFields) => emit("error", m, { ...context, ...f }),
    fatal: (m: string, f?: LogFields) => emit("fatal", m, { ...context, ...f }),
  });

  return {
    trace: (m: string, f?: LogFields) => emit("trace", m, f),
    debug: (m: string, f?: LogFields) => emit("debug", m, f),
    info: (m: string, f?: LogFields) => emit("info", m, f),
    warn: (m: string, f?: LogFields) => emit("warn", m, f),
    error: (m: string, f?: LogFields) => emit("error", m, f),
    fatal: (m: string, f?: LogFields) => emit("fatal", m, f),
    withContext: (context: LogFields) => bound(context),
  };
}

/** Exported so that the rules are testable. */
export const __scrubForTest = scrubLogFields;
