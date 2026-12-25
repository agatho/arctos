// [OP-396] Comparison of two assessment runs, control by control.
//
// GET /isms/soa/diff?fromRunId&toRunId answered 501 ("SoA is tenant-global,
// not versioned per run"). The statement of applicability itself is not
// versioned, but each run stores its control evaluations
// (assessment_control_eval: result and maturity per control and asset), and
// that is what changes from one run to the next.

const RANK: Record<string, number> = {
  ineffective: 1,
  partially_effective: 2,
  effective: 3,
};

interface Evaluation {
  controlId: string;
  assetId: string | null;
  result: string;
  currentMaturity: number | null;
  assessedAt: Date | string | null;
}

type Change =
  "improved" | "worsened" | "unchanged" | "changed" | "added" | "removed";

interface EvaluationChange {
  controlId: string;
  assetId: string | null;
  from: { result: string; maturity: number | null } | null;
  to: { result: string; maturity: number | null } | null;
  change: Change;
}

/** The latest evaluation per control and asset. */
function latest(evals: Evaluation[]): Map<string, Evaluation> {
  const out = new Map<string, Evaluation>();
  for (const e of evals) {
    const key = `${e.controlId}|${e.assetId ?? ""}`;
    const prev = out.get(key);
    const at = e.assessedAt ? new Date(e.assessedAt).getTime() : 0;
    const prevAt = prev?.assessedAt ? new Date(prev.assessedAt).getTime() : 0;
    if (!prev || at >= prevAt) out.set(key, e);
  }
  return out;
}

function classify(from: Evaluation, to: Evaluation): Change {
  const a = RANK[from.result];
  const b = RANK[to.result];
  if (a !== undefined && b !== undefined && a !== b) {
    return b > a ? "improved" : "worsened";
  }
  if (from.result !== to.result) {
    // not_applicable / not_evaluated on one side: a change without direction.
    return "changed";
  }
  const ma = from.currentMaturity;
  const mb = to.currentMaturity;
  if (ma !== null && mb !== null && ma !== mb) {
    return mb > ma ? "improved" : "worsened";
  }
  return "unchanged";
}

export function compareRunEvaluations(
  fromEvals: Evaluation[],
  toEvals: Evaluation[],
): {
  summary: Record<Change, number>;
  entries: EvaluationChange[];
} {
  const from = latest(fromEvals);
  const to = latest(toEvals);
  const summary: Record<Change, number> = {
    improved: 0,
    worsened: 0,
    unchanged: 0,
    changed: 0,
    added: 0,
    removed: 0,
  };
  const entries: EvaluationChange[] = [];
  const view = (e: Evaluation) => ({
    result: e.result,
    maturity: e.currentMaturity,
  });
  for (const key of new Set([...from.keys(), ...to.keys()])) {
    const f = from.get(key);
    const t = to.get(key);
    const base = (f ?? t)!;
    const change: Change = !f ? "added" : !t ? "removed" : classify(f, t);
    summary[change] += 1;
    entries.push({
      controlId: base.controlId,
      assetId: base.assetId,
      from: f ? view(f) : null,
      to: t ? view(t) : null,
      change,
    });
  }
  return { summary, entries };
}
