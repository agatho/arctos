import { describe, it, expect, afterAll } from "vitest";
import postgres from "postgres";
import { requireRow } from "../helpers";

/**
 * [OP-461] audit_trigger() copied a record's name/title into
 * audit_log.entity_title (varchar(500)) without limiting it. A CVE whose
 * title is longer than 500 characters therefore failed to insert at all:
 * the trigger's own INSERT raised "value too long for type character
 * varying(500)" (147 times on the test server on 2026-10-26).
 */

const DATABASE_URL =
  process.env.DATABASE_URL ??
  "postgresql://grc:grc_dev_password@localhost:5432/grc_platform";

const client = postgres(DATABASE_URL, { max: 1 });
const cveId = `CVE-T-${Date.now() % 1e10}`;

afterAll(async () => {
  await client`DELETE FROM cve_feed_item WHERE cve_id = ${cveId}`;
  await client.end();
});

describe("[OP-461] audit trigger with a long title", () => {
  it("records the write and cuts the title to 500 characters", async () => {
    const title = "x".repeat(700);
    const row = requireRow(
      await client<{ id: string }[]>`
        INSERT INTO cve_feed_item (cve_id, source, title, published_at)
        VALUES (${cveId}, 'nvd', ${title}, now())
        RETURNING id`,
      "cve_feed_item",
    );
    const audit = requireRow(
      await client<{ entity_title: string }[]>`
        SELECT entity_title FROM audit_log
         WHERE entity_type = 'cve_feed_item' AND entity_id = ${row.id}
         ORDER BY created_at DESC LIMIT 1`,
      "audit_log",
    );
    expect(audit.entity_title).toBe(title.slice(0, 500));
  });
});
