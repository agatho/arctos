// Structured logger for `apps/worker`.
//
// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-152]
//
// Before Wave 4b the worker had none. It had:
//
//   * 85 `console.*` calls in `src/` that went raw to stdout/stderr —
//     without field scrubbing, without a level, without a `service` field.
//     They would have arrived unchanged at the log receiver from ADR-017.
//   * `cron-instrument.ts` with a SECOND, separate NDJSON writer that did
//     match the format but did not scrub either.
//
// Both now use the same rules as `apps/web`
// (`packages/shared/src/logger.ts`). The output format is unchanged:
//
//   {"ts":"…","level":"info","service":"arctos-worker","message":"…", …}
//
// Rule of thumb for the call: **the message is constant, the values are
// fields.** `log.error("purge failed", { docId, err })` instead of
// `console.error(\`purge failed for ${docId}\`, err)` — only what is in a
// FIELD goes through scrubbing. An interpolated value in the message is
// only truncated to 512 characters, nothing else.
import { createLogger } from "@grc/shared/logger";

export type { LogLevel, LogFields, Logger } from "@grc/shared/logger";

export const log = createLogger("arctos-worker");
