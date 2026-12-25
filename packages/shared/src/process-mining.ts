// [OP-388] Event log parsing and basic process mining.
//
// POST /bpm/mining stored an import as "importing" and queued nothing; no
// event ever reached process_event and no analysis existed. These functions
// do the work synchronously: parse a CSV event log with a column mapping,
// and derive from the events what an analyst looks at first.

export interface MinedEvent {
  caseId: string;
  activity: string;
  timestamp: Date;
  resource: string | null;
}

interface ColumnMapping {
  caseId: string;
  activity: string;
  timestamp: string;
  resource?: string;
}

/** RFC 4180 CSV: quoted fields, doubled quotes, comma or semicolon. */
function parseCsvText(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0)
      ? ";"
      : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

type ParseResult =
  { ok: true; events: MinedEvent[] } | { ok: false; error: string };

/** Turns CSV text into events; the first row names the columns. */
export function parseEventLogCsv(
  text: string,
  mapping: ColumnMapping,
  maxEvents: number,
): ParseResult {
  const rows = parseCsvText(text);
  if (rows.length < 2) return { ok: false, error: "The log has no events" };
  const header = rows[0]!.map((h) => h.trim());
  const col = (name: string | undefined) =>
    name === undefined ? -1 : header.indexOf(name);
  const ci = col(mapping.caseId);
  const ai = col(mapping.activity);
  const ti = col(mapping.timestamp);
  const ri = col(mapping.resource);
  for (const [key, idx] of [
    [mapping.caseId, ci],
    [mapping.activity, ai],
    [mapping.timestamp, ti],
  ] as const) {
    if (idx < 0) return { ok: false, error: `Column "${key}" not found` };
  }
  if (mapping.resource !== undefined && ri < 0) {
    return { ok: false, error: `Column "${mapping.resource}" not found` };
  }
  if (rows.length - 1 > maxEvents) {
    return { ok: false, error: `More than ${maxEvents} events` };
  }
  const events: MinedEvent[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    const caseId = (row[ci] ?? "").trim();
    const activity = (row[ai] ?? "").trim();
    const ts = new Date((row[ti] ?? "").trim());
    if (!caseId || !activity) {
      return { ok: false, error: `Row ${r + 1}: case or activity missing` };
    }
    if (Number.isNaN(ts.getTime())) {
      return { ok: false, error: `Row ${r + 1}: timestamp not readable` };
    }
    events.push({
      caseId: caseId.slice(0, 200),
      activity: activity.slice(0, 500),
      timestamp: ts,
      resource: ri >= 0 ? (row[ri] ?? "").trim().slice(0, 200) || null : null,
    });
  }
  return { ok: true, events };
}

export interface MiningAnalysis {
  caseCount: number;
  eventCount: number;
  activities: Array<{ activity: string; count: number }>;
  variants: Array<{ trace: string[]; cases: number; share: number }>;
  throughput: { averageHours: number; medianHours: number; maxHours: number };
  edges: Array<{
    from: string;
    to: string;
    count: number;
    averageWaitHours: number;
  }>;
  bottleneck: { from: string; to: string; averageWaitHours: number } | null;
  rework: Array<{ activity: string; cases: number }>;
}

const hours = (ms: number) => Math.round((ms / 3_600_000) * 100) / 100;

/** Variants, throughput, direct-follows edges, waiting times and rework. */
export function analyseEventLog(
  events: Array<{ caseId: string; activity: string; timestamp: Date }>,
  topVariants = 10,
): MiningAnalysis {
  const cases = new Map<string, Array<{ activity: string; t: number }>>();
  for (const e of events) {
    const list = cases.get(e.caseId) ?? [];
    list.push({ activity: e.activity, t: e.timestamp.getTime() });
    cases.set(e.caseId, list);
  }

  const activityCount = new Map<string, number>();
  const variantCount = new Map<string, { trace: string[]; cases: number }>();
  const edgeStats = new Map<
    string,
    { from: string; to: string; count: number; wait: number }
  >();
  const reworkCases = new Map<string, number>();
  const durations: number[] = [];

  for (const list of cases.values()) {
    list.sort((a, b) => a.t - b.t);
    const trace = list.map((e) => e.activity);
    const key = trace.join("\u0001");
    const v = variantCount.get(key) ?? { trace, cases: 0 };
    v.cases++;
    variantCount.set(key, v);
    durations.push(list[list.length - 1]!.t - list[0]!.t);

    const seen = new Map<string, number>();
    for (const a of trace) {
      activityCount.set(a, (activityCount.get(a) ?? 0) + 1);
      seen.set(a, (seen.get(a) ?? 0) + 1);
    }
    for (const [a, n] of seen) {
      if (n > 1) reworkCases.set(a, (reworkCases.get(a) ?? 0) + 1);
    }
    for (let i = 1; i < list.length; i++) {
      const from = list[i - 1]!;
      const to = list[i]!;
      const k = `${from.activity}\u0001${to.activity}`;
      const s = edgeStats.get(k) ?? {
        from: from.activity,
        to: to.activity,
        count: 0,
        wait: 0,
      };
      s.count++;
      s.wait += to.t - from.t;
      edgeStats.set(k, s);
    }
  }

  const sorted = [...durations].sort((a, b) => a - b);
  const median =
    sorted.length === 0
      ? 0
      : sorted.length % 2
        ? sorted[(sorted.length - 1) / 2]!
        : (sorted[sorted.length / 2 - 1]! + sorted[sorted.length / 2]!) / 2;
  const edges = [...edgeStats.values()]
    .map((e) => ({
      from: e.from,
      to: e.to,
      count: e.count,
      averageWaitHours: hours(e.wait / e.count),
    }))
    .sort((a, b) => b.count - a.count || a.from.localeCompare(b.from));
  const worst = edges.reduce<(typeof edges)[number] | null>(
    (w, e) => (w === null || e.averageWaitHours > w.averageWaitHours ? e : w),
    null,
  );

  return {
    caseCount: cases.size,
    eventCount: events.length,
    activities: [...activityCount.entries()]
      .map(([activity, count]) => ({ activity, count }))
      .sort(
        (a, b) => b.count - a.count || a.activity.localeCompare(b.activity),
      ),
    variants: [...variantCount.values()]
      .sort((a, b) => b.cases - a.cases || a.trace.length - b.trace.length)
      .slice(0, topVariants)
      .map((v) => ({
        trace: v.trace,
        cases: v.cases,
        share: Math.round((v.cases / Math.max(cases.size, 1)) * 10000) / 100,
      })),
    throughput: {
      averageHours: hours(
        durations.reduce((s, d) => s + d, 0) / Math.max(durations.length, 1),
      ),
      medianHours: hours(median),
      maxHours: hours(sorted[sorted.length - 1] ?? 0),
    },
    edges,
    bottleneck: worst
      ? {
          from: worst.from,
          to: worst.to,
          averageWaitHours: worst.averageWaitHours,
        }
      : null,
    rework: [...reworkCases.entries()]
      .map(([activity, n]) => ({ activity, cases: n }))
      .sort((a, b) => b.cases - a.cases),
  };
}
