// [OP-470] Mail and in-app bodies of the platform administration workflows
// (approval requests, review cycles, content requests, reminder rules),
// merged into ../de.ts and ../en.ts. Both objects must have the same keys and
// the same {placeholders} per key (packages/email/tests/messages.test.ts).

export const de = {
  approval_request_assigned: {
    title: "Freigabe erbeten: {title}",
    message:
      "Für „{title}“ wird Ihre Entscheidung im Schritt „{step}“ benötigt.",
  },
  approval_request_approved: {
    title: "Freigabe erteilt: {title}",
    message:
      "Die Freigabeanfrage „{title}“ wurde in allen Schritten genehmigt.",
  },
  approval_request_rejected: {
    title: "Freigabe abgelehnt: {title}",
    message:
      "Die Freigabeanfrage „{title}“ wurde im Schritt „{step}“ abgelehnt: {comment}",
  },
  review_cycle_your_turn: {
    title: "Review erbeten: {name}",
    message:
      "Im Review-Zyklus „{name}“ zu „{entityName}“ sind Sie jetzt an der Reihe.",
  },
  review_cycle_escalated: {
    title: "Review eskaliert: {name}",
    message:
      "Im Review-Zyklus „{name}“ zu „{entityName}“ ist seit {days} Tag(en) keine Entscheidung gefallen. Der Zyklus wurde an Sie eskaliert.",
  },
  review_cycle_approved: {
    title: "Review abgeschlossen: {name}",
    message: "Alle Prüfenden haben den Review-Zyklus „{name}“ freigegeben.",
  },
  review_cycle_rejected: {
    title: "Review abgelehnt: {name}",
    message: "Der Review-Zyklus „{name}“ wurde abgelehnt: {comment}",
  },
  content_request_assigned: {
    title: "Inhaltsanfrage: {title}",
    message:
      "Sie wurden um Angaben zu „{title}“ gebeten. Bitte antworten Sie bis {dueDate}.",
  },
  content_request_reminder: {
    title: "Erinnerung an Inhaltsanfrage: {title}",
    message:
      "Ihre Antwort auf die Inhaltsanfrage „{title}“ steht noch aus (Frist: {dueDate}).",
  },
  content_request_answered: {
    title: "Inhaltsanfrage beantwortet: {title}",
    message: "{recipient} hat die Inhaltsanfrage „{title}“ beantwortet.",
  },
  content_request_declined: {
    title: "Inhaltsanfrage abgelehnt: {title}",
    message: "{recipient} hat die Inhaltsanfrage „{title}“ abgelehnt: {reason}",
  },
  reminder_rule_due: {
    title: "Fällig in {days} Tag(en): {entityName}",
    message: "Erinnerung „{ruleName}“: „{entityName}“ ist am {date} fällig.",
  },
  reminder_rule_overdue: {
    title: "Seit {days} Tag(en) überfällig: {entityName}",
    message: "Erinnerung „{ruleName}“: „{entityName}“ war am {date} fällig.",
  },
  reminder_rule_inactive: {
    title: "Seit {days} Tag(en) unverändert: {entityName}",
    message:
      "Erinnerung „{ruleName}“: „{entityName}“ wurde seit dem {date} nicht mehr bearbeitet.",
  },
  reminder_rule_custom: {
    title: "{ruleName}: {entityName}",
    message: "{text}",
  },
} as const;

export const en = {
  approval_request_assigned: {
    title: "Approval requested: {title}",
    message: 'Your decision is needed for "{title}" in step "{step}".',
  },
  approval_request_approved: {
    title: "Approval granted: {title}",
    message: 'The approval request "{title}" was approved in every step.',
  },
  approval_request_rejected: {
    title: "Approval rejected: {title}",
    message:
      'The approval request "{title}" was rejected in step "{step}": {comment}',
  },
  review_cycle_your_turn: {
    title: "Review requested: {name}",
    message: 'It is your turn in the review cycle "{name}" for "{entityName}".',
  },
  review_cycle_escalated: {
    title: "Review escalated: {name}",
    message:
      'No decision has been made in the review cycle "{name}" for "{entityName}" for {days} day(s). The cycle was escalated to you.',
  },
  review_cycle_approved: {
    title: "Review completed: {name}",
    message: 'Every reviewer approved the review cycle "{name}".',
  },
  review_cycle_rejected: {
    title: "Review rejected: {name}",
    message: 'The review cycle "{name}" was rejected: {comment}',
  },
  content_request_assigned: {
    title: "Content request: {title}",
    message:
      'You have been asked to provide information on "{title}". Please respond by {dueDate}.',
  },
  content_request_reminder: {
    title: "Reminder: content request {title}",
    message:
      'Your response to the content request "{title}" is still outstanding (deadline: {dueDate}).',
  },
  content_request_answered: {
    title: "Content request answered: {title}",
    message: '{recipient} answered the content request "{title}".',
  },
  content_request_declined: {
    title: "Content request declined: {title}",
    message: '{recipient} declined the content request "{title}": {reason}',
  },
  reminder_rule_due: {
    title: "Due in {days} day(s): {entityName}",
    message: 'Reminder "{ruleName}": "{entityName}" is due on {date}.',
  },
  reminder_rule_overdue: {
    title: "Overdue for {days} day(s): {entityName}",
    message: 'Reminder "{ruleName}": "{entityName}" was due on {date}.',
  },
  reminder_rule_inactive: {
    title: "Unchanged for {days} day(s): {entityName}",
    message:
      'Reminder "{ruleName}": "{entityName}" has not been edited since {date}.',
  },
  reminder_rule_custom: {
    title: "{ruleName}: {entityName}",
    message: "{text}",
  },
} as const;
