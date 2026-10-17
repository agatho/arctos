// [OP-329] The failure handler inside `withEventsModule` must not be able to
// reject.
//
// Why this path and not the happy one
// -----------------------------------
// `apps/web/src/lib/entity-events.ts` opens with an absolute promise:
// emission "is strictly best-effort and can NEVER fail the request". Every
// exported helper keeps that promise the cheap way -- `void
// withEventsModule(...)` -- so no caller holds the promise and no caller can
// catch anything it throws. That makes the catch block the last line of
// defence, and until OP-329 the catch block itself called `log.error`
// unguarded.
//
// It fell over in CI run 38528230191: `TypeError: log.error is not a function`
// three times, exit code 1, while all 160 web test files and all 3 209 tests
// passed. One suite (`api/notification-triggers-multi-entity.test.ts`) mocks
// `@/lib/logger` with a `log` that carries only `withContext`, so the failure
// handler threw while handling a failure, and with nothing awaiting the
// promise the throw surfaced as an unhandled rejection. Eight web suites mock
// that module partially, so this was reachable from eight directions; it
// showed up in one run and not the next because the rejection has to land
// inside the runner's window to be counted.
//
// The tests below pin the contract rather than the implementation: drive the
// public `emitEntityCreated`, make the lazy `@grc/events` import fail, and
// assert that nothing escapes -- with a logger that is missing `error`, with
// one that works, and with one whose transport throws.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// Makes the lazy `await import("@grc/events")` inside withEventsModule reject,
// which is what puts us in the catch block in the first place.
vi.mock("@grc/events", () => {
  throw new Error("events module unavailable");
});

// `log.error` is swapped per test through a getter, so one mock covers all
// three logger shapes this module has to survive.
let loggerError: ((message: string, meta?: unknown) => void) | undefined;

vi.mock("@/lib/logger", () => ({
  log: {
    get error() {
      return loggerError;
    },
    withContext: () => ({
      info: () => {},
      warn: () => {},
      error: () => {},
      debug: () => {},
    }),
  },
}));

const params = {
  orgId: "11111111-1111-1111-1111-111111111111",
  entityType: "risk",
  entityId: "22222222-2222-2222-2222-222222222222",
  data: { title: "any" },
};

/** Let the fire-and-forget promise settle and any rejection be delivered. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("entity-events: the failure handler cannot reject", () => {
  let escaped: unknown[] = [];
  const collect = (err: unknown) => escaped.push(err);

  beforeEach(() => {
    escaped = [];
    process.on("unhandledRejection", collect);
  });

  afterEach(() => {
    process.off("unhandledRejection", collect);
    loggerError = undefined;
  });

  it("survives a logger without an error method -- the CI run 38528230191 shape", async () => {
    loggerError = undefined;

    const { emitEntityCreated } = await import("@/lib/entity-events");
    emitEntityCreated(params);
    await settle();

    expect(escaped).toEqual([]);
  });

  it("reports the skipped emission once when the logger works", async () => {
    const spy = vi.fn();
    loggerError = spy;

    const { emitEntityCreated } = await import("@/lib/entity-events");
    emitEntityCreated(params);
    await settle();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]?.[0]).toBe(
      "[entity-events] event emission skipped",
    );
    expect(escaped).toEqual([]);
  });

  it("survives a logger whose transport throws", async () => {
    loggerError = () => {
      throw new Error("log transport down");
    };

    const { emitEntityCreated } = await import("@/lib/entity-events");
    emitEntityCreated(params);
    await settle();

    expect(escaped).toEqual([]);
  });
});
