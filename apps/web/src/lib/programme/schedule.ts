// [OP-509] Due dates of a programme's steps when it is created from a
// template.
//
// Each step used to be due a number of days after the previous step of the
// SAME phase, whatever it depended on. Phases are planned one after another
// from their own durations, so a DO step could fall due before the PLAN step
// it requires: on the demo, the risk treatment plan (28.12.) before the risk
// analysis (02.02.) and the SoA draft (16.02.). A step now starts when its
// phase allows and all its prerequisites are due, whichever is later; a
// phase's window grows to its last step.

interface ScheduleStep {
  code: string;
  phaseCode: string;
  durationDays: number;
  prerequisiteCodes: string[];
}

interface SchedulePhase {
  code: string;
  durationDays: number;
}

interface Schedule {
  /** due date (YYYY-MM-DD) per step code */
  stepDue: Record<string, string>;
  /** planned window per phase code */
  phaseWindow: Record<string, { start: string; end: string }>;
}

export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const later = (a: string, b: string) => (a > b ? a : b);

/**
 * @param phases in template order
 * @param steps  in template order; a prerequisite may come later in the
 *               list, it is scheduled first
 */
export function scheduleProgramme(
  start: string,
  phases: SchedulePhase[],
  steps: ScheduleStep[],
): Schedule {
  const phaseWindow: Schedule["phaseWindow"] = {};
  let cursor = start;
  for (const p of phases) {
    phaseWindow[p.code] = {
      start: cursor,
      end: addDays(cursor, p.durationDays),
    };
    cursor = phaseWindow[p.code]!.end;
  }

  const byCode = new Map(steps.map((s) => [s.code, s]));
  const phaseCursor: Record<string, string> = Object.fromEntries(
    phases.map((p) => [p.code, phaseWindow[p.code]!.start]),
  );
  const stepDue: Record<string, string> = {};
  const visiting = new Set<string>();

  const schedule = (step: ScheduleStep): string => {
    const done = stepDue[step.code];
    if (done) return done;
    // A cycle in the template must not hang the creation of a programme;
    // the step then ignores the prerequisite that closes the cycle.
    visiting.add(step.code);
    let begin = phaseCursor[step.phaseCode] ?? start;
    for (const code of step.prerequisiteCodes) {
      const pre = byCode.get(code);
      if (!pre || visiting.has(code)) continue;
      begin = later(begin, schedule(pre));
    }
    visiting.delete(step.code);
    const due = addDays(begin, step.durationDays);
    stepDue[step.code] = due;
    phaseCursor[step.phaseCode] = later(
      phaseCursor[step.phaseCode] ?? start,
      due,
    );
    const window = phaseWindow[step.phaseCode];
    if (window) window.end = later(window.end, due);
    return due;
  };

  for (const s of steps) schedule(s);
  return { stepDue, phaseWindow };
}
