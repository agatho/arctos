// [OP-515] Every calendar entry opens a page that exists. The calendar and
// its widget linked `/audit/:id`, `/findings/:id`, `/controls/tests/:id` and
// `/esg/reports/:id`, none of which had a page.

import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import {
  CALENDAR_ENTITY_TYPES,
  calendarEntityRoute,
  findingRoute,
} from "@/lib/calendar-entity-route";

const APP_DIR = join(__dirname, "../../app");

function subdirs(dir: string): string[] {
  return readdirSync(dir).filter((name) =>
    statSync(join(dir, name)).isDirectory(),
  );
}

/** Route groups `(name)` do not appear in the URL. */
const isGroup = (name: string) => /^\(.+\)$/.test(name);
/** `[param]`, not catch-all segments (none of the targets needs one). */
const isDynamic = (name: string) => /^\[[^.\]]+\]$/.test(name);

/** True when the App Router has a page.tsx for `segments` under `dir`. */
function hasPage(dir: string, segments: string[]): boolean {
  if (segments.length === 0 && existsSync(join(dir, "page.tsx"))) return true;
  const children = subdirs(dir);
  for (const child of children.filter(isGroup)) {
    if (hasPage(join(dir, child), segments)) return true;
  }
  if (segments.length === 0) return false;
  const [head, ...rest] = segments;
  if (children.includes(head) && hasPage(join(dir, head), rest)) return true;
  return children
    .filter(isDynamic)
    .some((child) => hasPage(join(dir, child), rest));
}

function pageExists(route: string): boolean {
  const path = route.split(/[?#]/)[0];
  return hasPage(APP_DIR, path.split("/").filter(Boolean));
}

const ID = "8d2f1c4e-3b6a-4f0e-9a51-2c7d9e0b1a34";

describe("calendarEntityRoute", () => {
  it.each(CALENDAR_ENTITY_TYPES)("opens an existing page for %s", (type) => {
    const route = calendarEntityRoute({
      entityType: type,
      entityId: ID,
      title: "2025",
    });
    expect(pageExists(route), route).toBe(true);
  });

  it("falls back to the calendar for unknown types", () => {
    expect(calendarEntityRoute({ entityType: "nope", entityId: ID })).toBe(
      "/calendar",
    );
  });

  it("opens the finding under /controls and the audit under executions", () => {
    expect(calendarEntityRoute({ entityType: "finding", entityId: ID })).toBe(
      `/controls/findings/${ID}`,
    );
    expect(calendarEntityRoute({ entityType: "audit", entityId: ID })).toBe(
      `/audit/executions/${ID}`,
    );
    expect(pageExists(findingRoute(ID))).toBe(true);
  });

  it("opens the ESG annual report of the reporting year", () => {
    expect(
      calendarEntityRoute({
        entityType: "esg_annual_report",
        entityId: ID,
        title: "2025",
      }),
    ).toBe("/esg/report/2025");
    expect(
      calendarEntityRoute({
        entityType: "esg_annual_report",
        entityId: ID,
        title: null,
      }),
    ).toBe("/esg/report");
  });

  it("the former dead targets really have no page", () => {
    // Guards the checker itself: if these existed the test above proves less.
    expect(pageExists(`/findings/${ID}`)).toBe(false);
    expect(pageExists(`/esg/reports/${ID}`)).toBe(false);
  });
});
