// [OP-428] Mail body fragment, merged into ../de.ts and ../en.ts. Both
// objects must have the same keys and the same {placeholders} per key
// (packages/email/tests/messages.test.ts).

export const de = {
  risk_review_upcoming: {
    title: "Risikoüberprüfung steht an: {riskTitle}",
    message:
      "Das Risiko „{riskTitle}“ ist in {days} Tag(en) zur Überprüfung fällig (am {reviewDate}).",
  },
  ropa_review_upcoming: {
    title: "Überprüfung im Verarbeitungsverzeichnis: {ropaTitle}",
    message:
      "Die Verarbeitungstätigkeit „{ropaTitle}“ ist in {days} Tag(en) zur Überprüfung fällig (am {reviewDate}).",
  },
  signature_due: {
    title: "Unterschrift in {days} Tag(en) fällig: {documentTitle}",
    message:
      "Ihre Unterschrift unter „{documentTitle}“ ist bis zum {dueDate} fällig.",
  },
  signature_late: {
    title: "Unterschrift überfällig: {documentTitle}",
    message:
      "Ihre Unterschrift unter „{documentTitle}“ war bis zum {dueDate} fällig und ist nun überfällig.",
  },
  signature_request_escalation: {
    title: "Signaturanfrage überfällig: {documentTitle}",
    message:
      "Die Signaturanfrage zu „{documentTitle}“ war bis zum {dueDate} fällig – {pendingCount} von {totalCount} Unterschrift(en) stehen noch aus. Die Anfrage wird nicht automatisch storniert; bitte haken Sie bei den Unterzeichnenden nach oder stornieren Sie die Anfrage.",
  },
  sla_measurement_due: {
    title: "SLA-Messung fällig: {metricName}",
    message:
      "Für das SLA „{metricName}“ des Vertrags „{contractTitle}“ ist eine Messung fällig (Turnus: {frequency}). Bitte erfassen Sie die Daten des aktuellen Zeitraums.",
  },
  treatment_overdue_reminder: {
    title: "Maßnahme überfällig: {treatmentLabel}",
    message:
      "Die Behandlungsmaßnahme zum Risiko „{riskTitle}“ ist seit {days} Tag(en) überfällig (fällig am {dueDate}).",
  },
  vendor_reassessment_overdue: {
    title: "Neubewertung des Lieferanten überfällig: {vendorName}",
    message:
      "Die Bewertung des Lieferanten „{vendorName}“ (Stufe: {tier}) war am {dueDate} fällig und ist seit {days} Tag(en) überfällig. Bitte planen Sie eine Neubewertung ein.",
  },
  wb_acknowledge_deadline_approaching: {
    title:
      "Hinweisgebersystem: {caseNumber} – Frist für die Eingangsbestätigung läuft ab",
    message:
      "Die 7-Tage-Frist für die Eingangsbestätigung zu Fall {caseNumber} läuft bald ab. Frist: {deadline}.",
  },
  wb_response_deadline_approaching: {
    title:
      "Hinweisgebersystem: {caseNumber} – 3-Monats-Frist für die Rückmeldung läuft ab",
    message:
      "Die 3-Monats-Frist für die Rückmeldung zu Fall {caseNumber} läuft bald ab. Frist: {deadline}.",
  },
  wb_ack_deadline_breached: {
    title:
      "FRISTVERLETZUNG: {caseNumber} – 7-Tage-Frist für die Eingangsbestätigung überschritten",
    message:
      "Bei Fall {caseNumber} wurde die nach HinSchG vorgeschriebene 7-Tage-Frist für die Eingangsbestätigung überschritten. Bitte handeln Sie umgehend.",
  },
  wb_response_deadline_breached: {
    title:
      "FRISTVERLETZUNG: {caseNumber} – 3-Monats-Frist für die Rückmeldung überschritten",
    message:
      "Bei Fall {caseNumber} wurde die nach HinSchG vorgeschriebene 3-Monats-Frist für die Rückmeldung überschritten. Eine sofortige Eskalation ist erforderlich.",
  },
} as const;

export const en = {
  risk_review_upcoming: {
    title: "Risk review upcoming: {riskTitle}",
    message:
      'Risk "{riskTitle}" is due for review in {days} day(s) ({reviewDate}).',
  },
  ropa_review_upcoming: {
    title: "RoPA review upcoming: {ropaTitle}",
    message:
      'Processing activity "{ropaTitle}" is due for review in {days} day(s) ({reviewDate}).',
  },
  signature_due: {
    title: "Signature due in {days} day(s): {documentTitle}",
    message: "Your signature on '{documentTitle}' is due on {dueDate}.",
  },
  signature_late: {
    title: "Signature overdue: {documentTitle}",
    message:
      "Your signature on '{documentTitle}' was due on {dueDate} and is now overdue.",
  },
  signature_request_escalation: {
    title: "Signature request overdue: {documentTitle}",
    message:
      "Signature request '{documentTitle}' was due on {dueDate} — {pendingCount} of {totalCount} signature(s) still pending. The request is not cancelled automatically; please follow up with the signers or cancel it.",
  },
  sla_measurement_due: {
    title: "SLA measurement due: {metricName}",
    message:
      'SLA "{metricName}" for contract "{contractTitle}" needs a {frequency} measurement. Please submit the current period\'s data.',
  },
  treatment_overdue_reminder: {
    title: "Treatment overdue: {treatmentLabel}",
    message:
      'Treatment action for risk "{riskTitle}" is {days} day(s) overdue (due: {dueDate}).',
  },
  vendor_reassessment_overdue: {
    title: "Vendor reassessment overdue: {vendorName}",
    message:
      'Vendor "{vendorName}" ({tier}) assessment was due on {dueDate} ({days} days overdue). Please schedule a reassessment.',
  },
  wb_acknowledge_deadline_approaching: {
    title: "Whistleblowing: {caseNumber} — acknowledgment deadline approaching",
    message:
      "The 7-day acknowledgment deadline for case {caseNumber} is approaching. Deadline: {deadline}.",
  },
  wb_response_deadline_approaching: {
    title:
      "Whistleblowing: {caseNumber} — 3-month response deadline approaching",
    message:
      "The 3-month response deadline for case {caseNumber} is approaching. Deadline: {deadline}.",
  },
  wb_ack_deadline_breached: {
    title: "SLA BREACH: {caseNumber} — 7-day acknowledgment deadline exceeded",
    message:
      "Case {caseNumber} has exceeded the 7-day acknowledgment deadline required by HinSchG. Immediate action required.",
  },
  wb_response_deadline_breached: {
    title: "SLA BREACH: {caseNumber} — 3-month response deadline exceeded",
    message:
      "Case {caseNumber} has exceeded the 3-month response deadline required by HinSchG. Immediate escalation required.",
  },
} as const;
