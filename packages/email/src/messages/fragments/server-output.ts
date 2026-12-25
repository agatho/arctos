// [OP-497] Mail body fragment, merged into ../de.ts and ../en.ts. Both
// objects must have the same keys and the same {placeholders} per key
// (packages/email/tests/messages.test.ts).
//
// Notifications whose text still depended on the writer: an evidence request
// without a due date rendered "Frist: -", and the FAIR appetite check wrote an
// English sentence with amounts formatted in German. Amounts (`aleEur`,
// `thresholdEur`) and the risk category are formatted per reader in
// `resolveBody`.

export const de = {
  evidence_request_assigned_undated: {
    title: "Nachweis angefordert: {requestTitle}",
    message: "Bitte stellen Sie einen Nachweis für „{requestTitle}“ bereit.",
  },
  evidence_request_reminder_undated: {
    title: "Erinnerung: Nachweis angefordert – {requestTitle}",
    message: "Der Nachweis für „{requestTitle}“ steht noch aus.",
  },
  fair_ale_breach: {
    title: "FAIR-ALE über dem Risikoappetit: {riskTitle}",
    message:
      "Der erwartete Jahresschaden (ALE, P50) von {aleEur} überschreitet den Schwellenwert von {thresholdEur} für die Kategorie {riskCategory}.",
  },
} as const;

export const en = {
  evidence_request_assigned_undated: {
    title: "Evidence requested: {requestTitle}",
    message: "Please provide evidence for '{requestTitle}'.",
  },
  evidence_request_reminder_undated: {
    title: "Reminder: evidence requested — {requestTitle}",
    message: "Evidence for '{requestTitle}' is still outstanding.",
  },
  fair_ale_breach: {
    title: "FAIR ALE above risk appetite: {riskTitle}",
    message:
      "The annualised loss expectancy (ALE, P50) of {aleEur} exceeds the threshold of {thresholdEur} for the category {riskCategory}.",
  },
} as const;
