// [OP-448] Mail body fragment, merged into ../de.ts and ../en.ts. Both
// objects must have the same keys and the same {placeholders} per key
// (packages/email/tests/messages.test.ts).
//
// The API routes in apps/web/src/app/api/v1 and the signature provider in
// apps/web/src/lib/documents stored the notification text of a user action
// (assignment, status change, approval, signature) in one language, mostly
// English, one of them German. Conditional texts (with or without a comment,
// red or yellow, time-bound or not) have a key each. Status values, step
// types and risk levels are passed through as stored.

export const de = {
  control_owner_assigned: {
    title: "Ihnen zugewiesene Kontrolle: {controlTitle}",
    message: "{description}",
  },
  control_status_changed: {
    title: "Status der Kontrolle geändert: {controlTitle}",
    message: "Der Status wurde von „{fromStatus}“ auf „{toStatus}“ geändert.",
  },
  document_owner_assigned: {
    title: "Ihnen zugewiesenes Dokument: {documentTitle}",
    message: "Kategorie: {category}",
  },
  document_approval_step_assigned: {
    title: "Schritt „{stepType}“ für Dokument zugewiesen: {documentTitle}",
    message:
      "Sie sind als Schritt {stepOrder} ({stepType}) für das Dokument „{documentTitle}“ eingeteilt.",
  },
  document_approval_rejected: {
    title: "Dokument im Freigabeprozess abgelehnt: {documentTitle}",
    message:
      "Schritt {stepOrder} ({stepType}) wurde abgelehnt. Das Dokument ist wieder im Entwurf.",
  },
  document_approval_rejected_comment: {
    title: "Dokument im Freigabeprozess abgelehnt: {documentTitle}",
    message:
      "Schritt {stepOrder} ({stepType}) wurde abgelehnt: {comment} Das Dokument ist wieder im Entwurf.",
  },
  document_approval_completed: {
    title: "Dokument freigegeben: {documentTitle}",
    message:
      "Alle Freigabeschritte sind abgeschlossen. Das Dokument „{documentTitle}“ ist jetzt freigegeben.",
  },
  document_status_changed: {
    title: "Status des Dokuments geändert: {documentTitle}",
    message: "Der Status wurde von „{fromStatus}“ auf „{toStatus}“ geändert.",
  },
  document_review_requested: {
    title: "Dokument wartet auf Ihre Prüfung: {documentTitle}",
    message: "Das Dokument „{documentTitle}“ wurde zur Prüfung eingereicht.",
  },
  document_approved: {
    title: "Dokument freigegeben: {documentTitle}",
    message:
      "Das Dokument „{documentTitle}“ wurde freigegeben und kann veröffentlicht werden.",
  },
  breach_reported_dpo: {
    title: "Datenschutzverletzung gemeldet: {breachTitle}",
    message:
      "Eine Datenschutzverletzung wurde festgestellt. Frist für die Meldung binnen 72 Stunden: {deadline72h}",
  },
  finding_owner_assigned: {
    title: "Ihnen zugewiesene Feststellung: {findingTitle}",
    message: "{description}",
  },
  // [OP-472] Evidence requests (apps/web evidence-requests routes).
  evidence_request_assigned: {
    title: "Nachweis angefordert: {requestTitle}",
    message:
      "Bitte stellen Sie einen Nachweis für „{requestTitle}“ bereit. Frist: {dueDate}",
  },
  evidence_request_submitted: {
    title: "Nachweis eingereicht: {requestTitle}",
    message:
      "Für „{requestTitle}“ wurde ein Nachweis eingereicht und wartet auf Ihre Prüfung. Anmerkung: {note}",
  },
  evidence_request_accepted: {
    title: "Nachweis angenommen: {requestTitle}",
    message:
      "Ihr Nachweis für „{requestTitle}“ wurde angenommen. Anmerkung: {note}",
  },
  evidence_request_rejected: {
    title: "Nachweis abgelehnt: {requestTitle}",
    message:
      "Ihr Nachweis für „{requestTitle}“ wurde abgelehnt. Begründung: {note}",
  },
  evidence_request_cancelled: {
    title: "Nachweisanforderung zurückgezogen: {requestTitle}",
    message:
      "Die Anforderung „{requestTitle}“ wurde zurückgezogen. Anmerkung: {note}",
  },
  evidence_request_reminder: {
    title: "Erinnerung: Nachweis angefordert – {requestTitle}",
    message:
      "Der Nachweis für „{requestTitle}“ steht noch aus. Frist: {dueDate}",
  },
  finding_status_changed: {
    title: "Status der Feststellung geändert: {findingTitle}",
    message: "Der Status wurde von „{fromStatus}“ auf „{toStatus}“ geändert.",
  },
  kri_alert_red: {
    title: "KRI-Warnung: {kriName} ist jetzt ROT",
    message:
      "Der Warnstatus des KRI „{kriName}“ hat sich von {previousStatus} auf ROT geändert. Aktueller Wert: {value}",
  },
  kri_alert_yellow: {
    title: "KRI-Warnung: {kriName} ist jetzt GELB",
    message:
      "Der Warnstatus des KRI „{kriName}“ hat sich von {previousStatus} auf GELB geändert. Aktueller Wert: {value}",
  },
  policy_distribution_acknowledgement_required: {
    title: "Neue Richtlinie erfordert Ihre Kenntnisnahme: {policyTitle}",
    message: "Bitte lesen und bestätigen Sie sie bis zum {deadline}.",
  },
  // [OP-474] Launch of an attestation campaign (OP-487: no policies).
  policy_attestation_requested: {
    title: "Bestätigung angefordert: {campaignName}",
    message:
      "Bitte bestätigen oder lehnen Sie unter „Meine Bestätigungen“ bis zum {dueDate} ab.",
  },
  // [OP-487] Reminder, overdue notice and follow-up of an attestation.
  attestation_reminder: {
    title: "Erinnerung: Bestätigung fällig – {campaignName}",
    message:
      "Ihre Bestätigung ist bis zum {dueDate} fällig. Sie finden sie unter „Meine Bestätigungen“.",
  },
  attestation_overdue: {
    title: "Bestätigung überfällig – {campaignName}",
    message:
      "Ihre Bestätigung war bis zum {dueDate} fällig. Bitte holen Sie sie unter „Meine Bestätigungen“ nach.",
  },
  attestation_overdue_owner: {
    title: "Offene Bestätigungen nach Fristablauf – {campaignName}",
    message:
      "Die Frist ({dueDate}) ist abgelaufen; {count} Bestätigungen stehen noch aus.",
  },
  attestation_declined: {
    title: "Bestätigung abgelehnt – {campaignName}",
    message:
      "{userName} hat die Bestätigung abgelehnt: „{comment}“. Eine Aufgabe zur Klärung wurde Ihnen zugewiesen.",
  },
  policy_acknowledgement_overdue_reminder: {
    title:
      "Erinnerung: Kenntnisnahme der Richtlinie überfällig – {policyTitle}",
    message:
      "Ihre Kenntnisnahme von „{policyTitle}“ ist überfällig. Bitte bestätigen Sie sie umgehend.",
  },
  process_approval_step_assigned: {
    title: "Freigabeschritt zugewiesen: {processName}",
    message: "",
  },
  process_approval_rejected: {
    title: "Freigabe des Prozesses abgelehnt: {processName}",
    message: "{comment}",
  },
  process_approved: {
    title: "Prozess freigegeben: {processName}",
    message: "{comment}",
  },
  process_returned_to_draft: {
    title: "Prozess in den Entwurf zurückgesetzt: {processName}",
    message: "{comment}",
  },
  process_published: {
    title: "Prozess veröffentlicht: {processName}",
    message: "{comment}",
  },
  process_acknowledgment_requested: {
    title: "Kenntnisnahme angefordert: {processName}",
    message: "{comment}",
  },
  process_review_requested: {
    title: "Prüfung des Prozesses angefordert: {processName}",
    message: "{comment}",
  },
  process_comment_mention: {
    title: "Sie wurden in einem Kommentar zu „{processName}“ erwähnt",
    message: "{commentExcerpt}",
  },
  process_comment_new: {
    title: "Neuer Kommentar zum Prozess „{processName}“",
    message: "{commentExcerpt}",
  },
  dpia_auto_created: {
    title: "DSFA automatisch erstellt für Prozess: {processName}",
    message: "RoPA-Profil mit Hochrisiko-Indikatoren markiert.",
  },
  dpia_auto_created_reason: {
    title: "DSFA automatisch erstellt für Prozess: {processName}",
    message: "{reason}",
  },
  rcsa_campaign_invitation: {
    title: "RCSA-Bewertung: {campaignName}",
    message:
      "Sie haben {assignmentCount} Position(en) in „{campaignName}“ zu bewerten. Frist: {deadline}.",
  },
  risk_owner_assigned: {
    title: "Ihnen zugewiesenes Risiko: {riskTitle}",
    message: "{description}",
  },
  risk_acceptance_recorded: {
    title: "Risiko formal akzeptiert: {riskTitle}",
    message:
      "Das Risiko „{riskTitle}“ (Wert {score}, {riskLevel}) wurde gemäß ISO 27005 Abschnitt 10 formal akzeptiert.",
  },
  risk_acceptance_recorded_until: {
    title: "Risiko formal akzeptiert: {riskTitle}",
    message:
      "Das Risiko „{riskTitle}“ (Wert {score}, {riskLevel}) wurde gemäß ISO 27005 Abschnitt 10 formal akzeptiert. Die Akzeptanz ist bis zum {validUntil} befristet.",
  },
  risk_appetite_exceeded: {
    title: "Risikoappetit überschritten: {riskTitle}",
    message:
      "Der Restrisikowert {score} überschreitet den Schwellenwert des Risikoappetits ({threshold}).",
  },
  risk_status_changed: {
    title: "Status des Risikos geändert: {riskTitle}",
    message: "Der Status wurde von „{fromStatus}“ auf „{toStatus}“ geändert.",
  },
  task_assigned: {
    title: "Neue Aufgabe zugewiesen: {taskTitle}",
    message: "{description}",
  },
  task_completed: {
    title: "Aufgabe erledigt: {taskTitle}",
    message: "Die Aufgabe „{taskTitle}“ wurde als erledigt markiert.",
  },
  task_manual_reminder: {
    title: "Erinnerung: {taskTitle}",
    message: "Sie haben eine Erinnerung zur Aufgabe „{taskTitle}“.",
  },
  task_manual_escalation: {
    title: "Eskalation: {taskTitle}",
    message: "Sie haben eine Eskalation zur Aufgabe „{taskTitle}“.",
  },
  task_manual_custom: {
    title: "Erinnerung: {taskTitle}",
    message: "Sie haben eine Mitteilung zur Aufgabe „{taskTitle}“.",
  },
  task_manual_reminder_message: {
    title: "Erinnerung: {taskTitle}",
    message: "{customMessage}",
  },
  task_manual_escalation_message: {
    title: "Eskalation: {taskTitle}",
    message: "{customMessage}",
  },
  document_signature_requested: {
    title: "Signatur angefordert: {requestTitle}",
    message:
      "Sie werden gebeten, das Dokument „{requestTitle}“ zu signieren (Unterzeichner {signOrder} von {signerCount}).",
  },
  document_signature_next: {
    title: "Ihre Signatur ist als Nächstes an der Reihe: {requestTitle}",
    message:
      "Sie sind jetzt an der Reihe, das Dokument „{requestTitle}“ zu signieren (Unterzeichner {signOrder}).",
  },
  document_signature_invalidated: {
    title: "Signaturanfrage ungültig geworden: {requestTitle}",
    message:
      "Das Dokument wurde nach Erstellung der Signaturanfrage geändert, daher kann „{requestTitle}“ nicht mehr signiert werden. {reason}",
  },
  document_signature_completed: {
    title: "Alle Signaturen liegen vor: {requestTitle}",
    message:
      "Die Signaturanfrage „{requestTitle}“ ist abgeschlossen – alle Unterzeichner haben signiert.",
  },
  document_signature_declined: {
    title: "Signatur abgelehnt: {requestTitle}",
    message:
      "Ein Unterzeichner hat die Signaturanfrage „{requestTitle}“ abgelehnt: {reason}",
  },
  document_signature_cancelled: {
    title: "Signaturanfrage zurückgezogen: {requestTitle}",
    message:
      "Die Signaturanfrage „{requestTitle}“ wurde zurückgezogen – Sie müssen nichts weiter tun.",
  },
  asset_classification_override_pending: {
    title: "Abweichende Asset-Klassifizierung wartet auf Freigabe",
    message:
      "Asset {assetId}: {fieldName} soll auf {overrideValue} gesetzt werden. Begründung: {reason}",
  },
  crisis_alert: {
    title: "Krisenalarm: {crisisName}",
    message: "{customMessage}",
  },
  crisis_alert_default: {
    title: "Krisenalarm: {crisisName}",
    message: "Für „{crisisName}“ wurde ein Krisenalarm ausgelöst.",
  },
  document_acknowledgment_reminder: {
    title: "Kenntnisnahme erforderlich: {documentTitle}",
    message:
      "Bitte lesen Sie das Dokument „{documentTitle}“ (v{version}) und bestätigen Sie die Kenntnisnahme.",
  },
  module_enabled: {
    title: "{moduleName} wurde von {userName} aktiviert",
    message: "Das Modul „{moduleName}“ ist jetzt aktiv.",
  },
  module_disabled: {
    title: "{moduleName} wurde von {userName} deaktiviert",
    message: "Das Modul „{moduleName}“ ist jetzt deaktiviert.",
  },
  module_maintenance: {
    title: "{moduleName} wurde von {userName} in Wartung gesetzt",
    message: "Das Modul „{moduleName}“ ist jetzt im Wartungsmodus.",
  },
  playbook_tasks_unassigned: {
    title: "Playbook: {count} Aufgabe(n) konnten nicht zugewiesen werden",
    message:
      "Aufgaben ohne passende Rolle konnten nicht automatisch zugewiesen werden: {taskList}",
  },
  // [OP-471] POST /budget/report/:year/send. Amounts arrive formatted in
  // the recipient's language.
  budget_report_shared: {
    title: "GRC-Budgetbericht {year}: {budgetName}",
    message:
      "{senderName} hat Ihnen den GRC-Budgetbericht {year} für „{budgetName}“ geschickt. Gesamtbudget: {totalBudget}. Ist-Kosten: {totalActual}. Prognose Jahresende: {totalForecast}. Abweichung der Prognose zum Budget: {delta}. Der vollständige Bericht mit Investitionen, akzeptierten Risiken und Entscheidungsmatrix steht unter dem Link bereit, auch als PDF.",
  },
} as const;

export const en = {
  control_owner_assigned: {
    title: "Control assigned to you: {controlTitle}",
    message: "{description}",
  },
  control_status_changed: {
    title: "Control status changed: {controlTitle}",
    message: "Status changed from '{fromStatus}' to '{toStatus}'.",
  },
  document_owner_assigned: {
    title: "Document assigned to you: {documentTitle}",
    message: "Category: {category}",
  },
  document_approval_step_assigned: {
    title: "Document {stepType} step assigned: {documentTitle}",
    message:
      "You are assigned as step {stepOrder} ({stepType}) for document '{documentTitle}'.",
  },
  document_approval_rejected: {
    title: "Document rejected in approval workflow: {documentTitle}",
    message:
      "Step {stepOrder} ({stepType}) was rejected. The document is back in draft.",
  },
  document_approval_rejected_comment: {
    title: "Document rejected in approval workflow: {documentTitle}",
    message:
      "Step {stepOrder} ({stepType}) was rejected: {comment} The document is back in draft.",
  },
  document_approval_completed: {
    title: "Document approved: {documentTitle}",
    message:
      "All approval steps are completed. The document '{documentTitle}' is now approved.",
  },
  document_status_changed: {
    title: "Document status changed: {documentTitle}",
    message: "Status changed from '{fromStatus}' to '{toStatus}'.",
  },
  document_review_requested: {
    title: "Document awaiting your review: {documentTitle}",
    message: "The document '{documentTitle}' has been submitted for review.",
  },
  document_approved: {
    title: "Document approved: {documentTitle}",
    message:
      "The document '{documentTitle}' has been approved and is ready for publishing.",
  },
  breach_reported_dpo: {
    title: "Data breach reported: {breachTitle}",
    message:
      "A data breach has been detected. 72h notification deadline: {deadline72h}",
  },
  finding_owner_assigned: {
    title: "Finding assigned to you: {findingTitle}",
    message: "{description}",
  },
  // [OP-472] Evidence requests (apps/web evidence-requests routes).
  evidence_request_assigned: {
    title: "Evidence requested: {requestTitle}",
    message: "Please provide evidence for '{requestTitle}'. Due: {dueDate}",
  },
  evidence_request_submitted: {
    title: "Evidence submitted: {requestTitle}",
    message:
      "Evidence for '{requestTitle}' has been submitted and awaits your review. Note: {note}",
  },
  evidence_request_accepted: {
    title: "Evidence accepted: {requestTitle}",
    message:
      "Your evidence for '{requestTitle}' has been accepted. Note: {note}",
  },
  evidence_request_rejected: {
    title: "Evidence rejected: {requestTitle}",
    message:
      "Your evidence for '{requestTitle}' has been rejected. Reason: {note}",
  },
  evidence_request_cancelled: {
    title: "Evidence request withdrawn: {requestTitle}",
    message: "The request '{requestTitle}' has been withdrawn. Note: {note}",
  },
  evidence_request_reminder: {
    title: "Reminder: evidence requested — {requestTitle}",
    message:
      "Evidence for '{requestTitle}' is still outstanding. Due: {dueDate}",
  },
  finding_status_changed: {
    title: "Finding status changed: {findingTitle}",
    message: "Status changed from '{fromStatus}' to '{toStatus}'.",
  },
  kri_alert_red: {
    title: "KRI Alert: {kriName} is now RED",
    message:
      'KRI "{kriName}" alert status changed from {previousStatus} to RED. Current value: {value}',
  },
  kri_alert_yellow: {
    title: "KRI Alert: {kriName} is now YELLOW",
    message:
      'KRI "{kriName}" alert status changed from {previousStatus} to YELLOW. Current value: {value}',
  },
  policy_distribution_acknowledgement_required: {
    title: "New policy requires your acknowledgment: {policyTitle}",
    message: "Please read and acknowledge by {deadline}.",
  },
  // [OP-474] Launch of an attestation campaign (OP-487: no policies).
  policy_attestation_requested: {
    title: "Attestation requested: {campaignName}",
    message: 'Please attest or decline under "My attestations" by {dueDate}.',
  },
  // [OP-487] Reminder, overdue notice and follow-up of an attestation.
  attestation_reminder: {
    title: "Reminder: attestation due — {campaignName}",
    message:
      'Your attestation is due by {dueDate}. You find it under "My attestations".',
  },
  attestation_overdue: {
    title: "Attestation overdue — {campaignName}",
    message:
      'Your attestation was due by {dueDate}. Please complete it under "My attestations".',
  },
  attestation_overdue_owner: {
    title: "Attestations still open after the due date — {campaignName}",
    message:
      "The due date ({dueDate}) has passed; {count} attestations are still open.",
  },
  attestation_declined: {
    title: "Attestation declined — {campaignName}",
    message:
      '{userName} declined the attestation: "{comment}". A task to follow it up has been assigned to you.',
  },
  policy_acknowledgement_overdue_reminder: {
    title: "Reminder: Policy acknowledgment overdue — {policyTitle}",
    message:
      'Your acknowledgment for "{policyTitle}" is overdue. Please acknowledge immediately.',
  },
  process_approval_step_assigned: {
    title: "Approval step assigned: {processName}",
    message: "",
  },
  process_approval_rejected: {
    title: "Process approval rejected: {processName}",
    message: "{comment}",
  },
  process_approved: {
    title: "Process approved: {processName}",
    message: "{comment}",
  },
  process_returned_to_draft: {
    title: "Process returned to draft: {processName}",
    message: "{comment}",
  },
  process_published: {
    title: "Process published: {processName}",
    message: "{comment}",
  },
  process_acknowledgment_requested: {
    title: "Acknowledgment requested: {processName}",
    message: "{comment}",
  },
  process_review_requested: {
    title: "Process review requested: {processName}",
    message: "{comment}",
  },
  process_comment_mention: {
    title: 'You were mentioned in a comment on "{processName}"',
    message: "{commentExcerpt}",
  },
  process_comment_new: {
    title: 'New comment on process "{processName}"',
    message: "{commentExcerpt}",
  },
  dpia_auto_created: {
    title: "DPIA automatically created for process: {processName}",
    message: "RoPA profile flagged with high-risk indicators.",
  },
  dpia_auto_created_reason: {
    title: "DPIA automatically created for process: {processName}",
    message: "{reason}",
  },
  rcsa_campaign_invitation: {
    title: "RCSA Assessment: {campaignName}",
    message:
      'You have {assignmentCount} item(s) to assess in "{campaignName}". Deadline: {deadline}.',
  },
  risk_owner_assigned: {
    title: "Risk assigned to you: {riskTitle}",
    message: "{description}",
  },
  risk_acceptance_recorded: {
    title: "Risk formally accepted: {riskTitle}",
    message:
      'The risk "{riskTitle}" (score {score}, {riskLevel}) was formally accepted per ISO 27005 Clause 10.',
  },
  risk_acceptance_recorded_until: {
    title: "Risk formally accepted: {riskTitle}",
    message:
      'The risk "{riskTitle}" (score {score}, {riskLevel}) was formally accepted per ISO 27005 Clause 10. Acceptance is time-bound until {validUntil}.',
  },
  risk_appetite_exceeded: {
    title: "Risk appetite exceeded: {riskTitle}",
    message:
      "Residual risk score {score} exceeds appetite threshold {threshold}.",
  },
  risk_status_changed: {
    title: "Risk status changed: {riskTitle}",
    message: "Status changed from '{fromStatus}' to '{toStatus}'.",
  },
  task_assigned: {
    title: "New task assigned: {taskTitle}",
    message: "{description}",
  },
  task_completed: {
    title: "Task completed: {taskTitle}",
    message: 'Task "{taskTitle}" has been marked as done.',
  },
  task_manual_reminder: {
    title: "Reminder: {taskTitle}",
    message: 'You have a reminder for task "{taskTitle}".',
  },
  task_manual_escalation: {
    title: "Escalation: {taskTitle}",
    message: 'You have an escalation for task "{taskTitle}".',
  },
  task_manual_custom: {
    title: "Reminder: {taskTitle}",
    message: 'You have a custom notification for task "{taskTitle}".',
  },
  task_manual_reminder_message: {
    title: "Reminder: {taskTitle}",
    message: "{customMessage}",
  },
  task_manual_escalation_message: {
    title: "Escalation: {taskTitle}",
    message: "{customMessage}",
  },
  document_signature_requested: {
    title: "Signature requested: {requestTitle}",
    message:
      "You are requested to sign document '{requestTitle}' (signer {signOrder} of {signerCount}).",
  },
  document_signature_next: {
    title: "Your signature is next: {requestTitle}",
    message:
      "It is your turn to sign document '{requestTitle}' (signer {signOrder}).",
  },
  document_signature_invalidated: {
    title: "Signature request invalidated: {requestTitle}",
    message:
      "The document changed after the signature request was created, so '{requestTitle}' can no longer be signed. {reason}",
  },
  document_signature_completed: {
    title: "All signatures collected: {requestTitle}",
    message:
      "Signature request '{requestTitle}' is complete — all signers have signed.",
  },
  document_signature_declined: {
    title: "Signature declined: {requestTitle}",
    message: "A signer declined signature request '{requestTitle}': {reason}",
  },
  document_signature_cancelled: {
    title: "Signature request cancelled: {requestTitle}",
    message:
      "Signature request '{requestTitle}' was cancelled — no action needed.",
  },
  asset_classification_override_pending: {
    title: "Asset-classification override pending approval",
    message:
      "Asset {assetId}: {fieldName} override → {overrideValue}. Reason: {reason}",
  },
  crisis_alert: {
    title: "Crisis alert: {crisisName}",
    message: "{customMessage}",
  },
  crisis_alert_default: {
    title: "Crisis alert: {crisisName}",
    message: 'A crisis alert was raised for "{crisisName}".',
  },
  document_acknowledgment_reminder: {
    title: "Acknowledgment required: {documentTitle}",
    message:
      'Please review and acknowledge the document "{documentTitle}" (v{version}).',
  },
  module_enabled: {
    title: "{moduleName} was enabled by {userName}",
    message: "Module '{moduleName}' is now active.",
  },
  module_disabled: {
    title: "{moduleName} was disabled by {userName}",
    message: "Module '{moduleName}' is now disabled.",
  },
  module_maintenance: {
    title: "{moduleName} was set to maintenance by {userName}",
    message: "Module '{moduleName}' is now in maintenance mode.",
  },
  playbook_tasks_unassigned: {
    title: "Playbook: {count} tasks could not be assigned",
    message:
      "Tasks could not be auto-assigned due to missing roles: {taskList}",
  },
  // [OP-471] POST /budget/report/:year/send. Amounts arrive formatted in
  // the recipient's language.
  budget_report_shared: {
    title: "GRC budget report {year}: {budgetName}",
    message:
      '{senderName} has sent you the GRC budget report {year} for "{budgetName}". Total budget: {totalBudget}. Actual costs: {totalActual}. Year-end forecast: {totalForecast}. Forecast vs. budget: {delta}. The full report with investments, accepted risks and the decision matrix is available at the link, also as a PDF.',
  },
} as const;
