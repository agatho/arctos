// [OP-539] The privacy notice names no hosting provider and no supervisory
// authority the operator did not configure. Both used to have defaults: a
// real hosting provider (removed in OP-532, but still injected by the
// production compose file) and the authority of one federal state, which was
// the wrong authority for every operator outside it.

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { getPrivacyData, withPlaceholderText } from "@/lib/legal";

const KEYS = [
  "PRIVACY_HOSTING_LOCATION",
  "PRIVACY_SUPERVISORY_AUTHORITY",
] as const;

describe("OP-539 privacy notice defaults", () => {
  const saved: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const k of KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });

  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it("marks an unset supervisory authority and hosting location as not configured", () => {
    const p = withPlaceholderText(getPrivacyData(), "MARKER");
    expect(p.supervisoryAuthority).toBe("MARKER");
    expect(p.hostingLocation).toBe("MARKER");
  });

  it("treats a blank value as unset", () => {
    process.env.PRIVACY_SUPERVISORY_AUTHORITY = "   ";
    const p = withPlaceholderText(getPrivacyData(), "MARKER");
    expect(p.supervisoryAuthority).toBe("MARKER");
  });

  it("shows the configured supervisory authority and hosting location", () => {
    process.env.PRIVACY_SUPERVISORY_AUTHORITY =
      "Example Authority, Example City";
    process.env.PRIVACY_HOSTING_LOCATION = "Example Hosting, Example Country";
    const p = withPlaceholderText(getPrivacyData(), "MARKER");
    expect(p.supervisoryAuthority).toBe("Example Authority, Example City");
    expect(p.hostingLocation).toBe("Example Hosting, Example Country");
  });

  it("the production compose file injects no default for either variable", () => {
    const compose = readFileSync(
      join(process.cwd(), "../../docker-compose.production.yml"),
      "utf8",
    );
    for (const k of KEYS) {
      expect(compose).toContain(`${k}: \${${k}:-}`);
    }
  });
});
