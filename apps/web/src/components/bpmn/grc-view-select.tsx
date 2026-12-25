"use client";

/**
 * The view selector above the diagram canvas.
 *
 * The GRC diagram layer knows nine views (plan §3.3.3). Which of them applies
 * at the moment is the reader's decision, not the page's — this select field
 * is the place for it. `null` explicitly means **off**: then the overlay
 * endpoint is not queried at all and the canvas shows the five HTML badge
 * channels as before.
 *
 * **Why the list lives here and does not come from `@grc/bpmn/grc`.** A value
 * import of `GRC_VIEWS` would pull the entire GRC layer (23 layers) into the
 * bundle of every process page — even where nobody switches a view on. The
 * canvas loads the module dynamically, and it should stay that way.
 * `GrcViewId` is therefore imported only as a **type** (erased at build
 * time); a test holds the list against `GRC_VIEWS` and fails as soon as a
 * view is added or removed.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-071] Until now the labels were hard-wired in
 * German in the code — the list carried the title alongside the ID. They now
 * come from `messages/<locale>/bpmn.json` under `grcView.views.<id>`. The key
 * is assembled at runtime and is therefore a dynamic call site for
 * `scripts/audit-i18n-usage.mjs`; the proof that a label exists for every
 * view in **both** languages is therefore provided by the test, not the gate.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-003] The choice now survives navigation. It is
 * stored via `useGrcDiagramPreference` in `user_diagram_preference` (0452)
 * and applied on first load — but only if the caller has no choice of its
 * own yet.
 *
 * **Why the process ID comes from the route if need be.** The embeddings on
 * the process page do not pass it through as a prop. A memory that works on
 * only one of four canvases would not deserve the name — hence the component
 * reverts to `useParams()`. Without a process reference (the component then sits
 * outside a `/processes/[id]` route) nothing is loaded and nothing is saved;
 * the choice behaves as before.
 *
 * [ARCTOS-FULL-2026-08-31 · OP-016] Second select field: the framework of
 * view F8. It appears only in the view that carries the `framework` layer at
 * all — choosing a framework that colours nothing would be a control without
 * effect.
 */

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { formatDateTime } from "@/lib/format-date";
import type { GrcViewId } from "@grc/bpmn/grc";

import { useGrcDiagramPreference } from "./grc-view-preference";

/**
 * The nine views in display order. Deliberately only the IDs: the title is
 * translatable content and has no place in the code.
 */
export const GRC_VIEW_OPTIONS: readonly GrcViewId[] = [
  "modeling",
  "risk-control",
  "compliance",
  "privacy",
  "continuity",
  "operations",
  "organization",
  "architecture",
  "responsibility",
];

/**
 * The views that carry the `framework` layer — only there is a framework
 * selection effective.
 *
 * Like `GRC_VIEW_OPTIONS`, a deliberate repetition from `GRC_VIEWS`, for the
 * same bundle reason and with the same guard: a test reads `GRC_VIEWS` and
 * checks that exactly these views activate `framework`.
 */
export const GRC_VIEWS_WITH_FRAMEWORK: readonly GrcViewId[] = ["compliance"];

/** A selectable framework, as the overlay endpoint knows it. */
export interface GrcFrameworkOption {
  readonly code: string;
  readonly name: string;
}

export interface GrcViewSelectProps {
  value: GrcViewId | null;
  onChange: (value: GrcViewId | null) => void;
  /** As-of time of the data set (`computedAt`), once it is loaded. */
  computedAt?: string | undefined;
  loading?: boolean;
  error?: string | null;
  className?: string;
  /**
   * Process whose preference applies. If the prop is absent, the ID is read
   * from the route; if that is absent too, there is no memory (see header).
   */
  processId?: string | undefined;
  /**
   * Called after a framework selection, so that the calling canvas fetches
   * the overlay data set again.
   *
   * **Why this is a prop and not an effect here.** The data set belongs to
   * the caller (`useGrcOverlay`), not to this select field. Where the prop is
   * absent — today on the two embeddings in `processes/[id]/page.tsx`, owned
   * by another file — the choice takes effect on the next load; it is saved
   * immediately. Handover, see `docs/UMSETZUNG-WELLE-3B.md`.
   */
  onReloadRequest?: (() => void) | undefined;
}

export function GrcViewSelect({
  value,
  onChange,
  computedAt,
  loading = false,
  error = null,
  className,
  processId,
  onReloadRequest,
}: GrcViewSelectProps) {
  const t = useTranslations("bpmn");
  const locale = useLocale();
  const label = t("grcView.label");

  // `useParams()` returns the ID on `/processes/[id]`, and an empty object
  // outside a dynamic route. Both are acceptable here.
  const params = useParams<{ id?: string | string[] }>();
  const routeId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const resolvedProcessId = processId ?? routeId;

  const { preference, settled, save } =
    useGrcDiagramPreference(resolvedProcessId);
  const [framework, setFramework] = useState<string | null>(null);
  const [options, setOptions] = useState<readonly GrcFrameworkOption[]>([]);

  // The loaded preference is applied exactly once.
  const applied = useRef(false);
  // The current choice as a ref, so that the effect below need not depend on
  // it: it is meant to react to the *arrival* of the preference, not to every
  // later change of the choice.
  const current = useRef<{
    value: GrcViewId | null;
    onChange: (next: GrcViewId | null) => void;
  }>({ value, onChange });
  // [OP-245 · react-hooks/refs] Written in an effect instead of during render;
  // it stands before the effect that reads the ref and therefore runs first.
  useEffect(() => {
    current.current = { value, onChange };
  }, [value, onChange]);

  useEffect(() => {
    if (applied.current || !settled || !preference) return;
    applied.current = true;
    setFramework(preference.frameworkCode);
    // Only if the caller has no choice yet: a preference that overwrites an
    // explicit choice from the same session would be an interface that takes
    // back the user's own input.
    if (current.current.value === null && preference.activeView !== null) {
      current.current.onChange(preference.activeView);
    }
  }, [settled, preference]);

  const showFramework =
    value !== null && GRC_VIEWS_WITH_FRAMEWORK.includes(value);

  // The selectable frameworks are those this process maps to at all. They
  // come from the overlay endpoint with `?layers=framework` — two queries
  // instead of 23 — and only when the field is actually shown. Offering a
  // fixed list of all catalogues would be the more convenient and worse
  // solution: it would offer frameworks to which this process has not a
  // single mapping, and the coverage would then be "0 of 0".
  useEffect(() => {
    if (!showFramework || !resolvedProcessId) return;
    let cancelled = false;
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(
          `/api/v1/processes/${encodeURIComponent(resolvedProcessId)}/diagram-overlay?layers=framework`,
          { signal: controller.signal },
        );
        if (!res.ok) throw new Error(`overlay ${String(res.status)}`);
        const json: unknown = await res.json();
        const elements =
          (
            json as {
              data?: {
                elements?: Record<
                  string,
                  | {
                      frameworks?: readonly {
                        frameworkId: string;
                        frameworkName: string;
                      }[];
                    }
                  | undefined
                >;
              };
            }
          ).data?.elements ?? {};
        const byCode = new Map<string, string>();
        for (const element of Object.values(elements)) {
          for (const mapping of element?.frameworks ?? []) {
            if (!byCode.has(mapping.frameworkId)) {
              byCode.set(mapping.frameworkId, mapping.frameworkName);
            }
          }
        }
        if (cancelled) return;
        setOptions(
          [...byCode.entries()]
            .map(([code, name]) => ({ code, name }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      } catch {
        // Silent: an empty option list shows no field at all, and that is
        // more honest than a list one cannot back up.
      }
    })();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [showFramework, resolvedProcessId]);

  return (
    <div className={className}>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1">
          <span className="sr-only">{label}</span>
          <select
            aria-label={label}
            className="rounded border-0 bg-transparent px-1 py-0.5 text-xs text-muted-foreground focus:outline-none"
            value={value ?? ""}
            onChange={(event) => {
              const raw = event.target.value;
              const next = raw === "" ? null : (raw as GrcViewId);
              onChange(next);
              save({ activeView: next, frameworkCode: framework });
            }}
          >
            <option value="">{t("grcView.off")}</option>
            {GRC_VIEW_OPTIONS.map((id) => (
              <option key={id} value={id}>
                {t(`grcView.views.${id}`)}
              </option>
            ))}
          </select>
        </label>
        {showFramework && options.length > 0 && (
          <label className="flex items-center gap-1">
            <span className="sr-only">{t("grcView.frameworkLabel")}</span>
            <select
              aria-label={t("grcView.frameworkLabel")}
              className="rounded border-0 bg-transparent px-1 py-0.5 text-xs text-muted-foreground focus:outline-none"
              value={framework ?? ""}
              onChange={(event) => {
                const raw = event.target.value;
                const next = raw === "" ? null : raw;
                setFramework(next);
                save({ activeView: value, frameworkCode: next });
                onReloadRequest?.();
              }}
            >
              <option value="">{t("grcView.frameworkOff")}</option>
              {options.map((option) => (
                <option key={option.code} value={option.code}>
                  {option.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {/*
        The as-of time belongs visibly next to the selector: a diagram with
        silently outdated control states is an audit risk (contract §4.1,
        `computedAt` is a mandatory field).
      */}
      {value !== null && (
        <p className="px-1 text-[10px] leading-tight text-muted-foreground">
          {error !== null
            ? t("grcView.error", { reason: error })
            : loading
              ? t("grcView.loading")
              : computedAt !== undefined
                ? t("grcView.computedAt", {
                    timestamp: formatStand(computedAt, locale),
                  })
                : ""}
        </p>
      )}
    </div>
  );
}

/**
 * Timestamp in the active UI locale (not the browser's); an unreadable input
 * stays visible as given instead of turning into "Invalid Date".
 */
export function formatStand(iso: string, locale: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return formatDateTime(locale, parsed);
}
