// Types
export type { EmailParams, EmailResult, EmailTemplateKey } from "./types";

// Templates
export {
  TaskAssigned,
  getSubject as getTaskAssignedSubject,
} from "./templates/TaskAssigned";
export {
  TaskOverdue,
  getSubject as getTaskOverdueSubject,
} from "./templates/TaskOverdue";
export {
  TaskReminder,
  getSubject as getTaskReminderSubject,
} from "./templates/TaskReminder";
export {
  UserInvited,
  getSubject as getUserInvitedSubject,
} from "./templates/UserInvited";
export {
  NotificationDigest,
  getSubject as getNotificationDigestSubject,
} from "./templates/NotificationDigest";
export {
  DataBreach72hWarning,
  getSubject as getDataBreach72hWarningSubject,
} from "./templates/DataBreach72hWarning";
export {
  DataBreach72hOverdue,
  getSubject as getDataBreach72hOverdueSubject,
} from "./templates/DataBreach72hOverdue";
export {
  DataBreachIndividualNotification,
  getSubject as getDataBreachIndividualNotificationSubject,
} from "./templates/DataBreachIndividualNotification";
export {
  DsrReceived,
  getSubject as getDsrReceivedSubject,
} from "./templates/DsrReceived";
export {
  DsrDeadlineWarning,
  getSubject as getDsrDeadlineWarningSubject,
} from "./templates/DsrDeadlineWarning";
export {
  DsrCompleted,
  getSubject as getDsrCompletedSubject,
} from "./templates/DsrCompleted";
export {
  RopaReviewDue,
  getSubject as getRopaReviewDueSubject,
} from "./templates/RopaReviewDue";
export {
  DpiaRequired,
  getSubject as getDpiaRequiredSubject,
} from "./templates/DpiaRequired";
export {
  CrisisActivated,
  getSubject as getCrisisActivatedSubject,
} from "./templates/CrisisActivated";
export {
  CrisisResolved,
  getSubject as getCrisisResolvedSubject,
} from "./templates/CrisisResolved";
export {
  BcpReviewDue,
  getSubject as getBcpReviewDueSubject,
} from "./templates/BcpReviewDue";
export {
  ExerciseReminder,
  getSubject as getExerciseReminderSubject,
} from "./templates/ExerciseReminder";
export {
  BiaOverdue,
  getSubject as getBiaOverdueSubject,
} from "./templates/BiaOverdue";
export {
  AuditPlanApproved,
  getSubject as getAuditPlanApprovedSubject,
} from "./templates/AuditPlanApproved";
export {
  AuditFindingAssigned,
  getSubject as getAuditFindingAssignedSubject,
} from "./templates/AuditFindingAssigned";
export {
  AuditScheduled,
  getSubject as getAuditScheduledSubject,
} from "./templates/AuditScheduled";
export {
  VendorDdQuestionnaire,
  getSubject as getVendorDdQuestionnaireSubject,
} from "./templates/VendorDdQuestionnaire";
export {
  ContractExpiryNotice,
  getSubject as getContractExpiryNoticeSubject,
} from "./templates/ContractExpiryNotice";
export {
  SlaBreachAlert,
  getSubject as getSlaBreachAlertSubject,
} from "./templates/SlaBreachAlert";
export {
  VendorReassessmentDue,
  getSubject as getVendorReassessmentDueSubject,
} from "./templates/VendorReassessmentDue";

// [ARCTOS-FULL-2026-08-31 / WP9 · S10-03] Template registry — single source
// of truth for the key set. `isEmailTemplateKey` is what lets the worker's
// notification write path reject an unrenderable key at the point where the
// bug is, instead of three failed delivery attempts later.
export {
  GenericNotification,
  getSubject as getGenericNotificationSubject,
} from "./templates/GenericNotification";
export {
  DEDICATED_TEMPLATE_KEYS,
  GENERIC_TEMPLATES,
  allEmailTemplateKeys,
  isEmailTemplateKey,
  isGenericTemplateKey,
} from "./template-registry";
export { EmailDeliveryError } from "./types";

// Provider seam (OP-282) + renderer (OP-283) — consumed by the dispatcher
// in @grc/mail.
export type {
  EmailProvider,
  OutboundMessage,
  OutboundAttachment,
  ProviderResult,
  FailureClass,
} from "./providers/types";
export { isTerminal, TERMINAL_CLASSES } from "./providers/types";
export {
  classifyResendError,
  RESEND_ERROR_CLASSES,
} from "./providers/classify";
export { ResendProvider } from "./providers/resend";
export { LogProvider } from "./providers/log";
export { MemoryProvider } from "./providers/memory";
export { selectProvider } from "./providers/select";
export { renderMessage, sanitiseSubject } from "./render";
export type { RenderedMessage } from "./render";
// [OP-444] Root export: the worker resolves `@grc/email`, not its subpaths.
export { localiseNotification } from "./messages";
// [OP-497] The worker writes the stored fallback text of a catalogue
// notification through the same resolver.
export { resolveBody } from "./messages";
export type { MailBodyKey } from "./messages";
