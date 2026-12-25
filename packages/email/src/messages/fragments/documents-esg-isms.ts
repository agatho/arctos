// [OP-428] Mail body fragment, merged into ../de.ts and ../en.ts. Both
// objects must have the same keys and the same {placeholders} per key
// (packages/email/tests/messages.test.ts).

export const de = {
  document_expiry_expired: {
    title: "Dokument abgelaufen: {documentTitle}",
    message:
      "Das Dokument „{documentTitle}“ hat sein Ablaufdatum ({expiresAt}) erreicht und wurde automatisch auf „abgelaufen“ gesetzt.",
  },
  document_review_reminder_overdue: {
    title: "Dokumentprüfung überfällig: {documentTitle}",
    message:
      "Die Prüfung des Dokuments „{documentTitle}“ war am {reviewDate} fällig und ist überfällig.",
  },
  document_review_reminder_due_soon: {
    title: "Dokumentprüfung in {days} Tag(en) fällig: {documentTitle}",
    message:
      "Das Dokument „{documentTitle}“ ist am {reviewDate} zur Prüfung fällig.",
  },
  dora_incident_initial_report_overdue: {
    title: "DORA: Erstmeldung für {incidentCode} überfällig",
    message:
      "Für den IKT-Vorfall „{title}“ ist die Erstmeldung (4-Stunden-Frist) überfällig. Fällig war sie am {deadline}.",
  },
  dsr_sla_deadline_approaching: {
    title: "Frist für Betroffenenanfrage läuft ab: {subjectName}",
    message:
      "Für die Betroffenenanfrage ({requestType}) von „{subjectName}“ verbleiben noch {days} Tag(e) bis zum Ablauf der 30-Tage-Frist nach DSGVO.",
  },
  esg_completeness_low: {
    title: "ESG-Bericht {year}: Vollständigkeit bei {completeness} %",
    message:
      "Der ESRS-Bericht für {year} ist derzeit zu {completeness} % vollständig, und die Berichtsfrist rückt näher. Bitte stellen Sie sicher, dass für alle Pflicht-Datenpunkte Messwerte erfasst sind.",
  },
  esg_target_at_risk: {
    title: "ESG-Ziel „{targetName}“ gefährdet",
    message:
      "Der Status des Ziels „{targetName}“ wurde auf „gefährdet“ geändert. Aktueller Wert: {currentValue}, erwartet: {expectedValue}, Zielwert: {targetValue}.",
  },
  esg_target_off_track: {
    title: "ESG-Ziel „{targetName}“ nicht auf Kurs",
    message:
      "Der Status des Ziels „{targetName}“ wurde auf „nicht auf Kurs“ geändert. Aktueller Wert: {currentValue}, erwartet: {expectedValue}, Zielwert: {targetValue}.",
  },
  evidence_freshness_never_tested: {
    title: "Nachweis wurde nie erhoben",
    message:
      "Für diesen Konnektor wurde noch nie ein Testergebnis erfasst. Konfiguriertes Höchstalter: {maxAgeDays} Tage.",
  },
  evidence_freshness_stale: {
    title: "Nachweis ist veraltet",
    message:
      "Der letzte Nachweis ist {days} Tag(e) alt; das konfigurierte Höchstalter beträgt {maxAgeDays} Tage.",
  },
  evidence_freshness_warning: {
    title: "Nachweis erreicht bald sein Höchstalter",
    message:
      "Der letzte Nachweis ist {days} Tag(e) alt; das konfigurierte Höchstalter beträgt {maxAgeDays} Tage.",
  },
  isms_cap_nc_overdue: {
    title: "ISMS-Nichtkonformität überfällig: {label}",
    message:
      "Seit {days} Tag(en) überfällig: Die Frist für Korrekturmaßnahmen nach ISO 27001 Kapitel 10 zur Nichtkonformität „{title}“ ist abgelaufen.",
  },
  isms_cap_nc_due_soon: {
    title: "ISMS-Nichtkonformität bald fällig: {label}",
    message:
      "Für die Nichtkonformität „{title}“ verbleiben noch {days} Tag(e) bis zum Fälligkeitsdatum.",
  },
  isms_cap_action_overdue: {
    title: "ISMS-Korrekturmaßnahme überfällig: {title}",
    message:
      "Seit {days} Tag(en) überfällig: Die Korrekturmaßnahme „{title}“ hat ihr Fälligkeitsdatum überschritten.",
  },
  isms_cap_action_due_soon: {
    title: "ISMS-Korrekturmaßnahme bald fällig: {title}",
    message:
      "Für die Korrekturmaßnahme „{title}“ verbleiben noch {days} Tag(e) bis zum Fälligkeitsdatum.",
  },
} as const;

export const en = {
  document_expiry_expired: {
    title: "Document expired: {documentTitle}",
    message:
      'Document "{documentTitle}" reached its expiry date ({expiresAt}) and was automatically set to expired.',
  },
  document_review_reminder_overdue: {
    title: "Document review overdue: {documentTitle}",
    message:
      'The review of document "{documentTitle}" was due on {reviewDate} and is now overdue.',
  },
  document_review_reminder_due_soon: {
    title: "Document review due in {days} day(s): {documentTitle}",
    message: 'Document "{documentTitle}" is due for review on {reviewDate}.',
  },
  dora_incident_initial_report_overdue: {
    title: "DORA: initial report overdue for {incidentCode}",
    message:
      'ICT incident "{title}" has an overdue initial report (4-hour deadline). It was due on {deadline}.',
  },
  dsr_sla_deadline_approaching: {
    title: "Data subject request deadline approaching: {subjectName}",
    message:
      'Data subject request ({requestType}) from "{subjectName}" has {days} day(s) left until the 30-day GDPR deadline.',
  },
  esg_completeness_low: {
    title: "ESG report {year}: {completeness}% complete",
    message:
      "The ESRS report for {year} is currently {completeness}% complete and the reporting deadline is approaching. Please make sure measurements are recorded for all mandatory datapoints.",
  },
  esg_target_at_risk: {
    title: 'ESG target "{targetName}" at risk',
    message:
      'Target "{targetName}" is now at risk. Current value: {currentValue}, expected: {expectedValue}, target: {targetValue}.',
  },
  esg_target_off_track: {
    title: 'ESG target "{targetName}" off track',
    message:
      'Target "{targetName}" is now off track. Current value: {currentValue}, expected: {expectedValue}, target: {targetValue}.',
  },
  evidence_freshness_never_tested: {
    title: "Evidence never collected",
    message:
      "No test result has ever been recorded for this connector. Configured maximum age: {maxAgeDays} days.",
  },
  evidence_freshness_stale: {
    title: "Evidence is stale",
    message:
      "The latest evidence is {days} day(s) old; the configured maximum is {maxAgeDays} days.",
  },
  evidence_freshness_warning: {
    title: "Evidence is approaching its maximum age",
    message:
      "The latest evidence is {days} day(s) old; the configured maximum is {maxAgeDays} days.",
  },
  isms_cap_nc_overdue: {
    title: "ISMS nonconformity overdue: {label}",
    message:
      'Overdue by {days} day(s): the ISO 27001 clause 10 corrective-action deadline for nonconformity "{title}" has passed.',
  },
  isms_cap_nc_due_soon: {
    title: "ISMS nonconformity due soon: {label}",
    message:
      'Nonconformity "{title}" has {days} day(s) left until its due date.',
  },
  isms_cap_action_overdue: {
    title: "ISMS corrective action overdue: {title}",
    message:
      'Overdue by {days} day(s): corrective action "{title}" has passed its due date.',
  },
  isms_cap_action_due_soon: {
    title: "ISMS corrective action due soon: {title}",
    message:
      'Corrective action "{title}" has {days} day(s) left until its due date.',
  },
} as const;
