// [OP-440] Pool sizes from the environment.
//
// Every web and worker process opens up to three postgres-js pools (base,
// request, lock). With the built-in sizes a process may hold 59 connections,
// and the test server runs four instances against ONE Postgres with
// max_connections = 100. Right after a deploy all four workers fire their
// crons together, and a burst of sidebar prefetches in one tenant then failed
// with "sorry, too many clients already" and answered 503.
//
// The defaults stay what they were, so a single-instance installation behaves
// exactly as before. deploy/update-all.sh gives tenant instances smaller pools.

const MAX_POOL_SIZE = 200;

/**
 * Reads a pool size from `env[name]`. An unset or empty variable yields
 * `fallback`. Anything that is not an integer between 1 and 200 also yields
 * `fallback`, with a warning: a typo in an env file must not take the
 * database layer down, nor silently open an unbounded pool.
 */
export function poolSize(
  env: Record<string, string | undefined>,
  name: string,
  fallback: number,
): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > MAX_POOL_SIZE) {
    console.warn(
      `[db] ${name}=${JSON.stringify(raw)} is not an integer between 1 and ` +
        `${MAX_POOL_SIZE}; using ${fallback}`,
    );
    return fallback;
  }
  return value;
}
