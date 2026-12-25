// [OP-497] The language rule for server-generated output.
import { describe, it, expect, vi, beforeEach } from "vitest";

const rows: Record<string, Array<{ language: string | null }>> = {
  user: [],
  organization: [],
};
const queried: string[] = [];

vi.mock("@grc/db", () => {
  const table = (name: string) => ({
    __name: name,
    id: `${name}.id`,
    language: `${name}.language`,
    defaultLanguage: `${name}.default_language`,
  });
  return {
    user: table("user"),
    organization: table("organization"),
    db: {
      select: () => ({
        from: (t: { __name: string }) => ({
          where: () => ({
            limit: async () => {
              queried.push(t.__name);
              return rows[t.__name];
            },
          }),
        }),
      }),
    },
  };
});

import {
  pickOutputLocale,
  recipientLocale,
  requestedLang,
  resolveOutputLocale,
} from "@/lib/output-locale";

const ctx = { userId: "u-1", orgId: "o-1" };

beforeEach(() => {
  rows.user = [];
  rows.organization = [];
  queried.length = 0;
});

describe("pickOutputLocale", () => {
  it("takes the first supported candidate, region variants included", () => {
    expect(pickOutputLocale(null, "fr", "en-GB", "de")).toBe("en");
    expect(pickOutputLocale("DE")).toBe("de");
  });

  it("falls back to German when nothing matches", () => {
    expect(pickOutputLocale()).toBe("de");
    expect(pickOutputLocale(undefined, "", "xx")).toBe("de");
  });
});

describe("requestedLang", () => {
  it("reads the lang parameter from a request, URL or search params", () => {
    expect(requestedLang(new Request("http://x/api?lang=en"))).toBe("en");
    expect(requestedLang(new URL("http://x/api?lang=de"))).toBe("de");
    expect(requestedLang(new URLSearchParams("a=1"))).toBeNull();
    expect(requestedLang(null)).toBeNull();
  });
});

describe("resolveOutputLocale", () => {
  it("uses the lang parameter without a database read", async () => {
    rows.user = [{ language: "de" }];
    const locale = await resolveOutputLocale(
      new Request("http://x/api/v1/risks/export?lang=en"),
      ctx,
    );
    expect(locale).toBe("en");
    expect(queried).toEqual([]);
  });

  it("ignores an unsupported lang and uses the user's stored language", async () => {
    rows.user = [{ language: "en" }];
    const locale = await resolveOutputLocale(
      new Request("http://x/api?lang=fr"),
      ctx,
    );
    expect(locale).toBe("en");
    expect(queried).toEqual(["user"]);
  });

  it("falls back to the organisation default, then German", async () => {
    rows.user = [];
    rows.organization = [{ language: "en" }];
    expect(await resolveOutputLocale(new Request("http://x/api"), ctx)).toBe(
      "en",
    );
    rows.organization = [];
    expect(await resolveOutputLocale(new Request("http://x/api"), ctx)).toBe(
      "de",
    );
  });
});

describe("recipientLocale", () => {
  it("is the recipient's stored language, never a request parameter", async () => {
    rows.user = [{ language: "en" }];
    expect(await recipientLocale("u-2", "o-1")).toBe("en");
    rows.user = [{ language: null }];
    rows.organization = [{ language: "de" }];
    expect(await recipientLocale("u-2", "o-1")).toBe("de");
  });
});
