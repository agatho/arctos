// [OP-428] Mail body fragment, merged into ../de.ts and ../en.ts. Both
// objects must have the same keys and the same {placeholders} per key
// (packages/email/tests/messages.test.ts).

export const de = {
  ai_act_incident_deadline_overdue: {
    title: "AI Act Art. 73: Meldefrist überschritten",
    message:
      "Die Frist für die Meldung des KI-Vorfalls „{title}“ an die Marktüberwachungsbehörde (Art. 73) ist seit {hours} Stunden abgelaufen.",
  },
  ai_act_incident_deadline_due_soon: {
    title: "AI Act Art. 73: Meldefrist läuft ab",
    message:
      "Für den KI-Vorfall „{title}“ verbleiben noch {hours} Stunden bis zum Ablauf der Meldefrist an die Behörde nach Art. 73.",
  },
  audit_remediation_item_overdue: {
    title: "Korrektur seit {days} Tag(en) überfällig",
    message: "Nichtkonformität im Audit „{auditTitle}“: {question}",
  },
  audit_remediation_item_due_soon: {
    title: "Korrektur fällig in {days} Tag(en)",
    message: "Nichtkonformität im Audit „{auditTitle}“: {question}",
  },
  audit_remediation_finding_overdue: {
    title: "Feststellung seit {days} Tag(en) überfällig",
    message:
      "Feststellung „{title}“ (Schweregrad: {severity}) – Frist: {dueDate}",
  },
  audit_remediation_finding_due_soon: {
    title: "Behebung der Feststellung fällig in {days} Tag(en)",
    message:
      "Feststellung „{title}“ (Schweregrad: {severity}) – Frist: {dueDate}",
  },
  breach_72h_deadline_overdue: {
    title: "72-Stunden-Frist abgelaufen: {title}",
    message:
      "Die 72-Stunden-Frist zur Meldung der Datenschutzverletzung „{title}“ nach Art. 33 DSGVO ist abgelaufen.",
  },
  breach_72h_deadline_approaching: {
    title: "72-Stunden-Frist: {title}",
    message:
      "Für die Datenschutzverletzung „{title}“ verbleiben noch {hours} Stunde(n) bis zum Ablauf der 72-Stunden-Meldefrist gegenüber der Aufsichtsbehörde.",
  },
  calendar_digest_weekly_summary: {
    title: "Wochenübersicht: {count} Termin(e) diese Woche",
    message:
      "In Ihrem Compliance-Kalender sind für diese Woche {count} Termin(e) eingeplant.",
  },
  calendar_overdue_dsr: {
    title: "Überfällig: {title}",
    message:
      "Die Frist für diese Betroffenenanfrage ist abgelaufen und die Anfrage ist noch offen. Bitte handeln Sie umgehend.",
  },
  // [OP-508] The request type as a code, labelled in the reader's language.
  // calendar_overdue_dsr stays for notifications stored before; its {title}
  // carried "DSR: <code>".
  calendar_overdue_dsr_request: {
    title: "Betroffenenanfrage überfällig: {requestType}",
    message:
      "Die Frist für diese Betroffenenanfrage ist abgelaufen und die Anfrage ist noch offen. Bitte handeln Sie umgehend.",
  },
  calendar_overdue_breach: {
    title: "Dringend überfällig: {title}",
    message:
      "Die 72-Stunden-Frist zur Meldung der Datenschutzverletzung ist abgelaufen, ohne dass die Aufsichtsbehörde informiert wurde. Bitte eskalieren Sie sofort.",
  },
  calendar_overdue_finding: {
    title: "Überfällig: {title}",
    message:
      "Das Fälligkeitsdatum für die Behebung dieser Feststellung ist überschritten und sie ist noch offen.",
  },
  contract_expiry_auto_renewed: {
    title: "Vertrag automatisch verlängert: {contractTitle}",
    message:
      "Der Vertrag „{contractTitle}“ wurde automatisch bis zum {newExpDate} verlängert.",
  },
  contract_expiry_expired: {
    title: "Vertrag abgelaufen: {contractTitle}",
    message:
      "Der Vertrag „{contractTitle}“ ist zum {expirationDate} abgelaufen.",
  },
  contract_expiry_notice_period: {
    title: "Kündigungsfrist erreicht: {contractTitle}",
    message:
      "Für den Vertrag „{contractTitle}“ beginnt heute die Kündigungsfrist. Ablaufdatum: {expirationDate}. Kündigungsfrist: {noticeDays} Tage.",
  },
  dd_reminder_questionnaire_due: {
    title: "Erinnerung Due Diligence: {vendorName} – noch {days} Tag(e)",
    message:
      "Der Due-Diligence-Fragebogen für „{vendorName}“ ({supplierEmail}) ist in {days} Tag(en) fällig. Aktueller Bearbeitungsstand: {progress} %.",
  },
  // [OP-491] Template vendor_dd_clarification; {clarificationMessage} is the
  // reviewer's text; the new portal link is the mail's action button.
  dd_clarification_requested: {
    title:
      "Rückfrage von {requestingOrgName} zum Fragebogen „{questionnaireName}“",
    message:
      "{requestingOrgName} bittet Sie, Ihre Angaben für {vendorName} zu ergänzen: „{clarificationMessage}“ Der Fragebogen ist wieder geöffnet; Ihre bisherigen Antworten sind erhalten. Bitte reichen Sie ihn bis zum {deadline} erneut ein. Nutzen Sie dafür den Link in dieser E-Mail – der bisherige Link ist nicht mehr gültig. Kontakt: {contactEmail}",
  },
} as const;

export const en = {
  ai_act_incident_deadline_overdue: {
    title: "AI Act Art. 73: notification deadline missed",
    message:
      'The deadline for notifying the market surveillance authority of AI incident "{title}" (Art. 73) passed {hours} hours ago.',
  },
  ai_act_incident_deadline_due_soon: {
    title: "AI Act Art. 73: notification deadline approaching",
    message:
      'AI incident "{title}" has {hours} hours remaining until the Art. 73 authority notification deadline.',
  },
  audit_remediation_item_overdue: {
    title: "Remediation overdue by {days} day(s)",
    message: 'Nonconformity in audit "{auditTitle}": {question}',
  },
  audit_remediation_item_due_soon: {
    title: "Remediation due in {days} day(s)",
    message: 'Nonconformity in audit "{auditTitle}": {question}',
  },
  audit_remediation_finding_overdue: {
    title: "Finding overdue by {days} day(s)",
    message: 'Finding "{title}" (severity: {severity}) - due: {dueDate}',
  },
  audit_remediation_finding_due_soon: {
    title: "Finding remediation due in {days} day(s)",
    message: 'Finding "{title}" (severity: {severity}) - due: {dueDate}',
  },
  breach_72h_deadline_overdue: {
    title: "72-hour deadline expired: {title}",
    message:
      'The 72-hour GDPR Art. 33 notification deadline for breach "{title}" has expired.',
  },
  breach_72h_deadline_approaching: {
    title: "72-hour deadline: {title}",
    message:
      'Breach "{title}" has {hours} hour(s) remaining until the 72-hour supervisory authority notification deadline.',
  },
  calendar_digest_weekly_summary: {
    title: "Weekly calendar digest: {count} event(s) this week",
    message:
      "You have {count} compliance calendar event(s) scheduled this week.",
  },
  calendar_overdue_dsr: {
    title: "Overdue: {title}",
    message:
      "This data subject request has passed its deadline and is still open. Immediate action is required.",
  },
  calendar_overdue_dsr_request: {
    title: "Data subject request overdue: {requestType}",
    message:
      "This data subject request has passed its deadline and is still open. Immediate action is required.",
  },
  calendar_overdue_breach: {
    title: "Urgent, overdue: {title}",
    message:
      "The 72-hour breach notification deadline has passed without the supervisory authority being notified. This requires immediate escalation.",
  },
  calendar_overdue_finding: {
    title: "Overdue: {title}",
    message:
      "This finding has passed its remediation due date and is still open.",
  },
  contract_expiry_auto_renewed: {
    title: "Contract auto-renewed: {contractTitle}",
    message:
      'Contract "{contractTitle}" has been renewed automatically until {newExpDate}.',
  },
  contract_expiry_expired: {
    title: "Contract expired: {contractTitle}",
    message: 'Contract "{contractTitle}" expired as of {expirationDate}.',
  },
  contract_expiry_notice_period: {
    title: "Contract notice period reached: {contractTitle}",
    message:
      'Contract "{contractTitle}" reaches its notice period today. Expiration: {expirationDate}. Notice period: {noticeDays} days.',
  },
  dd_reminder_questionnaire_due: {
    title: "Due diligence reminder: {vendorName} - {days} day(s) remaining",
    message:
      'The due diligence questionnaire for "{vendorName}" ({supplierEmail}) is due in {days} day(s). Current progress: {progress}%.',
  },
  dd_clarification_requested: {
    title:
      'Clarification requested by {requestingOrgName} on "{questionnaireName}"',
    message:
      '{requestingOrgName} asks you to clarify your answers for {vendorName}: "{clarificationMessage}" The questionnaire has been reopened and your previous answers are kept. Please submit it again by {deadline}, using the link in this email - the previous link is no longer valid. Contact: {contactEmail}',
  },
} as const;
