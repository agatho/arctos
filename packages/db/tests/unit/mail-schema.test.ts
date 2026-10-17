import { describe, it, expect } from "vitest";
import { emailDelivery, emailSuppression } from "../../src/schema/mail";
import { getTableConfig } from "drizzle-orm/pg-core";

describe("mail schema", () => {
  it("makes org_id and user_id nullable — the point of OP-274", () => {
    const cols = getTableConfig(emailDelivery).columns;
    const orgId = cols.find((c) => c.name === "org_id");
    const userId = cols.find((c) => c.name === "user_id");
    expect(orgId?.notNull).toBe(false);
    expect(userId?.notNull).toBe(false);
  });

  it("requires a recipient, a template key and an idempotency key", () => {
    const cols = getTableConfig(emailDelivery).columns;
    for (const name of ["to_address", "template_key", "idempotency_key"]) {
      expect(cols.find((c) => c.name === name)?.notNull).toBe(true);
    }
  });

  it("exposes the suppression table", () => {
    expect(getTableConfig(emailSuppression).name).toBe("email_suppression");
  });
});
