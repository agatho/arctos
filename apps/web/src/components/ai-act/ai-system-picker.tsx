"use client";

// [OP-540] The AI Act forms (provider QMS, Art. 5 screening, incidents,
// corrective actions) asked for "Kennung des KI-Systems" as free text: the
// user had to know and type the internal UUID of a system. This picker lists
// the organisation's AI systems (all pages, see `usePickerOptions`) as
// "code · name" and hands the chosen id to the form.
//
// Without any registered system it says so and links to the inventory; a
// required picker then has nothing to choose, so the form's submit stays
// disabled.

import Link from "next/link";
import { useTranslations } from "next-intl";
import { usePickerOptions } from "@/hooks/use-picker-options";

const FIELD =
  "mt-1 flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

interface AiSystemPickerProps {
  /** The chosen system id, "" for none. */
  value: string;
  onChange: (aiSystemId: string) => void;
  /** An optional link offers "no system"; a required one does not. */
  optional?: boolean;
  /** Load the list only while the surrounding dialog is open. */
  enabled?: boolean;
}

export function AiSystemPicker({
  value,
  onChange,
  optional = false,
  enabled = true,
}: AiSystemPickerProps) {
  const t = useTranslations("aiAct");
  const systems = usePickerOptions("aiSystems", enabled);
  const options = systems.data ?? [];
  const isEmpty = systems.isSuccess && options.length === 0;

  return (
    <div>
      <label className="block text-sm font-medium">
        {optional ? t("systemPicker.labelOptional") : t("systemPicker.label")}
        <select
          value={value}
          required={!optional}
          disabled={systems.isPending || isEmpty}
          onChange={(e) => onChange(e.target.value)}
          className={FIELD}
        >
          <option value="">
            {systems.isPending
              ? t("systemPicker.loading")
              : optional
                ? t("systemPicker.none")
                : t("systemPicker.placeholder")}
          </option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      {systems.isError && (
        <p role="alert" className="mt-1 text-sm text-destructive">
          {t("systemPicker.loadFailed")}
        </p>
      )}
      {isEmpty && (
        <p className="mt-1 text-sm text-muted-foreground">
          {t("systemPicker.empty")}{" "}
          <Link href="/ai-act/systems" className="text-primary underline">
            {t("systemPicker.register")}
          </Link>
        </p>
      )}
    </div>
  );
}
