// [OP-506 / OP-450] Timestamp params of notification bodies (`deadline72h`,
// `expiresAt`, a DORA `deadline` with a time) are shown in the
// organisation's time zone with the zone's name — across both DST changes —
// instead of as the stored ISO string. Calendar days stay zone-free.
import { describe, expect, it } from "vitest";
import { render } from "@react-email/render";
import * as React from "react";
import { localiseNotification, resolveBody } from "../src/messages";
import { GenericNotification } from "../src/templates/GenericNotification";

const breach = (deadline72h: string, locale: string, timeZone?: string) =>
  resolveBody(
    "breach_reported_dpo",
    { breachTitle: "Lost laptop", deadline72h },
    locale,
    timeZone,
  ).message;

describe("timestamp params in the organisation's time zone", () => {
  it("spring forward (29 March 2026): CET before, CEST after", () => {
    expect(breach("2026-03-29T00:30:00.000Z", "de", "Europe/Berlin")).toContain(
      "29.03.2026, 01:30 MEZ",
    );
    expect(breach("2026-03-29T01:30:00.000Z", "de", "Europe/Berlin")).toContain(
      "29.03.2026, 03:30 MESZ",
    );
  });

  it("fall back (25 October 2026): the repeated hour is told apart by the zone", () => {
    expect(breach("2026-10-25T00:30:00.000Z", "de", "Europe/Berlin")).toContain(
      "25.10.2026, 02:30 MESZ",
    );
    expect(breach("2026-10-25T01:30:00.000Z", "de", "Europe/Berlin")).toContain(
      "25.10.2026, 02:30 MEZ",
    );
  });

  it("formats in English and in another zone, across the day boundary", () => {
    const en = breach("2026-07-01T02:15:00.000Z", "en", "America/New_York");
    expect(en).toContain("06/30/2026");
    expect(en).toMatch(/10:15\sPM\sEDT/);
    expect(en).not.toContain("2026-07-01T02:15");
  });

  it("uses Europe/Berlin when no zone is given or the zone is invalid", () => {
    expect(breach("2026-01-15T12:00:00.000Z", "de")).toContain(
      "15.01.2026, 13:00 MEZ",
    );
    expect(breach("2026-01-15T12:00:00.000Z", "de", "Mars/Olympus")).toContain(
      "15.01.2026, 13:00 MEZ",
    );
  });

  it("leaves calendar days and unparseable values alone", () => {
    const day = resolveBody(
      "document_expiry_expired",
      { documentTitle: "Policy", expiresAt: "2026-03-29" },
      "de",
      "America/Los_Angeles",
    ).message;
    expect(day).toContain("(29.03.2026)");
    const odd = resolveBody(
      "document_expiry_expired",
      { documentTitle: "Policy", expiresAt: "soon" },
      "en",
      "Europe/Berlin",
    ).message;
    expect(odd).toContain("(soon)");
  });

  it("localiseNotification passes the zone through", () => {
    const row = {
      title: "t",
      message: "m",
      templateData: {
        bodyKey: "breach_reported_dpo",
        bodyParams: {
          breachTitle: "Lost laptop",
          deadline72h: "2026-03-29T01:30:00.000Z",
        },
      },
    };
    expect(localiseNotification(row, "de", "Europe/Berlin").message).toContain(
      "03:30 MESZ",
    );
    expect(localiseNotification(row, "de", "UTC").message).toContain(
      "01:30 UTC",
    );
  });

  it("the mail template renders the body in the zone it is given", async () => {
    const html = await render(
      React.createElement(GenericNotification, {
        lang: "de",
        headline: "Datenpanne",
        severity: "critical",
        title: "stored",
        bodyKey: "breach_reported_dpo",
        bodyParams: {
          breachTitle: "Lost laptop",
          deadline72h: "2026-10-25T01:30:00.000Z",
        },
        timeZone: "Europe/Berlin",
      }),
    );
    expect(html).toContain("25.10.2026, 02:30 MEZ");
  });
});
