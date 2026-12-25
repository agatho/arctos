// [OP-388] Event log parsing and process mining analysis.

import { describe, it, expect } from "vitest";
import { analyseEventLog, parseEventLogCsv } from "../src/process-mining";

const mapping = { caseId: "case", activity: "step", timestamp: "at" };

describe("parseEventLogCsv (OP-388)", () => {
  it("reads quoted fields, semicolons and the mapped columns", () => {
    const csv = [
      "case;step;at;who",
      '1;"Check order; manual";2026-10-01T08:00:00Z;Anna',
      "1;Ship;2026-10-01T10:00:00Z;Ben",
    ].join("\n");
    const r = parseEventLogCsv(csv, { ...mapping, resource: "who" }, 10);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.events).toHaveLength(2);
    expect(r.events[0]).toMatchObject({
      caseId: "1",
      activity: "Check order; manual",
      resource: "Anna",
    });
  });

  it("refuses unknown columns, unreadable timestamps and too many rows", () => {
    expect(parseEventLogCsv("case,step\n1,a", mapping, 10)).toMatchObject({
      ok: false,
      error: 'Column "at" not found',
    });
    expect(
      parseEventLogCsv("case,step,at\n1,a,yesterday", mapping, 10),
    ).toMatchObject({ ok: false, error: "Row 2: timestamp not readable" });
    expect(
      parseEventLogCsv(
        "case,step,at\n1,a,2026-01-01\n2,a,2026-01-01",
        mapping,
        1,
      ),
    ).toMatchObject({ ok: false });
  });
});

describe("analyseEventLog (OP-388)", () => {
  const e = (caseId: string, activity: string, iso: string) => ({
    caseId,
    activity,
    timestamp: new Date(iso),
  });
  const events = [
    // case 1: A -> B -> C, 4 h
    e("1", "A", "2026-10-01T08:00:00Z"),
    e("1", "B", "2026-10-01T09:00:00Z"),
    e("1", "C", "2026-10-01T12:00:00Z"),
    // case 2: same variant, 2 h (events out of order on purpose)
    e("2", "C", "2026-10-02T10:00:00Z"),
    e("2", "A", "2026-10-02T08:00:00Z"),
    e("2", "B", "2026-10-02T09:00:00Z"),
    // case 3: rework on B, 10 h
    e("3", "A", "2026-10-03T08:00:00Z"),
    e("3", "B", "2026-10-03T09:00:00Z"),
    e("3", "B", "2026-10-03T13:00:00Z"),
    e("3", "C", "2026-10-03T18:00:00Z"),
  ];
  const a = analyseEventLog(events);

  it("groups cases into variants, most frequent first", () => {
    expect(a.caseCount).toBe(3);
    expect(a.eventCount).toBe(10);
    expect(a.variants[0]).toEqual({
      trace: ["A", "B", "C"],
      cases: 2,
      share: 66.67,
    });
    expect(a.variants[1]!.trace).toEqual(["A", "B", "B", "C"]);
  });

  it("measures throughput per case", () => {
    expect(a.throughput).toEqual({
      averageHours: 5.33,
      medianHours: 4,
      maxHours: 10,
    });
  });

  it("finds the direct-follows edges, the longest wait and rework", () => {
    const bc = a.edges.find((x) => x.from === "B" && x.to === "C")!;
    // waits 3 h, 1 h and 5 h
    expect(bc).toMatchObject({ count: 3, averageWaitHours: 3 });
    expect(a.bottleneck).toEqual({ from: "B", to: "B", averageWaitHours: 4 });
    expect(a.rework).toEqual([{ activity: "B", cases: 1 }]);
  });
});
