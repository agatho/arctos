// [OP-428] Mail body fragment, merged into ../de.ts and ../en.ts. Both
// objects must have the same keys and the same {placeholders} per key
// (packages/email/tests/messages.test.ts).

export const de = {
  policy_overdue_escalation: {
    title:
      "Eskalation: {count} überfällige Kenntnisnahme(n) für „{policyTitle}“",
    message:
      "Folgende Mitarbeitende haben die Richtlinie „{policyTitle}“ noch nicht zur Kenntnis genommen: {names}. Insgesamt sind {count} Kenntnisnahme(n) überfällig.",
  },
  policy_overdue_acknowledgement: {
    title: "Überfällig: Kenntnisnahme der Richtlinie „{policyTitle}“",
    message:
      "Ihre Kenntnisnahme der Richtlinie „{policyTitle}“ ist überfällig. Die Frist endete am {deadline}. Bitte bestätigen Sie die Kenntnisnahme umgehend.",
  },
  policy_reminder_acknowledgement: {
    title: "Erinnerung: Kenntnisnahme in {days} Tag(en) fällig",
    message:
      "Bitte lesen Sie die Richtlinie „{policyTitle}“ und bestätigen Sie die Kenntnisnahme bis zum {deadline}.",
  },
  policy_version_new_available: {
    title: "Neue Version verfügbar: {documentTitle} v{newVersion}",
    message:
      "Das Dokument „{documentTitle}“ liegt nun in Version {newVersion} vor. Die Verteilung „{policyTitle}“ verweist noch auf Version {oldVersion}. Erwägen Sie eine neue Verteilung, damit die Kenntnisnahme erneut eingeholt wird.",
  },
  process_review_upcoming: {
    title: "Prozessüberprüfung steht an: {processName}",
    message:
      "Der Prozess „{processName}“ ist in {days} Tag(en) zur Überprüfung fällig ({reviewDate}).",
  },
  process_review_late: {
    title: "Prozessüberprüfung überfällig: {processName}",
    message:
      "Die Überprüfung des Prozesses „{processName}“ war am {reviewDate} fällig und ist seit {days} Tag(en) überfällig.",
  },
  process_review_due: {
    title: "Prozessüberprüfung fällig: {processName}",
    message:
      "Die Überprüfung des Prozesses „{processName}“ ist am {reviewDate} fällig.",
  },
  programme_deadline_step_overdue: {
    title: "Programmschritt überfällig: {stepName}",
    message:
      "Der Schritt „{stepName}“ ist seit {days} Tag(en) überfällig (Fälligkeit: {dueDate}).",
  },
  rcsa_overdue_escalation: {
    title: "RCSA überfällig: {campaignName}",
    message:
      "In der Kampagne „{campaignName}“ sind {count} Bewertung(en) von {participants} Teilnehmenden überfällig.",
  },
  rcsa_reminder_pending: {
    title: "RCSA-Erinnerung: {campaignName}",
    message:
      "Für die Kampagne „{campaignName}“ stehen bei Ihnen noch {count} Bewertung(en) aus. Die Frist endet in {days} Tag(en).",
  },
  risk_acceptance_expired: {
    title: "Risikoakzeptanz abgelaufen: {riskTitle}",
    message:
      "Die formale Akzeptanz des Risikos „{riskTitle}“ hat ihr Gültigkeitsende ({validUntil}) erreicht und wurde automatisch auf „abgelaufen“ gesetzt. Das Risiko ist wieder in der Bewertung – bitte akzeptieren Sie es erneut oder behandeln Sie es.",
  },
  risk_appetite_breach_task: {
    title: "Risikoappetit überschritten: {riskTitle} (+{delta})",
    message:
      "Das Risiko „{riskTitle}“ (Kategorie: {riskCategory}) überschreitet den Schwellenwert des Risikoappetits. Restrisikowert: {score}, Appetit: {threshold}, Abweichung: +{delta}.",
  },
} as const;

export const en = {
  policy_overdue_escalation: {
    title: 'Escalation: {count} overdue acknowledgement(s) for "{policyTitle}"',
    message:
      'The following employees have not yet acknowledged the policy "{policyTitle}": {names}. {count} acknowledgement(s) are overdue in total.',
  },
  policy_overdue_acknowledgement: {
    title: 'Overdue: acknowledgement of policy "{policyTitle}"',
    message:
      'Your acknowledgement of the policy "{policyTitle}" is overdue. The deadline was {deadline}. Please acknowledge it immediately.',
  },
  policy_reminder_acknowledgement: {
    title: "Reminder: policy acknowledgement due in {days} day(s)",
    message:
      'Please read and acknowledge the policy "{policyTitle}" by {deadline}.',
  },
  policy_version_new_available: {
    title: "New version available: {documentTitle} v{newVersion}",
    message:
      'The document "{documentTitle}" has been updated to version {newVersion}. The distribution "{policyTitle}" still references version {oldVersion}. Consider creating a new distribution to collect acknowledgements again.',
  },
  process_review_upcoming: {
    title: "Process review upcoming: {processName}",
    message:
      'The process "{processName}" is due for review in {days} day(s) ({reviewDate}).',
  },
  process_review_late: {
    title: "Process review overdue: {processName}",
    message:
      'The review of the process "{processName}" was due on {reviewDate} and has been overdue for {days} day(s).',
  },
  process_review_due: {
    title: "Process review due: {processName}",
    message:
      'The review of the process "{processName}" is due on {reviewDate}.',
  },
  programme_deadline_step_overdue: {
    title: "Programme step overdue: {stepName}",
    message:
      'The step "{stepName}" has been overdue for {days} day(s) (due date: {dueDate}).',
  },
  rcsa_overdue_escalation: {
    title: "RCSA overdue: {campaignName}",
    message:
      '{count} assessment(s) in the campaign "{campaignName}" are overdue from {participants} participant(s).',
  },
  rcsa_reminder_pending: {
    title: "RCSA reminder: {campaignName}",
    message:
      'You have {count} pending assessment(s) for the campaign "{campaignName}". The deadline is in {days} day(s).',
  },
  risk_acceptance_expired: {
    title: "Risk acceptance expired: {riskTitle}",
    message:
      'The formal acceptance of the risk "{riskTitle}" reached its validity limit ({validUntil}) and was automatically set to expired. The risk is back in assessment; please re-accept or treat it.',
  },
  risk_appetite_breach_task: {
    title: "Risk appetite exceeded: {riskTitle} (+{delta})",
    message:
      'The risk "{riskTitle}" (category: {riskCategory}) exceeds its risk appetite threshold. Residual score: {score}, appetite: {threshold}, delta: +{delta}.',
  },
} as const;
