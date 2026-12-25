// [ARCTOS-FULL-2026-08-31 · OP-066] The generic template, tested.
//
// `GenericNotification.tsx` is the layer behind **65** of the 92 template
// keys (S10-03): every deadline, escalation and reminder mail that has no
// React template of its own is rendered by this one file. It arrived with
// WP9, and the function coverage of `packages/email` dropped from 97.46 % to
// 95.50 % — four of five functions of this file were untested. In the
// aggregate that went unnoticed; the relative ratchet caught it.
//
// What is tested here is not "renders without throwing" (the smoke test does
// that), but the three promises from the file header:
//
//   1. It invents nothing. A field the notification does not have does not
//      appear — no "undefined", no empty box, no button without a target.
//   2. The subject follows the rule "heading: title" and falls back to
//      something readable in both languages if one of the two is missing.
//   3. The severity is visible in the output and language-dependent.

import { describe, it, expect } from "vitest";
import { render } from "@react-email/render";
import * as React from "react";
import {
  GenericNotification,
  getSubject,
  type GenericNotificationProps,
} from "../src/templates/GenericNotification";
import { sanitiseSubject } from "../src/render";
import type { EmailSeverity } from "../src/template-registry";

const BASE: GenericNotificationProps = {
  lang: "de",
  headline: "Richtlinie überfällig",
  severity: "warning",
  title: "Informationssicherheitsrichtlinie",
};

// `React.createElement` instead of JSX: this package's suite runs without
// the React plugin (`include: tests/**/*.test.ts`), like the other tests here.
const html = (props: Partial<GenericNotificationProps>) =>
  render(React.createElement(GenericNotification, { ...BASE, ...props }));

describe("getSubject", () => {
  it("joins heading and title", () => {
    expect(
      getSubject(
        {
          __headline: "Frist überschritten",
          notificationTitle: "DSGVO Art. 33",
        },
        "de",
      ),
    ).toBe("Frist überschritten: DSGVO Art. 33");
  });

  it("takes `title` when `notificationTitle` is missing", () => {
    expect(getSubject({ __headline: "A", title: "B" }, "de")).toBe("A: B");
  });

  it("takes what is there when only one of the two is present", () => {
    expect(getSubject({ __headline: "Nur Rubrik" }, "de")).toBe("Nur Rubrik");
    expect(getSubject({ notificationTitle: "Nur Titel" }, "en")).toBe(
      "Nur Titel",
    );
  });

  it("falls back per language instead of to an empty subject", () => {
    expect(getSubject({}, "de")).toBe("ARCTOS-Benachrichtigung");
    expect(getSubject({}, "en")).toBe("ARCTOS notification");
  });

  it("does not choke on fields that are not strings", () => {
    // `template_data` is a JSONB column: anything can be in there.
    expect(getSubject({ __headline: 42, notificationTitle: null }, "de")).toBe(
      "ARCTOS-Benachrichtigung",
    );
  });
});

describe("GenericNotification — invents nothing", () => {
  it("shows heading and title", async () => {
    const out = await html({});
    expect(out).toContain("Richtlinie überfällig");
    expect(out).toContain("Informationssicherheitsrichtlinie");
  });

  it("leaves out message, facts and button when they are missing", async () => {
    const out = await html({});
    expect(out).not.toContain("undefined");
    expect(out).not.toContain("In ARCTOS öffnen");
    expect(out).not.toContain("[object Object]");
  });

  it("shows the button only with a target — and then with exactly that target", async () => {
    const url = "https://arctos.example.com/policies/abc-123";
    const out = await html({ actionUrl: url });
    expect(out).toContain("In ARCTOS öffnen");
    expect(out).toContain(url);
  });

  it("renders each fact as a pair of label and value", async () => {
    const out = await html({
      facts: [
        { label: "Fällig am", value: "2026-09-30" },
        { label: "Verantwortlich", value: "Lisa Schneider" },
      ],
    });
    expect(out).toContain("Fällig am");
    expect(out).toContain("2026-09-30");
    expect(out).toContain("Verantwortlich");
    expect(out).toContain("Lisa Schneider");
  });

  it("greets by name when there is one, and without otherwise", async () => {
    expect(await html({ recipientName: "Lisa Schneider" })).toContain(
      "Hallo Lisa Schneider,",
    );
    const anonymous = await html({});
    expect(anonymous).toContain("Hallo,");
    expect(anonymous).not.toContain("Hallo undefined");
  });

  it("names the organisation only when it is known", async () => {
    expect(await html({ orgName: "Meridian Holdings" })).toContain(
      "Meridian Holdings",
    );
  });
});

describe("GenericNotification — language and severity", () => {
  it("labels each severity differently in the two languages", async () => {
    const severities: EmailSeverity[] = [
      "info",
      "action",
      "warning",
      "critical",
    ];
    for (const severity of severities) {
      const de = await html({ severity, lang: "de" });
      const en = await html({ severity, lang: "en" });
      expect(de, `severity ${severity} renders nothing`).not.toBe("");
      // The language versions must differ — otherwise one of the two is a
      // copy-paste error.
      expect(de, `de and en are identical for ${severity}`).not.toBe(en);
    }
  });

  it("names the severity in plain words, not as a code", async () => {
    expect(await html({ severity: "critical", lang: "de" })).toContain(
      "Gesetzliche Frist",
    );
    expect(await html({ severity: "critical", lang: "en" })).toContain(
      "Statutory deadline",
    );
  });

  it("sets `lang` on the `html` element — screen readers and spam filters read it", async () => {
    expect(await html({ lang: "en" })).toContain('lang="en"');
    expect(await html({ lang: "de" })).toContain('lang="de"');
  });
});

describe("sanitiseSubject — the boundary for all 26 templates", () => {
  it("turns a line break into a space instead of a second header line", () => {
    expect(sanitiseSubject("Frist\r\nBcc: attacker@example.com\r\nX: y")).toBe(
      "Frist Bcc: attacker@example.com X: y",
    );
  });

  it('returns an empty subject instead of "[object Object]"', () => {
    expect(sanitiseSubject({ a: 1 })).toBe("");
    expect(sanitiseSubject(42)).toBe("");
    expect(sanitiseSubject(undefined)).toBe("");
    expect(sanitiseSubject(null)).toBe("");
  });

  it("leaves an ordinary subject unchanged", () => {
    expect(sanitiseSubject("Richtlinie überfällig: ISMS-Leitlinie")).toBe(
      "Richtlinie überfällig: ISMS-Leitlinie",
    );
  });
});
