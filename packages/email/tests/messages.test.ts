import { describe, it, expect } from "vitest";
import { resolveBody, MAIL_BODY_KEYS } from "../src/messages";
import { renderMessage } from "../src/render";

describe("mail body catalogue (OP-224)", () => {
  it("has the same keys in both languages", async () => {
    const de = await import("../src/messages/de");
    const en = await import("../src/messages/en");
    expect(Object.keys(de.messages).sort()).toEqual(
      Object.keys(en.messages).sort(),
    );
  });

  it("renders a body in the requested language", () => {
    const deBody = resolveBody("breach_72h_warning", { hours: 12 }, "de");
    const enBody = resolveBody("breach_72h_warning", { hours: 12 }, "en");
    expect(deBody.title).not.toBe(enBody.title);
    expect(enBody.message).toContain("12");
  });

  it("substitutes every placeholder", () => {
    const body = resolveBody("breach_72h_warning", { hours: 3 }, "en");
    expect(body.message).not.toMatch(/\{\w+\}/);
  });

  // Deliberate, not a bug: a statutory deadline notice (GDPR Art. 33,
  // HinSchG §17) must still go out with an ugly gap rather than never leave
  // the queue because one param was missing. Do not change this to throw.
  it("leaves an unmatched placeholder verbatim instead of throwing", () => {
    expect(() => resolveBody("breach_72h_warning", {}, "en")).not.toThrow();
    const body = resolveBody("breach_72h_warning", {}, "en");
    expect(body.message).toContain("{hours}");
  });

  // The fallback is what lets ~45 crons migrate one at a time instead of all at
  // once. Without it this task would be a flag day.
  it("falls back to the stored strings when no bodyKey is given", async () => {
    const out = await renderMessage(
      "isms_cap_overdue",
      {
        notificationTitle: "Stored title",
        notificationMessage: "Stored message",
      },
      "en",
    );
    expect(out.html).toContain("Stored title");
  });

  it("prefers the bodyKey over the stored strings when both are present", async () => {
    const out = await renderMessage(
      "isms_cap_overdue",
      {
        notificationTitle: "Stored title",
        bodyKey: "breach_72h_warning",
        bodyParams: { hours: 5 },
      },
      "en",
    );
    expect(out.html).not.toContain("Stored title");
  });

  it("exposes the key list for the ratchet", () => {
    expect(MAIL_BODY_KEYS.length).toBeGreaterThan(0);
  });
});

describe("mail body catalogue placeholders (OP-428)", () => {
  it("uses the same placeholders in both languages for every key", async () => {
    const de = (await import("../src/messages/de")).messages as Record<
      string,
      { title: string; message: string }
    >;
    const en = (await import("../src/messages/en")).messages as Record<
      string,
      { title: string; message: string }
    >;
    const names = (s: string) =>
      [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const key of Object.keys(de)) {
      for (const part of ["title", "message"] as const) {
        expect(names(en[key]![part]), `${key}.${part}`).toEqual(
          names(de[key]![part]),
        );
      }
    }
  });
});
