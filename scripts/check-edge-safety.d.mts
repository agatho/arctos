// [OP-290] Types for `check-edge-safety.mjs`, so the gate can be imported from
// a type-checked test instead of being asserted at arm's length.
//
// Without this, `packages/db/tests/unit/edge-safety.test.ts` fails the
// workspace type check with TS7016 ("implicitly has an 'any' type"), and the
// Type Check job short-circuits every job after it -- including the E2E job
// that is the whole point of the fix this gate guards.

/** A Node built-in specifier, in either the bare or the `node:` form. */
export declare function isBuiltin(spec: string): boolean;

/**
 * The static import specifiers of one file, minus the type-only ones.
 * Type-only imports are erased before bundling and cannot pull a runtime
 * module into the edge bundle.
 */
export declare function importsOf(file: string): string[];

/**
 * Resolve one specifier to a file within our own source: relative paths, the
 * `@/*` alias, and `@grc/*` workspace packages through their `exports` maps.
 * Returns null for bare third-party specifiers, which are not followed.
 */
export declare function resolveSpec(
  spec: string,
  fromFile: string,
): string | null;

/**
 * The shortest import chain from `entry` to a Node built-in, or null when the
 * graph reaches none. Breadth-first, so the chain reported is the shortest
 * route to the hazard rather than the first one found.
 */
export declare function findBuiltinChain(
  entry: string,
): { chain: string[]; spec: string } | null;

/**
 * The edge-runtime entry points: the middleware (or Next 16's `proxy.*`), plus
 * every file declaring `export const runtime = "edge"`.
 */
export declare function entryPoints(): string[];
