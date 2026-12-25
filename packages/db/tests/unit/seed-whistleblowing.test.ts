// The whistleblowing demo seed encrypts its texts itself, in a script without
// dependencies (packages/db/sql/seed_demo_66_whistleblowing.mjs), because it
// also has to run in the container, which has Node and psql and nothing
// else. That makes a second implementation of the ciphertext format -- so
// this test reads the script's output with the application's own decrypt().
// If wb-crypto.ts changes its format, this fails instead of a tester finding
// four cases that cannot be opened.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { decrypt } from "../../../shared/src/wb-crypto";
import { GENERATED_DEMO_SEEDS } from "../../src/seed-demo";

const SQL_DIR = join(__dirname, "..", "..", "sql");
const FILE = "seed_demo_66_whistleblowing.mjs";
const KEY_HEX = "0f".repeat(32);

interface SeedModule {
  wbSeedKey: (env?: Record<string, string | undefined>) => Buffer | null;
  buildWhistleblowingSeedSql: (key: Buffer, keyId?: string) => string;
  REPORTS: Array<{ description: string; contactEmail: string | null }>;
  CASES: Array<{ resolution?: string }>;
  MESSAGES: Array<{ content: string }>;
}

async function load(): Promise<SeedModule> {
  return (await import(pathToFileURL(join(SQL_DIR, FILE)).href)) as SeedModule;
}

describe("whistleblowing demo seed", () => {
  const before = process.env.WB_ENCRYPTION_KEY;
  beforeEach(() => {
    process.env.WB_ENCRYPTION_KEY = KEY_HEX;
  });
  afterEach(() => {
    if (before === undefined) delete process.env.WB_ENCRYPTION_KEY;
    else process.env.WB_ENCRYPTION_KEY = before;
  });

  it("is run by the seed runner and by the container entrypoint", () => {
    expect(GENERATED_DEMO_SEEDS).toContain(FILE);
    const entrypoint = readFileSync(
      join(SQL_DIR, "..", "..", "..", "scripts", "docker-entrypoint.sh"),
      "utf8",
    );
    expect(entrypoint).toContain(FILE);
  });

  it("accepts only a 64-character hex key", async () => {
    const { wbSeedKey } = await load();
    expect(wbSeedKey({ WB_ENCRYPTION_KEY: KEY_HEX })).toHaveLength(32);
    expect(wbSeedKey({})).toBeNull();
    expect(wbSeedKey({ WB_ENCRYPTION_KEY: "too-short" })).toBeNull();
    expect(
      wbSeedKey({
        WB_ENCRYPTION_KEY:
          "generate-a-64-char-hex-key-here-do-not-use-in-production",
      }),
    ).toBeNull();
  });

  it("writes ciphertexts the application decrypts to the seeded texts", async () => {
    const mod = await load();
    const sql = mod.buildWhistleblowingSeedSql(Buffer.from(KEY_HEX, "hex"));
    const decrypted = [...sql.matchAll(/'(v2:[^']+)'/g)].map((m) =>
      decrypt(m[1] ?? ""),
    );

    const expected = [
      ...mod.REPORTS.map((r) => r.description),
      ...mod.REPORTS.flatMap((r) => (r.contactEmail ? [r.contactEmail] : [])),
      ...mod.CASES.flatMap((c) => (c.resolution ? [c.resolution] : [])),
      ...mod.MESSAGES.map((m) => m.content),
    ];
    expect(decrypted.length).toBe(expected.length);
    expect([...decrypted].sort()).toEqual([...expected].sort());
  });

  it("stores no report text, address, message or resolution in plain text", async () => {
    const mod = await load();
    const sql = mod.buildWhistleblowingSeedSql(Buffer.from(KEY_HEX, "hex"));
    for (const r of mod.REPORTS) {
      expect(sql).not.toContain(r.description.slice(0, 40));
      if (r.contactEmail) expect(sql).not.toContain(r.contactEmail);
    }
    for (const m of mod.MESSAGES) {
      expect(sql).not.toContain(m.content.slice(0, 40));
    }
    for (const c of mod.CASES) {
      if (c.resolution) expect(sql).not.toContain(c.resolution.slice(0, 40));
    }
  });

  it("seeds no mailbox token and grants roles in the demo organisation only", async () => {
    const mod = await load();
    const sql = mod.buildWhistleblowingSeedSql(Buffer.from(KEY_HEX, "hex"));
    expect(sql).not.toMatch(/insert\s+into\s+wb_anonymous_mailbox/i);
    const grants = [
      ...sql.matchAll(
        /INSERT INTO user_organization_role[^;]*?SELECT u\.id, '([0-9a-f-]+)', '([a-z_]+)'/g,
      ),
    ].map((m) => `${m[1]} ${m[2]}`);
    expect(grants).toEqual([
      "ccc4cc1c-4b09-499c-8420-ebd8da655cd7 whistleblowing_officer",
      "ccc4cc1c-4b09-499c-8420-ebd8da655cd7 whistleblowing_officer",
      "ccc4cc1c-4b09-499c-8420-ebd8da655cd7 ombudsperson",
    ]);
  });
});
