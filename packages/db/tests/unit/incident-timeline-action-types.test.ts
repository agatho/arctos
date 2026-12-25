/**
 * The action types of an incident timeline entry are named in four places
 * that nothing ties together: the CHECK constraint, the API validation, the
 * code that writes entries on its own (playbook engine, escalation cron) and
 * the labels. From migration 0125 until 0547 the constraint and the
 * application shared exactly one value, "other" -- every other entry a user
 * added was rejected by the database, and activating a playbook failed half
 * way. No test noticed, because each side was consistent with itself.
 *
 * This reads the sources instead of a database, so it runs in the unit tier.
 */
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { migrationOrder } from "../../src/migrate-all";

const ROOT = join(__dirname, "..", "..", "..", "..");
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), "utf-8");

/** First capture group of every match. */
function quoted(text: string, pattern: RegExp): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(pattern)) {
    if (m[1] !== undefined) out.push(m[1]);
  }
  return out;
}

/** Values of the newest migration that (re)defines ite_action_type_check. */
function constraintValues(): Set<string> {
  const dir = join(ROOT, "packages", "db", "drizzle");
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort(migrationOrder)
    .reverse();
  for (const f of files) {
    const sql = readFileSync(join(dir, f), "utf-8");
    const m = sql.match(
      /ADD CONSTRAINT ite_action_type_check\s+CHECK \(action_type IN \(([\s\S]*?)\)\)/,
    );
    if (m) {
      const body = (m[1] ?? "").replace(/--.*$/gm, "");
      return new Set(quoted(body, /'([a-z_]+)'/g));
    }
  }
  throw new Error("no migration defines ite_action_type_check");
}

/** Values of createIncidentTimelineEntrySchema.actionType. */
function schemaValues(): string[] {
  const src = read("packages", "shared", "src", "schemas", "isms.ts");
  const m = src.match(
    /createIncidentTimelineEntrySchema = z\.object\(\{\s*actionType: z\.enum\(\[([\s\S]*?)\]\)/,
  );
  if (!m) throw new Error("createIncidentTimelineEntrySchema not found");
  return quoted(m[1] ?? "", /"([a-z_]+)"/g);
}

/** Literal action types written by code that inserts entries itself. */
function writtenByCode(): string[] {
  const files = [
    ["apps", "web", "src", "lib", "playbook-engine.ts"],
    [
      "apps",
      "web",
      "src",
      "app",
      "api",
      "v1",
      "isms",
      "incidents",
      "[id]",
      "playbook",
      "abort",
      "route.ts",
    ],
    ["apps", "worker", "src", "crons", "playbook-phase-escalation.ts"],
  ];
  const found = new Set<string>();
  for (const f of files) {
    for (const v of quoted(read(...f), /actionType: "([a-z_]+)"/g)) {
      found.add(v);
    }
  }
  return [...found];
}

describe("incident timeline action types", () => {
  const allowed = constraintValues();

  it("the database accepts every type the API validation accepts", () => {
    const values = schemaValues();
    expect(values.length).toBeGreaterThan(1);
    expect(values.filter((v) => !allowed.has(v))).toEqual([]);
  });

  it("the database accepts every type the playbook code writes", () => {
    const values = writtenByCode();
    expect(values).toContain("playbook_activated");
    expect(values.filter((v) => !allowed.has(v))).toEqual([]);
  });

  it.each(["de", "en"])(
    "every type a user or the code can write has a %s label",
    (locale) => {
      const messages = JSON.parse(
        read("apps", "web", "messages", locale, "common.json"),
      ) as Record<string, unknown>;
      const labels = findKey(messages, "timelineActionTypes");
      expect(labels).toBeDefined();
      const missing = [...schemaValues(), ...writtenByCode()].filter(
        (v) => !(v in (labels as Record<string, string>)),
      );
      expect(missing).toEqual([]);
    },
  );
});

function findKey(
  node: unknown,
  key: string,
): Record<string, string> | undefined {
  if (!node || typeof node !== "object") return undefined;
  const obj = node as Record<string, unknown>;
  if (key in obj) return obj[key] as Record<string, string>;
  for (const v of Object.values(obj)) {
    const hit = findKey(v, key);
    if (hit) return hit;
  }
  return undefined;
}
