// [OP-459] Labels for audit-log entries. The dashboard and the audit log
// showed the stored values ("update soa_entry"). Known actions and entity
// types come from `auditLabels` in the message catalogue; anything else is
// shown with underscores replaced, so a new entity type still reads.
import { useTranslations } from "next-intl";

const humanize = (value: string) => value.replace(/_/g, " ");

export function useAuditLabels() {
  const t = useTranslations("auditLabels");
  return {
    action: (value: string) =>
      t.has(`actions.${value}`) ? t(`actions.${value}`) : humanize(value),
    entity: (value: string) =>
      t.has(`entities.${value}`) ? t(`entities.${value}`) : humanize(value),
  };
}
