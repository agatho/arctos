// [OP-444] Mail body fragment, merged into ../de.ts and ../en.ts. Both
// objects must have the same keys and the same {placeholders} per key
// (packages/email/tests/messages.test.ts).
//
// The crons in apps/worker/src/crons/module-background-processes.ts,
// kri-overdue-alert.ts and overdue-tasks.ts stored English text only, so a
// German recipient read "ISMS management review due" in the app and in the
// mail. Conditional texts (due / overdue, never done) have a key each.

export const de = {
  kri_threshold_breach: {
    title: "KRI im roten Bereich: {kriName}",
    message:
      "Der Indikator „{kriName}“ des Risikos „{riskTitle}“ steht bei {value} und hat seinen roten Schwellenwert ({threshold}) erreicht oder überschritten.",
  },
  control_test_due: {
    title: "Kontrolltest fällig: {controlTitle}",
    message: "Der Test von „{controlTitle}“ ist für den {testDate} geplant.",
  },
  control_test_overdue: {
    title: "Kontrolltest überfällig: {controlTitle}",
    message:
      "Der Test von „{controlTitle}“ war für den {testDate} geplant und wurde nicht begonnen.",
  },
  isms_management_review_due: {
    title: "ISMS-Managementbewertung fällig",
    message:
      "Die letzte abgeschlossene Managementbewertung stammt vom {lastDate}. ISO 27001 Abschnitt 9.3 verlangt sie in geplanten Abständen, mindestens einmal im Jahr.",
  },
  isms_management_review_none: {
    title: "ISMS-Managementbewertung fällig",
    message:
      "Es wurde noch keine Managementbewertung abgeschlossen. ISO 27001 Abschnitt 9.3 verlangt sie in geplanten Abständen, mindestens einmal im Jahr.",
  },
  bcp_test_due: {
    title: "Test des Notfallplans fällig: {planTitle}",
    message:
      "Der Plan „{planTitle}“ wurde zuletzt am {lastTestedDate} getestet; er soll mindestens einmal im Jahr geübt werden (ISO 22301 Abschnitt 8.5).",
  },
  bcp_test_never: {
    title: "Test des Notfallplans fällig: {planTitle}",
    message:
      "Der Plan „{planTitle}“ wurde noch nie getestet (ISO 22301 Abschnitt 8.5).",
  },
  exercise_upcoming: {
    title: "Übung steht an: {exerciseTitle}",
    message: "Die Übung „{exerciseTitle}“ ist für den {plannedDate} geplant.",
  },
  dpia_review_due: {
    title: "DSFA-Überprüfung fällig: {dpiaTitle}",
    message:
      "Die DSFA „{dpiaTitle}“ ist am {reviewDate} zur Überprüfung fällig (Art. 35 Abs. 11 DSGVO).",
  },
  dpia_review_overdue: {
    title: "DSFA-Überprüfung überfällig: {dpiaTitle}",
    message:
      "Die DSFA „{dpiaTitle}“ war am {reviewDate} zur Überprüfung fällig (Art. 35 Abs. 11 DSGVO).",
  },
  consent_validity_review_due: {
    title: "Wirksamkeit der Einwilligung prüfen: {consentName}",
    message:
      "Die Wirksamkeit der Einwilligung „{consentName}“ (freiwillig, bestimmt, informiert, unmissverständlich; Art. 7 DSGVO) wurde zuletzt am {assessedDate} geprüft.",
  },
  consent_validity_never_assessed: {
    title: "Wirksamkeit der Einwilligung prüfen: {consentName}",
    message:
      "Die Wirksamkeit der Einwilligung „{consentName}“ (freiwillig, bestimmt, informiert, unmissverständlich; Art. 7 DSGVO) wurde noch nie geprüft, obwohl Einwilligungen aktiv sind.",
  },
  audit_starts_soon: {
    title: "Audit beginnt bald: {auditTitle}",
    message: "Das Audit „{auditTitle}“ soll am {plannedStart} beginnen.",
  },
  audit_not_started: {
    title: "Audit nicht begonnen: {auditTitle}",
    message:
      "Das Audit „{auditTitle}“ sollte am {plannedStart} beginnen und steht noch auf „geplant“.",
  },
  kri_measurement_overdue: {
    title: "KRI-Messung überfällig: {kriName}",
    message:
      "Der KRI „{kriName}“ ({frequency}) wurde seit {days} Tag(en) nicht gemessen.",
  },
  kri_never_measured: {
    title: "KRI-Messung überfällig: {kriName}",
    message: "Der KRI „{kriName}“ ({frequency}) wurde noch nie gemessen.",
  },
  task_overdue: {
    title: "Aufgabe überfällig: {taskTitle}",
    message: "Die Aufgabe „{taskTitle}“ ist seit {days} Tag(en) überfällig.",
  },
  // [OP-472] control-monitoring-evaluator
  control_monitoring_alert: {
    title: "Kontrollüberwachung: {ruleName}",
    message:
      "Die Überwachungsregel „{ruleName}“ für die Kontrolle „{controlTitle}“ ist {failures}-mal in Folge nicht bestanden.",
  },
  // [OP-357] bi-report-executor. {format} is PDF, XLSX or CSV; {error} is
  // the reason stored on the run. _link: the file was above the attachment
  // limit, the mail carries a share link valid for {days} days instead.
  bi_report_delivered: {
    title: "BI-Bericht: {reportName}",
    message:
      "Der geplante Bericht „{scheduleName}“ wurde als {format} erstellt und liegt dieser E-Mail bei.",
  },
  bi_report_delivered_link: {
    title: "BI-Bericht: {reportName}",
    message:
      "Der geplante Bericht „{scheduleName}“ wurde als {format} erstellt. Die Datei ist zu groß für einen Anhang; Sie können den Bericht {days} Tage lang über den Link öffnen.",
  },
  bi_report_ready: {
    title: "BI-Bericht erstellt: {reportName}",
    message:
      "Der Bericht „{reportName}“ liegt als {format} zum Herunterladen bereit.",
  },
  bi_report_failed: {
    title: "BI-Bericht fehlgeschlagen: {reportName}",
    message:
      "Der Bericht „{reportName}“ konnte nicht als {format} erstellt werden. Grund: {error}",
  },
} as const;

export const en = {
  kri_threshold_breach: {
    title: "KRI in red: {kriName}",
    message:
      'The indicator "{kriName}" of risk "{riskTitle}" stands at {value}, at or beyond its red threshold ({threshold}).',
  },
  control_test_due: {
    title: "Control test due: {controlTitle}",
    message: 'The test of "{controlTitle}" is planned for {testDate}.',
  },
  control_test_overdue: {
    title: "Control test overdue: {controlTitle}",
    message:
      'The test of "{controlTitle}" was planned for {testDate} and has not been started.',
  },
  isms_management_review_due: {
    title: "ISMS management review due",
    message:
      "The last completed management review dates from {lastDate}. ISO 27001 clause 9.3 expects one at planned intervals, at least once a year.",
  },
  isms_management_review_none: {
    title: "ISMS management review due",
    message:
      "No management review has been completed yet. ISO 27001 clause 9.3 expects one at planned intervals, at least once a year.",
  },
  bcp_test_due: {
    title: "BCP test due: {planTitle}",
    message:
      'The plan "{planTitle}" was last tested on {lastTestedDate}; it should be exercised at least once a year (ISO 22301 clause 8.5).',
  },
  bcp_test_never: {
    title: "BCP test due: {planTitle}",
    message:
      'The plan "{planTitle}" has never been tested (ISO 22301 clause 8.5).',
  },
  exercise_upcoming: {
    title: "Exercise upcoming: {exerciseTitle}",
    message: 'The exercise "{exerciseTitle}" is planned for {plannedDate}.',
  },
  dpia_review_due: {
    title: "DPIA review due: {dpiaTitle}",
    message:
      'The DPIA "{dpiaTitle}" is due for review on {reviewDate} (GDPR Art. 35(11)).',
  },
  dpia_review_overdue: {
    title: "DPIA review overdue: {dpiaTitle}",
    message:
      'The DPIA "{dpiaTitle}" was due for review on {reviewDate} (GDPR Art. 35(11)).',
  },
  consent_validity_review_due: {
    title: "Consent validity review due: {consentName}",
    message:
      'The validity of consent "{consentName}" (freely given, specific, informed, unambiguous; GDPR Art. 7) was last assessed on {assessedDate}.',
  },
  consent_validity_never_assessed: {
    title: "Consent validity review due: {consentName}",
    message:
      'The validity of consent "{consentName}" (freely given, specific, informed, unambiguous; GDPR Art. 7) has never been assessed, while consents are active.',
  },
  audit_starts_soon: {
    title: "Audit starts soon: {auditTitle}",
    message: 'The audit "{auditTitle}" is planned to start on {plannedStart}.',
  },
  audit_not_started: {
    title: "Audit not started: {auditTitle}",
    message:
      'The audit "{auditTitle}" was planned to start on {plannedStart} and is still in status planned.',
  },
  kri_measurement_overdue: {
    title: "KRI measurement overdue: {kriName}",
    message:
      'KRI "{kriName}" ({frequency}) has not been measured for {days} day(s).',
  },
  kri_never_measured: {
    title: "KRI measurement overdue: {kriName}",
    message: 'KRI "{kriName}" ({frequency}) has never been measured.',
  },
  task_overdue: {
    title: "Task overdue: {taskTitle}",
    message: 'Task "{taskTitle}" is {days} day(s) overdue.',
  },
  // [OP-472] control-monitoring-evaluator
  control_monitoring_alert: {
    title: "Control monitoring: {ruleName}",
    message:
      "The monitoring rule '{ruleName}' for control '{controlTitle}' has failed {failures} times in a row.",
  },
  // [OP-357] bi-report-executor. {format} is PDF, XLSX or CSV; {error} is
  // the reason stored on the run. _link: the file was above the attachment
  // limit, the mail carries a share link valid for {days} days instead.
  bi_report_delivered: {
    title: "BI report: {reportName}",
    message:
      'The scheduled report "{scheduleName}" was generated as {format} and is attached to this e-mail.',
  },
  bi_report_delivered_link: {
    title: "BI report: {reportName}",
    message:
      'The scheduled report "{scheduleName}" was generated as {format}. The file is too large to attach; you can open the report from the link for {days} days.',
  },
  bi_report_ready: {
    title: "BI report generated: {reportName}",
    message: 'The report "{reportName}" is ready to download as {format}.',
  },
  bi_report_failed: {
    title: "BI report failed: {reportName}",
    message:
      'The report "{reportName}" could not be generated as {format}. Reason: {error}',
  },
} as const;
