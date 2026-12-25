// Structured logger for `apps/web` — server and edge runtime.
//
// [ARCTOS-FULL-2026-08-31 / Wave 4b · OP-152]
//
// Until Wave 4b the complete implementation including field scrubbing
// (WP10 · S13-15) lived HERE. That made it unreachable for `apps/worker`: the
// worker does not depend on `@grc/web` and therefore had 85 `console.*`
// calls instead of a logger. The rules now live in
// `packages/shared/src/logger.ts` and are used by both processes —
// one source, not two lists that can drift apart.
//
// This file remains because `@/lib/logger` is the established
// import path in `apps/web` (routes, `auth.ts`, `api-wrapper.ts`,
// `pdf.ts`) and because the default value for `service` here is "arctos-web".
//
// Browser-side code continues to use `console.*`: there is no log
// receiver there that anything could bypass, and `process.stdout` does not
// exist. See docs/UMSETZUNG-WELLE-4B-2.md §2.
import { createLogger } from "@grc/shared/logger";

export type { LogLevel, LogFields, Logger } from "@grc/shared/logger";
export { scrubLogFields, __scrubForTest } from "@grc/shared/logger";

export const log = createLogger("arctos-web");
