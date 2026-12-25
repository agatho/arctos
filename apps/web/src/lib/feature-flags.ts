/**
 * Runtime switch for running two BPMN engines in parallel.
 *
 * Background: ARCTOS replaces `bpmn-js` (custom licence with a mandatory
 * watermark) with its own implementation on `diagram-js` + `bpmn-moddle` (both
 * MIT). The plan (§5.4) explicitly demands **no** big bang, but a transition
 * period in which both implementations are in the tree and can be switched at
 * runtime. Only that way can the switch-over be proven rather than claimed —
 * and only that way is there a fallback path without a deploy (§5.7).
 *
 * ```
 * ARCTOS_BPMN_ENGINE = legacy | arctos      (default: legacy)
 * ```
 *
 * Order of evaluation, from strong to weak:
 *
 * 1. explicit argument (`resolveBpmnEngine({ explicit })`) — prop, test
 * 2. `?engine=arctos` in the address bar (browser only; for pilot phase
 *    S1 from plan §5.4: "read-only views only, internal")
 * 3. `window.__ARCTOS_BPMN_ENGINE__` — switching in the console and in tests,
 *    without reloading the page
 * 4. `NEXT_PUBLIC_ARCTOS_BPMN_ENGINE` — the version Next.js inlines into the
 *    client bundle
 * 5. `ARCTOS_BPMN_ENGINE` — the same setting on the server (tests, worker, SSR)
 * 6. default `legacy`
 *
 * The two environment variables are written as **literal** accesses
 * (`process.env.NEXT_PUBLIC_ARCTOS_BPMN_ENGINE`), because Next.js only
 * replaces those in the client bundle; a dynamic access would silently be
 * `undefined` there.
 *
 * An unknown value is **not** guessed: it falls back to `legacy`. A typo in
 * the operations configuration must not lead to the new engine being shipped
 * unnoticed.
 */

export type BpmnEngine = "legacy" | "arctos";

/** Default when nothing is set. Deliberately the old engine (plan §5.4, S0). */
export const BPMN_ENGINE_DEFAULT: BpmnEngine = "legacy";

/** Name of the environment variable — also for error messages and diagnostics. */
export const BPMN_ENGINE_ENV_VAR = "ARCTOS_BPMN_ENGINE";
export const BPMN_ENGINE_PUBLIC_ENV_VAR = "NEXT_PUBLIC_ARCTOS_BPMN_ENGINE";
/** Query parameter for the per-request override. */
export const BPMN_ENGINE_QUERY_PARAM = "engine";
/** Global variable for switching at runtime (console, tests). */
export const BPMN_ENGINE_GLOBAL = "__ARCTOS_BPMN_ENGINE__";

declare global {
  var __ARCTOS_BPMN_ENGINE__: string | undefined;
}

/** Checks an arbitrary value against the allowed settings. */
export function isBpmnEngine(value: unknown): value is BpmnEngine {
  return value === "legacy" || value === "arctos";
}

function normalize(value: unknown): BpmnEngine | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  return isBpmnEngine(trimmed) ? trimmed : null;
}

export interface ResolveBpmnEngineOptions {
  /** Explicit setting, e.g. from a prop or a test. */
  readonly explicit?: string | null | undefined;
  /**
   * Address from which `?engine=` is read. Default: the browser's.
   * Passed as an argument so that resolution stays a pure function.
   */
  readonly url?: string | null | undefined;
  /** Environment. Default: `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Runtime override. Default: `globalThis.__ARCTOS_BPMN_ENGINE__`. */
  readonly globalOverride?: string | null | undefined;
}

/**
 * Resolves the switch setting — a pure function, every source can be
 * overridden by argument. All the adapter does at runtime is call this
 * function.
 */
export function resolveBpmnEngine(
  options: ResolveBpmnEngineOptions = {},
): BpmnEngine {
  const explicit = normalize(options.explicit);
  if (explicit) return explicit;

  const fromUrl = normalize(readEngineFromUrl(options.url));
  if (fromUrl) return fromUrl;

  const fromGlobal = normalize(
    options.globalOverride !== undefined
      ? options.globalOverride
      : readGlobalOverride(),
  );
  if (fromGlobal) return fromGlobal;

  const env = options.env ?? readEnv();
  const fromPublic = normalize(env[BPMN_ENGINE_PUBLIC_ENV_VAR]);
  if (fromPublic) return fromPublic;

  const fromServer = normalize(env[BPMN_ENGINE_ENV_VAR]);
  if (fromServer) return fromServer;

  return BPMN_ENGINE_DEFAULT;
}

/** Short form for the normal case in the browser. */
export function bpmnEngine(explicit?: string | null): BpmnEngine {
  return resolveBpmnEngine(explicit != null ? { explicit } : {});
}

/**
 * Literal accesses — otherwise Next.js does not replace them in the client
 * bundle. Each is guarded on its own, because `process` only exists in the
 * browser as an inlined object and is missing entirely in some bundlings.
 */
function readEnv(): Readonly<Record<string, string | undefined>> {
  const out: Record<string, string | undefined> = {};
  try {
    out[BPMN_ENGINE_PUBLIC_ENV_VAR] =
      process.env.NEXT_PUBLIC_ARCTOS_BPMN_ENGINE;
    out[BPMN_ENGINE_ENV_VAR] = process.env.ARCTOS_BPMN_ENGINE;
  } catch {
    /* no `process` — then the default stays */
  }
  return out;
}

function readGlobalOverride(): string | undefined {
  try {
    return globalThis.__ARCTOS_BPMN_ENGINE__;
  } catch {
    return undefined;
  }
}

function readEngineFromUrl(url?: string | null): string | undefined {
  const href =
    url ??
    (typeof window !== "undefined" ? window.location?.href : undefined) ??
    undefined;
  if (!href) return undefined;
  try {
    return (
      new URL(href, "http://localhost").searchParams.get(
        BPMN_ENGINE_QUERY_PARAM,
      ) ?? undefined
    );
  } catch {
    return undefined;
  }
}
