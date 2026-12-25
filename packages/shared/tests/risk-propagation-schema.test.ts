// The "add relationship" dialog of /erm/risks/propagation posted
// `sourceOrgId: "current"` with the comment "will be set server-side". The
// schema demanded a GUID, so every save answered 422 and the dialog stayed
// open without a word. The source is now optional and the route fills it
// from the session.

import { describe, it, expect } from "vitest";
import * as fs from "fs";
import * as path from "path";
import { createOrgRelationshipSchema } from "../src/schemas/risk-propagation";

const TARGET = "0b9b6c0e-6f0a-4d43-9a43-0a1c5a8f7b11";
const SOURCE = "ccc4cc1c-4b09-499c-8420-ebd8da655cd7";

describe("createOrgRelationshipSchema", () => {
  it("accepts a relationship without a source organisation", () => {
    const parsed = createOrgRelationshipSchema.safeParse({
      targetOrgId: TARGET,
      relationshipType: "shared_it",
      strength: 50,
    });
    expect(parsed.success).toBe(true);
  });

  it("still accepts an explicit source organisation", () => {
    const parsed = createOrgRelationshipSchema.safeParse({
      sourceOrgId: SOURCE,
      targetOrgId: TARGET,
      relationshipType: "data_flow",
      strength: 80,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects a placeholder in place of an id", () => {
    const parsed = createOrgRelationshipSchema.safeParse({
      sourceOrgId: "current",
      targetOrgId: TARGET,
      relationshipType: "shared_it",
      strength: 50,
    });
    expect(parsed.success).toBe(false);
  });
});

describe("propagation page", () => {
  const page = fs.readFileSync(
    path.resolve(
      __dirname,
      "../../..",
      "apps/web/src/app/(dashboard)/erm/risks/propagation/page.tsx",
    ),
    "utf8",
  );

  it("does not send a placeholder as the source organisation", () => {
    expect(page).not.toMatch(/sourceOrgId:\s*"current"/);
  });

  it("tells the user when saving failed", () => {
    expect(page).toContain('t("saveFailed")');
  });
});
