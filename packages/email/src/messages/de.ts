// Mail body catalogue, German.
//
// [OP-224] `notification.title` and `notification.message` are strings a cron
// rendered in ONE language at write time, while the recipient's language is
// only known at read time. The mail chrome was already bilingual; the content
// was not. These entries are the content, resolved per recipient.
//
// Deliberately plain typed objects rather than next-intl: mail renders in the
// worker, where there is no request context for next-intl to hang on.

import { de as deadlinesContracts } from "./fragments/deadlines-contracts";
import { de as documentsEsgIsms } from "./fragments/documents-esg-isms";
import { de as policyProcessRisk } from "./fragments/policy-process-risk";
import { de as reviewsSignaturesWb } from "./fragments/reviews-signatures-wb";
import { de as backgroundCrons } from "./fragments/background-crons";
import { de as userActions } from "./fragments/user-actions";
import { de as adminWorkflows } from "./fragments/admin-workflows";
import { de as serverOutput } from "./fragments/server-output";

// [OP-428] The cron bodies live in ./fragments, one file per domain group.
export const messages = {
  ...deadlinesContracts,
  ...documentsEsgIsms,
  ...policyProcessRisk,
  ...reviewsSignaturesWb,
  ...backgroundCrons,
  ...userActions,
  ...adminWorkflows,
  ...serverOutput,
  breach_72h_warning: {
    title: "Meldefrist nach Art. 33 DSGVO läuft",
    message:
      "Für diese Datenschutzverletzung verbleiben noch {hours} Stunden bis zur Meldung an die Aufsichtsbehörde.",
  },
  breach_72h_overdue: {
    title: "Meldefrist nach Art. 33 DSGVO überschritten",
    message:
      "Die 72-Stunden-Frist ist seit {hours} Stunden überschritten. Die Meldung ist unverzüglich nachzuholen.",
  },
  account_verify_email: {
    title: "E-Mail-Adresse bestätigen",
    message:
      "Bitte bestätigen Sie Ihre E-Mail-Adresse. Der Link ist {hours} Stunden gültig.",
  },
  account_password_reset: {
    title: "Passwort zurücksetzen",
    message:
      "Sie können ein neues Passwort vergeben. Der Link ist {hours} Stunden gültig.",
  },
  account_pending_approval: {
    title: "Konto wartet auf Freigabe",
    message:
      "Ihre E-Mail-Adresse ist bestätigt. Ein Administrator gibt Ihr Konto frei und weist Ihnen eine Rolle zu.",
  },
  account_registration_approved: {
    title: "Konto freigegeben",
    message:
      "Ihr Konto wurde freigegeben. Setzen Sie Ihr Passwort, um sich anzumelden. Der Link ist {hours} Stunden gültig.",
  },
} as const;
