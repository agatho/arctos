import { describe, expect, it } from "vitest";
import { localiseNotification } from "@/lib/notification-text";

const row = (templateData: unknown) => ({
  id: "n1",
  title: "Stored title",
  message: "Stored message",
  templateData,
});

describe("localiseNotification (OP-428)", () => {
  it("renders a catalogue body in the reader's language", () => {
    const data = { bodyKey: "breach_72h_warning", bodyParams: { hours: 12 } };
    const de = localiseNotification(row(data), "de");
    const en = localiseNotification(row(data), "en");
    expect(de.title).toBe("Meldefrist nach Art. 33 DSGVO läuft");
    expect(en.title).toBe("GDPR Art. 33 notification deadline approaching");
    expect(en.message).toContain("12 hours");
    expect(en.id).toBe("n1");
  });

  it("keeps the stored strings without a known body key", () => {
    expect(localiseNotification(row({}), "de").title).toBe("Stored title");
    expect(localiseNotification(row(null), "de").title).toBe("Stored title");
    expect(
      localiseNotification(row({ bodyKey: "no_such_key" }), "de").title,
    ).toBe("Stored title");
  });

  it("ignores parameters that are not strings or numbers", () => {
    const out = localiseNotification(
      row({ bodyKey: "breach_72h_warning", bodyParams: { hours: { x: 1 } } }),
      "en",
    );
    expect(out.message).toContain("{hours}");
  });
});
