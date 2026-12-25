// [ARCTOS-FULL-2026-08-31 · Acceptance Wave 2] The shrinker.
//
// ── Why this file exists ─────────────────────────────────────────────
//
// `shrinkSequence` and the report formatters run **only when a property test
// fails**. The property tests are green — 0 of 3,000 sequences red — so this
// code has never been executed in a single green run. Measured: 12 of the 21
// functions in `src/verify/property.ts` without coverage, among them
// `shrinkSequence`, `simplifications`, `sameFailure`, `violationKey` and
// `formatFailure`.
//
// This is the same class this audit has found repeatedly, and here it is
// particularly expensive: the shrinker is the tool a developer relies on on
// exactly the day a property really breaks for the first time. If it is
// defective, the first real failure yields a wrong or useless minimal case —
// and the search starts from a ten-step sequence instead of from one step.
//
// ── Why a double and not the real engine ─────────────────────────────
//
// `shrinkSequence` takes the runner as a parameter. What is checked here is
// **the shrinking logic**, not the engine: which candidates it forms, when it
// accepts a failure as "the same", and whether it keeps to its attempt
// budget. A double that reports a known condition as a failure makes exactly
// these questions answerable — with the real engine they would not be,
// because there is no failure there to shrink.

import { describe, expect, it } from "vitest";
import {
  shrinkSequence,
  type SequenceFailure,
  type SequenceResult,
} from "../../src/verify/property";
import type { Operation } from "../../src/verify/operations";

// [ARCTOS-FULL-2026-08-31 · OP-011] `kind: "index"` does not exist.
// `CandidateKind` (src/verify/operations.ts) lists five values — `container`,
// `activity`, `flowNode`, `lane`, `removable` — and none of them is called
// that. The type checker had reported it since the file was created (Wave 2,
// c635a97); `npx tsc --noEmit` was therefore permanently red in this package,
// and so the gate could not see any subsequent error. What was fixed is the
// DEFECT, not the expectation: `flowNode` is the category in which a `move`
// actually resolves. It changes nothing about the test's behaviour —
// `shrinkSequence` never looks at the category — but it does change its
// meaningfulness.
const ref = (n: number) => ({ kind: "flowNode" as const, index: n });

const move = (n: number, dx: number, dy: number): Operation => ({
  kind: "move",
  target: ref(n),
  dx,
  dy,
});

const rename = (n: number, name: string): Operation => ({
  kind: "rename",
  target: ref(n),
  name,
});

const FAILURE: SequenceFailure = {
  step: 0,
  phase: "step",
  violations: [
    {
      id: "di-shape-bounds",
      message: "bounds missing",
      elementId: "Task_1",
    } as never,
  ],
  message: "bounds missing",
};

const ok = (ops: readonly Operation[]): SequenceResult => ({
  ok: true,
  trace: ops.map((operation, index) => ({
    index,
    operation,
    outcome: "applied" as const,
    resolved: [],
  })),
});

const red = (ops: readonly Operation[]): SequenceResult => ({
  ok: false,
  trace: ops.map((operation, index) => ({
    index,
    operation,
    outcome: "applied" as const,
    resolved: [`Task_${String(index)}`],
  })),
  failure: FAILURE,
});

/**
 * A runner that reports red exactly when the sequence contains a particular
 * operation. Counts its calls.
 */
function runnerWith(condition: (ops: readonly Operation[]) => boolean) {
  const seen: Operation[][] = [];
  const run = (ops: readonly Operation[]): Promise<SequenceResult> => {
    seen.push([...ops]);
    return Promise.resolve(condition(ops) ? red(ops) : ok(ops));
  };
  return { run, seen };
}

describe("shrinkSequence — the minimal case", () => {
  it("removes everything that does not carry the failure", async () => {
    // Ten operations, the failure depends solely on `rename(3, "boom")`.
    const ops: Operation[] = [
      move(0, 10, 10),
      move(1, 20, 0),
      rename(2, "irrelevant"),
      rename(3, "boom"),
      move(4, 5, 5),
      move(5, 0, 7),
      rename(6, "auch egal"),
      move(7, 1, 1),
      move(8, 2, 2),
      rename(9, "egal"),
    ];
    const { run } = runnerWith((cand) =>
      cand.some((o) => o.kind === "rename" && o.name === "boom"),
    );

    const result = await shrinkSequence(ops, FAILURE, run);

    expect(result.ops).toHaveLength(1);
    expect(result.ops[0]).toMatchObject({ kind: "rename", name: "boom" });
  });

  it("also halves the pick index while the failure persists", async () => {
    // Measured while writing this test: `rename(#3, "boom")` becomes
    // `rename(#1, "boom")`. That is intentional and justified in the code —
    // an index is resolved modulo the number of candidates, a smaller index
    // reads better and usually hits the same element. The test pins it down
    // because otherwise it looks like a defect of the shrinker: the report
    // names a different number than the run.
    const ops: Operation[] = [rename(3, "boom")];
    const { run } = runnerWith((cand) =>
      cand.some((o) => o.kind === "rename" && o.name === "boom"),
    );

    const result = await shrinkSequence(ops, FAILURE, run);

    expect(result.ops[0]).toMatchObject({
      kind: "rename",
      name: "boom",
      target: { kind: "flowNode", index: 1 },
    });
  });

  it("simplifies the remaining operation without losing the failure", async () => {
    // The failure depends on the operation, not on its numbers: then
    // `move(dx, dy)` must collapse to `move(0, 0)`. A report that names
    // `move(+137, -42)` although `move(0, 0)` suffices sends the reader
    // searching for a meaning the numbers do not have.
    const ops: Operation[] = [move(0, 137, -42)];
    const { run } = runnerWith((cand) =>
      cand.some((o) => o.kind === "move" && o.target.index === 0),
    );

    const result = await shrinkSequence(ops, FAILURE, run);

    expect(result.ops).toEqual([move(0, 0, 0)]);
  });

  it("keeps the number the failure depends on — and only that one", async () => {
    // The counter-check to the test above: here `dx` IS the cause. The
    // shrinker tries `(0,0)`, `(0,-42)` and `(137,0)` in turn; the first two
    // lose the failure, the third does not. So `dy` drops out and `dx` stays
    // — exactly the separation the report is meant to provide.
    const ops: Operation[] = [move(0, 137, -42)];
    const { run } = runnerWith((cand) =>
      cand.some((o) => o.kind === "move" && o.dx === 137),
    );

    const result = await shrinkSequence(ops, FAILURE, run);

    expect(result.ops).toEqual([move(0, 137, 0)]);
  });

  it("shortens a name to `a` when the name is arbitrary", async () => {
    const ops: Operation[] = [rename(0, "a very long name")];
    const { run } = runnerWith((cand) => cand.some((o) => o.kind === "rename"));

    const result = await shrinkSequence(ops, FAILURE, run);

    expect(result.ops).toEqual([rename(0, "a")]);
  });
});

describe("shrinkSequence — when a failure counts as the same one", () => {
  it("accepts a candidate only with an overlapping invariant code", async () => {
    // Otherwise the shrinker shrinks onto a DIFFERENT defect and the report
    // describes a sequence that does not trigger the reported failure at all.
    const ops: Operation[] = [move(0, 1, 1), rename(1, "boom")];
    const otherFailure: SequenceFailure = {
      ...FAILURE,
      violations: [
        { id: "flow-endpoints", message: "x", elementId: "F_1" } as never,
      ],
    };
    // EVERY candidate except the original sequence reports a DIFFERENT
    // finding. Distinguishing by length was not enough: simplifying individual
    // operations leaves the length unchanged.
    const original = JSON.stringify(ops);
    const run = (cand: readonly Operation[]): Promise<SequenceResult> =>
      Promise.resolve(
        JSON.stringify(cand) === original
          ? red(cand)
          : { ...red(cand), failure: otherFailure },
      );

    const result = await shrinkSequence(ops, FAILURE, run);

    // No candidate carried the same finding, so the sequence stays unshortened.
    expect(result.ops).toEqual(ops);
  });

  it("uses the phase as the code when a failure carries no invariant", async () => {
    // `violationIds` then falls back to `phase:<phase>`. Without this
    // fallback the identifier set would be empty, `sameFailure` always false,
    // and an export failure could never be shrunk.
    const withoutInvariant: SequenceFailure = {
      step: -1,
      phase: "export",
      violations: [],
      message: "export failed",
    };
    const ops: Operation[] = [move(0, 1, 1), move(1, 2, 2), move(2, 3, 3)];
    const run = (cand: readonly Operation[]): Promise<SequenceResult> =>
      Promise.resolve(
        cand.some((o) => o.kind === "move" && o.target.index === 2)
          ? { ...red(cand), failure: withoutInvariant }
          : ok(cand),
      );

    const result = await shrinkSequence(ops, withoutInvariant, run);

    expect(result.ops).toHaveLength(1);
    expect(result.ops[0]).toMatchObject({ kind: "move", target: ref(2) });
  });
});

describe("shrinkSequence — the edges", () => {
  it("keeps to the attempt budget", async () => {
    const ops: Operation[] = Array.from({ length: 20 }, (_, i) =>
      move(i, i + 1, i + 1),
    );
    const { run, seen } = runnerWith(() => true);

    const result = await shrinkSequence(ops, FAILURE, run, 5);

    // A shrink run without an upper bound can, with an expensive runner, take
    // longer than the test run that triggered it.
    expect(result.attempts).toBeLessThanOrEqual(5);
    // One final run for resolving the identifiers is added on top.
    expect(seen.length).toBeLessThanOrEqual(6);
  });

  it("returns a one-element sequence unchanged", async () => {
    const ops: Operation[] = [{ kind: "undo" }];
    const { run } = runnerWith(() => true);

    const result = await shrinkSequence(ops, FAILURE, run);

    expect(result.ops).toEqual(ops);
  });

  it("does not shrink to the empty sequence even if the runner allowed it", async () => {
    // "An empty sequence fails" would be the shortest answer and the most
    // useless one: it describes no path to the defect.
    const ops: Operation[] = [move(0, 1, 1), move(1, 2, 2)];
    const { run } = runnerWith(() => true);

    const result = await shrinkSequence(ops, FAILURE, run);

    expect(result.ops.length).toBeGreaterThan(0);
  });

  it("returns the trace of the shrunk run, not that of the original", async () => {
    // The report takes the real element identifiers from it. A trace of the
    // original run would name elements that do not occur in the shrunk
    // sequence at all.
    const ops: Operation[] = [move(0, 1, 1), rename(1, "boom"), move(2, 3, 3)];
    const { run } = runnerWith((cand) => cand.some((o) => o.kind === "rename"));

    const result = await shrinkSequence(ops, FAILURE, run);

    expect(result.trace).toHaveLength(result.ops.length);
    expect(result.attempts).toBeGreaterThan(0);
  });
});
