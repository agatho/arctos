"use client";

import { useState, useMemo } from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { BookOpen, HelpCircle, X as XIcon } from "lucide-react";
import {
  resolveHandbookForPath,
  type ModuleHandbook,
} from "@/lib/module-handbook";
// [WP12 · S14-13] Focus trap, Escape and focus restoration for a panel that
// already declared role="dialog" but implemented none of the behaviour.
import { ModalBackdrop, useModalDialog } from "@/components/ui/modal-shell";

/**
 * Help button mounted in the header. If the current path matches one of the
 * 15 core modules, clicking opens a slide-over with the module handbook.
 * If no match, the button is hidden — keeps the header clean on landing
 * pages that don't need context-specific help.
 */
export function ModuleHelpButton() {
  const pathname = usePathname();
  const t = useTranslations("moduleHelp");
  const [open, setOpen] = useState(false);

  const handbook = useMemo(() => resolveHandbookForPath(pathname), [pathname]);

  if (!handbook) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="p-1.5 rounded-md text-gray-500 hover:bg-gray-100 hover:text-blue-700"
        title={t("buttonTitle")}
        aria-label={t("openLabel")}
      >
        <HelpCircle size={18} />
      </button>

      {open && (
        <HandbookSheet handbook={handbook} onClose={() => setOpen(false)} />
      )}
    </>
  );
}

function HandbookSheet({
  handbook,
  onClose,
}: {
  handbook: ModuleHandbook;
  onClose: () => void;
}) {
  const tCommon = useTranslations("common");
  const tHelp = useTranslations("moduleHelp");
  // [OP-532] Every handbook text comes from the `handbook` namespace; the
  // TypeScript module only carries the structure.
  const tBook = useTranslations("handbook");
  const moduleKey = handbook.key;
  const title = tBook(`modules.${moduleKey}.title`);
  const tagline = tBook(`modules.${moduleKey}.tagline`);
  const { dialogProps, titleId } = useModalDialog(true, onClose);

  return (
    <div className="fixed inset-0 z-50">
      {/* [WP12 · S14-13] The backdrop was `aria-hidden` AND the only way to
          dismiss the panel with a pointer — so for a keyboard user there was
          no dismiss affordance at all until the close button. */}
      <ModalBackdrop
        onClose={onClose}
        closeLabel={tCommon("actions.close")}
        className="absolute inset-0 cursor-default bg-black/40"
      />

      {/* Panel */}
      <div
        {...dialogProps}
        className="absolute right-0 top-0 flex h-full w-full max-w-xl flex-col bg-white shadow-2xl focus:outline-none"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-gray-200 px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 text-white">
              <BookOpen size={18} />
            </div>
            <div>
              <h2
                id={titleId}
                className="text-base font-semibold text-gray-900"
              >
                {title}
              </h2>
              <p className="mt-0.5 text-xs text-gray-500">{tagline}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
            aria-label={tCommon("actions.close")}
          >
            <XIcon size={18} />
          </button>
        </div>

        {/* Frameworks badge strip */}
        {handbook.frameworks.length > 0 && (
          <div className="flex flex-wrap gap-1.5 border-b border-gray-100 bg-gray-50 px-6 py-3">
            {handbook.frameworks.map((f) => {
              const label =
                typeof f === "string" ? f : tBook(`frameworks.${f.key}`);
              return (
                <span
                  key={label}
                  className="inline-flex items-center rounded-full border border-blue-200 bg-white px-2 py-0.5 text-[10px] font-medium text-blue-700"
                >
                  {label}
                </span>
              );
            })}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          <div className="space-y-5">
            {handbook.sections.map((section) => (
              <section key={section}>
                <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
                  {section === "lineOfDefense"
                    ? tBook(
                        `lineOfDefense.${handbook.lineOfDefense ?? "first"}`,
                      )
                    : tBook(`sectionHeadings.${section}`)}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-gray-700">
                  {tBook(`modules.${moduleKey}.sections.${section}`)}
                </p>
              </section>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-gray-200 px-6 py-3 text-[11px] text-gray-500">
          {tHelp("escHint")}
        </div>
      </div>
    </div>
  );
}
