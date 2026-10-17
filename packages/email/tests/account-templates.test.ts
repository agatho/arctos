import { describe, it, expect } from "vitest";
import { GENERIC_TEMPLATES } from "../src/template-registry";
import { messages as de } from "../src/messages/de";
import { messages as en } from "../src/messages/en";
import { renderMessage } from "../src/render";

describe("account mail templates", () => {
  it("registers account_password_reset as a generic template", () => {
    const spec = (GENERIC_TEMPLATES as Record<string, unknown>)[
      "account_password_reset"
    ] as { severity: string; subject: { de: string; en: string } } | undefined;
    expect(spec).toBeDefined();
    expect(spec!.severity).toBe("action");
    expect(spec!.subject.de).toBeTruthy();
    expect(spec!.subject.en).toBeTruthy();
  });

  it("has the matching body key in both catalogues", () => {
    expect(de.account_password_reset).toBeDefined();
    expect(en.account_password_reset).toBeDefined();
  });

  it("substitutes {hours} and carries the action URL into both languages", async () => {
    for (const lang of ["de", "en"] as const) {
      // renderMessage is async; the plan's draft called it synchronously.
      const out = await renderMessage(
        "account_password_reset",
        {
          bodyKey: "account_password_reset",
          bodyParams: { hours: 1 },
          actionUrl: "https://example.test/reset-password/abc",
          recipientName: "Someone",
        },
        lang,
      );
      expect(out.subject).toBeTruthy();
      expect(out.html).toContain("https://example.test/reset-password/abc");
      expect(out.html).not.toContain("{hours}");
      expect(out.text).not.toContain("{hours}");
    }
  });
});

describe("user_invited carries the link whichever key supplies it", () => {
  // `user_invited` is a dedicated template whose component takes `acceptUrl`,
  // and every caller before OP-288 passed exactly that. `sendAccountMail`
  // passes `actionUrl`, the name the generic templates use, so the invitation
  // mail rendered with an EMPTY button: a link-shaped element pointing
  // nowhere, in the one mail whose entire purpose is the link. render.ts now
  // accepts either name. Nothing tested it, which is why it reached a commit.
  const data = {
    orgName: "Example Org",
    roleName: "viewer",
    inviterName: "Someone",
  };

  it.each([
    [
      "actionUrl",
      { ...data, actionUrl: "https://example.test/set-password/t" },
    ],
    [
      "acceptUrl",
      { ...data, acceptUrl: "https://example.test/set-password/t" },
    ],
  ])("renders the link from %s", async (_key, payload) => {
    for (const lang of ["de", "en"] as const) {
      const out = await renderMessage("user_invited", payload, lang);

      expect(out.html).toContain("https://example.test/set-password/t");
    }
  });

  it("does not emit an empty href when neither key is supplied", async () => {
    // The fallback is `""`, and `href=""` resolves to the current page, so a
    // recipient clicking it gets something that looks like it worked. This
    // asserts what an older caller that forgot the URL actually produces.
    const out = await renderMessage("user_invited", data, "en");

    expect(out.html).not.toContain('href=""');
  });
});
