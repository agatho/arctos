// Mail body catalogue, English.
//
// [OP-224] Same content as `de.ts`, resolved per recipient rather than fixed
// at write time. See that file for why this exists and why it is a plain
// typed object rather than a next-intl namespace. Key set must stay
// identical to `de.ts` — checked by `packages/email/tests/messages.test.ts`.

import { en as deadlinesContracts } from "./fragments/deadlines-contracts";
import { en as documentsEsgIsms } from "./fragments/documents-esg-isms";
import { en as policyProcessRisk } from "./fragments/policy-process-risk";
import { en as reviewsSignaturesWb } from "./fragments/reviews-signatures-wb";
import { en as backgroundCrons } from "./fragments/background-crons";
import { en as userActions } from "./fragments/user-actions";
import { en as adminWorkflows } from "./fragments/admin-workflows";
import { en as serverOutput } from "./fragments/server-output";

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
    title: "GDPR Art. 33 notification deadline approaching",
    message:
      "{hours} hours remain before the supervisory authority must be notified of this personal data breach.",
  },
  breach_72h_overdue: {
    title: "GDPR Art. 33 notification deadline missed",
    message:
      "The 72-hour deadline was missed {hours} hours ago. The notification must be filed without further delay.",
  },
  account_verify_email: {
    title: "Verify your email address",
    message:
      "Please verify your email address. The link is valid for {hours} hours.",
  },
  account_password_reset: {
    title: "Reset your password",
    message: "You can set a new password. The link is valid for {hours} hours.",
  },
  account_pending_approval: {
    title: "Account pending approval",
    message:
      "Your email address is verified. An administrator will approve your account and assign you a role.",
  },
  account_registration_approved: {
    title: "Account approved",
    message:
      "Your account has been approved. Set your password to sign in. The link is valid for {hours} hours.",
  },
} as const;
